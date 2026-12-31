/**
 * DeskKogepan Free Gemini Relay Worker (REST + Gemini Live WebSocket)
 *
 * Uses explicit US region placement (see wrangler.jsonc: "placement": { "region": "gcp:us-west1" }),
 * strips client IP / country headers (cf-*, x-forwarded-*, x-real-ip), and buffers REST request
 * bodies into ArrayBuffer so remote placement hops never stall with HTTP 524.
 */

const UPSTREAM_HOST = 'generativelanguage.googleapis.com';
const UPSTREAM_ORIGIN = `https://${UPSTREAM_HOST}`;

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

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const incomingUrl = new URL(request.url);

    // Health check endpoint
    if (incomingUrl.pathname === '/' || incomingUrl.pathname === '/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          version: '1.1.2',
          service: 'DeskKogepan Gemini Relay (US Placement)',
          ingressColo: request.cf?.colo || 'unknown',
          supports: ['REST generateContent', 'WebSocket BidiGenerateContent (Gemini Live)'],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
        }
      );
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

    // Buffer small JSON body so Content-Length is exact across HK -> US placement hop
    const restHeaders = buildCleanHeaders(request.headers, ALLOWED_REST_HEADERS);
    let bodyBuf;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      bodyBuf = await request.arrayBuffer();
      if (!restHeaders.has('content-type')) {
        restHeaders.set('content-type', 'application/json');
      }
    }

    try {
      const upstreamRes = await fetch(targetUrl.toString(), {
        method: request.method,
        headers: restHeaders,
        body: bodyBuf,
        signal: AbortSignal.timeout(25000),
      });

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
      return new Response(
        JSON.stringify({
          error: {
            message: `Relay upstream error: ${err?.message || String(err)}`,
          },
        }),
        {
          status: 502,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
        }
      );
    }
  },
};
