/**
 * Cloudflare Worker HTTP/WebSocket Router for NodeWeare Cloud Relay.
 */
import { BridgeRoom, RedeemRegistry, Env } from './room';
import { verifyCloudRedeemCode, verifyPaddleSignature } from './quota';

export { BridgeRoom, RedeemRegistry };

const ROOM_RE = /^nw_[A-Za-z0-9_-]{8,64}$/;

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGINS || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Paddle-Signature',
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
          service: 'nodeweare-bridge-cloud-relay',
          mode: 'e2ee-hibernation',
          ts: Date.now(),
        }),
        env,
      );
    }

    // WebSocket room routing: /ws/<roomId>
    const wsMatch = url.pathname.match(/^\/ws\/(nw_[A-Za-z0-9_-]{8,64})$/);
    if (wsMatch) {
      const roomId = wsMatch[1];
      const stub = env.BRIDGE_ROOM.get(env.BRIDGE_ROOM.idFromName(roomId));
      const headers = new Headers(request.headers);
      headers.set('X-Room-Id', roomId);
      return stub.fetch(new Request(request.url, { method: request.method, headers }));
    }

    // GET /api/quota?room=<roomId>
    if (url.pathname === '/api/quota' && request.method === 'GET') {
      const roomId = url.searchParams.get('room') || '';
      if (!ROOM_RE.test(roomId)) {
        return withCors(Response.json({ ok: false, error: 'Invalid room ID.' }, { status: 400 }), env);
      }
      const stub = env.BRIDGE_ROOM.get(env.BRIDGE_ROOM.idFromName(roomId));
      const resp = await stub.fetch(new Request('https://room/quota', { method: 'GET' }));
      return withCors(resp, env);
    }

    // POST /api/redeem { roomId, code }
    // Atomically claims code in global RedeemRegistry DO before crediting the target room DO.
    if (url.pathname === '/api/redeem' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { roomId?: string; code?: string };
      if (!body.roomId || !ROOM_RE.test(body.roomId)) {
        return withCors(Response.json({ ok: false, error: 'Invalid room ID.' }, { status: 400 }), env);
      }
      const check = await verifyCloudRedeemCode(body.code || '', env.NWB_REDEEM_SECRET || '');
      if (!check.valid) {
        return withCors(Response.json({ ok: false, error: check.reason }, { status: 400 }), env);
      }
      const registry = env.REDEEM_REGISTRY.get(env.REDEEM_REGISTRY.idFromName('global'));
      const claimResp = await registry.fetch(
        new Request('https://registry/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ claimKey: check.code, roomId: body.roomId, sku: check.plan.sku }),
        }),
      );
      if (!claimResp.ok) {
        return withCors(claimResp, env);
      }
      const stub = env.BRIDGE_ROOM.get(env.BRIDGE_ROOM.idFromName(body.roomId));
      const grantResp = await stub.fetch(
        new Request('https://room/grant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sku: check.plan.sku, txId: `CODE:${check.code}` }),
        }),
      );
      const grantData = (await grantResp.json()) as Record<string, unknown>;
      return withCors(Response.json({ ok: true, plan: check.plan, quota: grantData.quota }), env);
    }

    // POST /api/webhooks/paddle (Global MoR auto-fulfillment)
    if (url.pathname === '/api/webhooks/paddle' && request.method === 'POST') {
      const rawBody = await request.text();
      const ok = await verifyPaddleSignature(
        request.headers.get('Paddle-Signature'),
        rawBody,
        env.PADDLE_WEBHOOK_SECRET || '',
      );
      if (!ok) {
        return Response.json({ ok: false, error: 'Invalid Paddle signature.' }, { status: 401 });
      }
      const event = JSON.parse(rawBody) as {
        event_type?: string;
        data?: { id?: string; custom_data?: { roomId?: string; sku?: string } };
      };
      if (event.event_type === 'transaction.completed') {
        const roomId = event.data?.custom_data?.roomId || '';
        const sku = event.data?.custom_data?.sku || 'PACK5K';
        const txId = event.data?.id || '';
        if (ROOM_RE.test(roomId) && txId) {
          const registry = env.REDEEM_REGISTRY.get(env.REDEEM_REGISTRY.idFromName('global'));
          const claimResp = await registry.fetch(
            new Request('https://registry/claim', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ claimKey: `PADDLE:${txId}`, roomId, sku }),
            }),
          );
          if (claimResp.ok) {
            const stub = env.BRIDGE_ROOM.get(env.BRIDGE_ROOM.idFromName(roomId));
            await stub.fetch(
              new Request('https://room/grant', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sku, txId }),
              }),
            );
          }
        }
      }
      return Response.json({ ok: true });
    }

    return withCors(new Response('NodeWeare Cloud Relay — see /api/health', { status: 404 }), env);
  },
};
