/**
 * DeskKogepan Free Gemini Relay Worker (REST + Gemini Live WebSocket)
 *
 * Uses explicit US region placement (see wrangler.jsonc: "placement": { "region": "gcp:us-west1" })
 * AND strips all client IP / country headers (cf-*, x-forwarded-*, x-real-ip) so requests from
 * Hong Kong cleanly originate from a Google-supported US datacenter.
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
  clean.set('Host', UPSTREAM_HOST);
  return clean;
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const incomingUrl = new URL(request.url);

    // Health check endpoint (check response header "cf-placement: remote-..." in DevTools to verify US placement)
    if (incomingUrl.pathname === '/' || incomingUrl.pathname === '/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'DeskKogepan Gemini Relay (US Placement)',
          ingressColo: request.cf?.colo || 'unknown',
          tip: 'Check the cf-placement response header: remote-XXX means US/remote placement is active.',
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

    // Proxy Gemini REST API with stripped client IP/geo headers
    const restHeaders = buildCleanHeaders(request.headers, ALLOWED_REST_HEADERS);
    const upstreamRes = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: restHeaders,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
    });

    const responseHeaders = new Headers(upstreamRes.headers);
    for (const [k, v] of Object.entries(CORS_HEADERS)) {
      responseHeaders.set(k, v);
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: responseHeaders,
    });
  },
};
