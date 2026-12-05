/**
 * Pure Open-Source Cloudflare Worker Router for NodeWeare E2EE Relay.
 * Zero billing, zero telemetry — free self-hosted E2EE WebSocket relay.
 */
import { BridgeRoom, Env } from './room';

export { BridgeRoom };

const ROOM_WS_RE = /^\/ws\/(nw_[A-Za-z0-9_-]{8,64})$/;

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGINS || '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function withCors(resp: Response, env: Env): Response {
  const headers = new Headers(resp.headers);
  for (const [k, v] of Object.entries(corsHeaders(env))) headers.set(k, v);
  return new Response(resp.body, { status: resp.status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    if (url.pathname === '/api/health') {
      return withCors(
        Response.json({
          ok: true,
          service: 'nodeweare-oss-relay',
          license: 'MIT',
          mode: 'e2ee-hibernation',
          ts: Date.now(),
        }),
        env,
      );
    }

    const wsMatch = url.pathname.match(ROOM_WS_RE);
    if (wsMatch) {
      const roomId = wsMatch[1];
      const stub = env.BRIDGE_ROOM.get(env.BRIDGE_ROOM.idFromName(roomId));
      const headers = new Headers(request.headers);
      headers.set('X-Room-Id', roomId);
      return stub.fetch(new Request(request.url, { method: request.method, headers }));
    }

    return withCors(new Response('NodeWeare Open-Source E2EE Relay — see /api/health', { status: 404 }), env);
  },
};
