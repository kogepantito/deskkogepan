/**
 * DeskKogepan Free Gemini Relay Worker (REST + Gemini Live WebSocket)
 *
 * For Hong Kong users: deploy this Worker on Cloudflare Workers with
 * Smart Placement enabled (see wrangler.jsonc) so upstream calls to
 * generativelanguage.googleapis.com run from a supported region.
 *
 * Then paste your https://<worker-name>.<subdomain>.workers.dev URL into
 * DeskKogepan -> ⚙ 設定 -> 「自訂中轉網址 Base URL」.
 */

const UPSTREAM_ORIGIN = 'https://generativelanguage.googleapis.com';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-goog-api-key',
};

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
          service: 'DeskKogepan Gemini Relay',
          supports: ['REST generateContent', 'WebSocket BidiGenerateContent (Gemini Live)'],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
        }
      );
    }

    const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, UPSTREAM_ORIGIN);

    // Pass through WebSocket upgrades directly for Gemini Live (BidiGenerateContent)
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader && upgradeHeader.toLowerCase() === 'websocket') {
      const wsHeaders = new Headers(request.headers);
      wsHeaders.set('Host', 'generativelanguage.googleapis.com');
      wsHeaders.delete('Origin');
      return fetch(targetUrl.toString(), {
        method: request.method,
        headers: wsHeaders,
      });
    }

    // Proxy standard Gemini REST API calls
    const headers = new Headers(request.headers);
    headers.set('Host', 'generativelanguage.googleapis.com');
    headers.delete('Origin');
    headers.delete('Referer');

    const upstreamRes = await fetch(targetUrl.toString(), {
      method: request.method,
      headers,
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
