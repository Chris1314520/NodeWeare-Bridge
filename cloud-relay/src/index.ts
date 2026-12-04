/**
 * Pure Open-Source Cloudflare Worker Router for NodeWeare E2EE Relay.
 * Zero billing, zero telemetry — free self-hosted relay + 6-digit device pairing directory.
 */
import { BridgeRoom, PairDirectory, Env } from './room';

export { BridgeRoom, PairDirectory };

const ROOM_RE = /^nw_[A-Za-z0-9_-]{8,64}$/;

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGINS || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

    const wsMatch = url.pathname.match(/^\/ws\/(nw_[A-Za-z0-9_-]{8,64})$/);
    if (wsMatch) {
      const roomId = wsMatch[1];
      const stub = env.BRIDGE_ROOM.get(env.BRIDGE_ROOM.idFromName(roomId));
      const headers = new Headers(request.headers);
      headers.set('X-Room-Id', roomId);
      return stub.fetch(new Request(request.url, { method: request.method, headers }));
    }

    if (url.pathname === '/api/pair/register' && request.method === 'POST') {
      const dir = env.PAIR_DIRECTORY.get(env.PAIR_DIRECTORY.idFromName('global'));
      const resp = await dir.fetch(new Request('https://pair/register', { method: 'POST', body: request.body }));
      return withCors(resp, env);
    }

    if (url.pathname === '/api/pair/lookup' && request.method === 'POST') {
      const dir = env.PAIR_DIRECTORY.get(env.PAIR_DIRECTORY.idFromName('global'));
      const resp = await dir.fetch(new Request('https://pair/lookup', { method: 'POST', body: request.body }));
      return withCors(resp, env);
    }

    return withCors(new Response('NodeWeare Open-Source E2EE Relay — see /api/health', { status: 404 }), env);
  },
};
