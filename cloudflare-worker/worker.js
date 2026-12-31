/**
 * DeskKogepan Free Gemini Relay Worker (REST + Gemini Live WebSocket)
 *
 * v1.1.4:
 * - Explicit US region placement (wrangler.jsonc: gcp:us-west1)
 * - Strips client IP / geo headers (cf-*, x-forwarded-*, x-real-ip)
 * - Buffers REST bodies to prevent HTTP 524 across placement hops
 * - Smart automatic model failover on Google 503 (high demand) / 429 / free-tier tool errors
 */

const UPSTREAM_HOST = 'generativelanguage.googleapis.com';
const UPSTREAM_ORIGIN = `https://${UPSTREAM_HOST}`;

const FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-helium',
  'gemini-3.8-flash',
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-goog-api-key, x-goog-api-client',
};

const ALLOWED_REST_HEADERS = [
  'content-type',
  'accept',
  'authorization',
  'x-goog-api-key',
  'x-goog-api-client',
];

const ALLOWED_WS_HEADERS = [
  'upgrade',
  'connection',
  'sec-websocket-key',
  'sec-websocket-version',
  'sec-websocket-protocol',
  'sec-websocket-extensions',
  'x-goog-api-key',
  'authorization',
];

function buildCleanHeaders(incomingHeaders, allowlist) {
  const clean = new Headers();
  for (const name of allowlist) {
    const val = incomingHeaders.get(name);
    if (val) {
      clean.set(name, val);
    }
  }
  return clean;
}

async function fetchUpstream(url, method, headers, body, timeoutMs = 20000) {
  return fetch(url, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function buildJsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...extraHeaders },
  });
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const incomingUrl = new URL(request.url);

    // Health check endpoint
    if (incomingUrl.pathname === '/' || incomingUrl.pathname === '/health') {
      return buildJsonResponse({
        ok: true,
        version: '1.1.4',
        service: 'DeskKogepan Gemini Relay (US Placement + Auto-Failover)',
        ingressColo: request.cf?.colo || 'unknown',
        fallbackModels: FALLBACK_MODELS,
        supports: ['REST generateContent', 'WebSocket BidiGenerateContent (Gemini Live)'],
      });
    }

    // Diagnostic endpoint
    if (incomingUrl.pathname === '/diag') {
      const result = {
        version: '1.1.4',
        ingressColo: request.cf?.colo || 'unknown',
        outboundTrace: null,
        googleApi: null,
      };
      try {
        const t0 = Date.now();
        const traceRes = await fetch('https://cloudflare.com/cdn-cgi/trace', {
          signal: AbortSignal.timeout(8000),
        });
        const txt = await traceRes.text();
        const kv = {};
        for (const line of txt.split('\n')) {
          const [k, v] = line.split('=');
          if (k && v) kv[k.trim()] = v.trim();
        }
        result.outboundTrace = { colo: kv.colo, loc: kv.loc, ms: Date.now() - t0 };
      } catch (e) {
        result.outboundTrace = { error: e?.message || String(e) };
      }
      try {
        const t1 = Date.now();
        const gRes = await fetch(`${UPSTREAM_ORIGIN}/v1beta/models`, {
          method: 'GET',
          signal: AbortSignal.timeout(10000),
        });
        result.googleApi = {
          reachable: true,
          status: gRes.status,
          ms: Date.now() - t1,
          preview: (await gRes.text()).slice(0, 180),
        };
      } catch (e) {
        result.googleApi = { reachable: false, error: e?.message || String(e) };
      }
      return buildJsonResponse(result);
    }

    const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, UPSTREAM_ORIGIN);

    // Pass through WebSocket upgrades cleanly for Gemini Live (BidiGenerateContent)
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader && upgradeHeader.toLowerCase() === 'websocket') {
      const wsHeaders = buildCleanHeaders(request.headers, ALLOWED_WS_HEADERS);
      return fetch(targetUrl.toString(), {
        method: 'GET',
        headers: wsHeaders,
      });
    }

    // Buffer REST request body
    const restHeaders = buildCleanHeaders(request.headers, ALLOWED_REST_HEADERS);
    let bodyBuf;
    let bodyText = '';
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      bodyBuf = await request.arrayBuffer();
      if (!restHeaders.has('content-type')) {
        restHeaders.set('content-type', 'application/json');
      }
      try {
        bodyText = new TextDecoder().decode(bodyBuf);
      } catch (_) {}
    }

    // Check if this is a :generateContent call eligible for automatic 503/429 model failover
    const genMatch = incomingUrl.pathname.match(/^(\/v1(?:beta)?\/models\/)([^/:]+)(:generateContent)$/);

    try {
      if (genMatch && request.method === 'POST' && bodyText) {
        const [, prefix, requestedModel, suffix] = genMatch;
        let parsedBody = null;
        try {
          parsedBody = JSON.parse(bodyText);
        } catch (_) {}

        // Build deduplicated model cascade: requested model first, then high-capacity fallbacks
        const modelsToTry = [
          requestedModel,
          ...FALLBACK_MODELS.filter((m) => m !== requestedModel),
        ];

        let lastRes = null;
        let lastBody = null;
        let usedModel = requestedModel;

        for (let i = 0; i < modelsToTry.length; i += 1) {
          const model = modelsToTry[i];
          usedModel = model;
          const tryUrl = new URL(`${prefix}${encodeURIComponent(model)}${suffix}${incomingUrl.search}`, UPSTREAM_ORIGIN);

          // On first attempt keep original payload; on retries strip tools (e.g. google_search unavailable on Free Tier)
          // and ensure enough token headroom if a model uses thinking tokens.
          let payloadStr = bodyText;
          if (parsedBody && (i > 0 || (parsedBody.generationConfig && parsedBody.generationConfig.maxOutputTokens <= 250))) {
            const cloned = structuredClone(parsedBody);
            if (i > 0 && cloned.tools) {
              delete cloned.tools;
            }
            if (cloned.generationConfig && cloned.generationConfig.maxOutputTokens <= 250) {
              cloned.generationConfig.maxOutputTokens = 512;
            }
            payloadStr = JSON.stringify(cloned);
          }

          let res;
          try {
            res = await fetchUpstream(tryUrl.toString(), 'POST', restHeaders, payloadStr, 18000);
          } catch (err) {
            // Timeout on this model -> try next fallback model!
            lastRes = null;
            lastBody = new TextEncoder().encode(
              JSON.stringify({ error: { message: `Relay timeout on ${model}: ${err?.message || err}` } })
            );
            continue;
          }

          const resBuf = await res.arrayBuffer();
          lastRes = res;
          lastBody = resBuf;

          if (res.ok) {
            const responseHeaders = new Headers();
            const ct = res.headers.get('content-type');
            if (ct) responseHeaders.set('content-type', ct);
            responseHeaders.set('X-Relay-Model', usedModel);
            for (const [k, v] of Object.entries(CORS_HEADERS)) {
              responseHeaders.set(k, v);
            }
            return new Response(resBuf, {
              status: res.status,
              statusText: res.statusText,
              headers: responseHeaders,
            });
          }

          // Retry on 503 (high demand), 429 (quota/rate on one model), 500, 404 (model unavailable),
          // or 400 when tools (google_search) were sent on Free Tier.
          const shouldFailover =
            res.status === 503 ||
            res.status === 429 ||
            res.status === 500 ||
            res.status === 404 ||
            (res.status === 400 && parsedBody && parsedBody.tools);

          // Never failover on invalid API key (401/403) or geo-block
          const previewText = new TextDecoder().decode(resBuf.slice(0, 300));
          if (/location is not supported|API key not valid/i.test(previewText)) {
            break;
          }
          if (!shouldFailover) {
            break;
          }
        }

        const responseHeaders = new Headers();
        responseHeaders.set('content-type', lastRes?.headers.get('content-type') || 'application/json; charset=utf-8');
        responseHeaders.set('X-Relay-Model', usedModel);
        for (const [k, v] of Object.entries(CORS_HEADERS)) {
          responseHeaders.set(k, v);
        }
        return new Response(lastBody, {
          status: lastRes ? lastRes.status : 504,
          headers: responseHeaders,
        });
      }

      // Standard pass-through for all other REST endpoints
      const upstreamRes = await fetchUpstream(targetUrl.toString(), request.method, restHeaders, bodyBuf, 35000);
      const responseHeaders = new Headers();
      const ct = upstreamRes.headers.get('content-type');
      if (ct) responseHeaders.set('content-type', ct);
      for (const [k, v] of Object.entries(CORS_HEADERS)) {
        responseHeaders.set(k, v);
      }
      const resBody = await upstreamRes.arrayBuffer();
      return new Response(resBody, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: responseHeaders,
      });
    } catch (err) {
      return buildJsonResponse(
        { error: { message: `Relay upstream error: ${err?.message || String(err)}` } },
        502
      );
    }
  },
};
