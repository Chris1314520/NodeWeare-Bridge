/**
 * Cloudflare Durable Object: Zero-Knowledge Hibernatable E2EE Room + SQLite Quota Ledger.
 *
 * Cost profile on Cloudflare Workers:
 * - Auto-responds to `{"type":"ping"}` without waking the DO ($0 duration cost).
 * - Incoming WebSocket messages count at 20:1 ratio; outgoing messages are free.
 * - Hibernates cleanly when idle ($0 idle connection cost).
 * - Stores ONLY opaque AES-256-GCM ciphertext envelopes + numeric quota counters.
 */
import { DurableObject } from 'cloudflare:workers';
import {
  CLOUD_PLANS,
  QuotaState,
  applyPlanToQuota,
  consumeRelayCredit,
  normalizeQuota,
} from './quota';

export interface Env {
  BRIDGE_ROOM: DurableObjectNamespace;
  REDEEM_REGISTRY: DurableObjectNamespace;
  FREE_MONTHLY_MESSAGES?: string;
  ALLOWED_ORIGINS?: string;
  NWB_REDEEM_SECRET?: string;
  PADDLE_WEBHOOK_SECRET?: string;
}

/**
 * Global singleton Durable Object preventing cross-room double redemption of codes
 * and duplicate Paddle transaction grants.
 */
export class RedeemRegistry extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS global_claims (
          claim_key TEXT PRIMARY KEY,
          room_id TEXT NOT NULL,
          sku TEXT NOT NULL,
          claimed_at INTEGER NOT NULL
        );
      `);
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const body = (await request.json().catch(() => ({}))) as {
      claimKey?: string;
      roomId?: string;
      sku?: string;
    };
    if (!body.claimKey || !body.roomId || !body.sku) {
      return Response.json({ ok: false, error: 'Missing claimKey, roomId, or sku.' }, { status: 400 });
    }
    const existing = this.sql
      .exec('SELECT room_id FROM global_claims WHERE claim_key = ?', body.claimKey)
      .toArray();
    if (existing.length > 0) {
      const ownerRoom = String((existing[0] as Record<string, unknown>).room_id);
      // Crash-safe idempotency: allow same room to retry an interrupted grant; block cross-room reuse.
      if (ownerRoom === body.roomId) {
        return Response.json({ ok: true, retrySameRoom: true });
      }
      return Response.json({ ok: false, error: 'Code or transaction has already been redeemed.' }, { status: 409 });
    }
    this.sql.exec(
      'INSERT INTO global_claims (claim_key, room_id, sku, claimed_at) VALUES (?, ?, ?, ?)',
      body.claimKey,
      body.roomId,
      body.sku,
      Date.now(),
    );
    return Response.json({ ok: true });
  }
}

const MAX_ENVELOPE_BYTES = 65_536;
const MAX_HISTORY_ROWS = 48;
const MAX_SOCKETS_PER_ROOM = 32;

export class BridgeRoom extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          room_id TEXT NOT NULL,
          auth_token TEXT
        );
        CREATE TABLE IF NOT EXISTS quota (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          month_key TEXT NOT NULL,
          free_used INTEGER NOT NULL DEFAULT 0,
          pack_credits INTEGER NOT NULL DEFAULT 0,
          pro_until INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS redeemed_codes (
          code TEXT PRIMARY KEY,
          sku TEXT NOT NULL,
          redeemed_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cipher_history (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          frame TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    });

    // Zero-cost keepalive: Cloudflare handles ping->pong at the edge without waking DO compute.
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'),
    );
  }

  private freeLimit(): number {
    return Math.max(100, Number(this.env.FREE_MONTHLY_MESSAGES) || 1000);
  }

  private readQuota(): QuotaState {
    const rows = this.sql.exec('SELECT month_key, free_used, pack_credits, pro_until FROM quota WHERE id = 1').toArray();
    if (rows.length === 0) return normalizeQuota(null);
    const r = rows[0] as Record<string, unknown>;
    return normalizeQuota({
      monthKey: String(r.month_key),
      freeUsed: Number(r.free_used),
      packCredits: Number(r.pack_credits),
      proUntil: Number(r.pro_until),
    });
  }

  private writeQuota(q: QuotaState): void {
    this.sql.exec(
      `INSERT INTO quota (id, month_key, free_used, pack_credits, pro_until)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         month_key = excluded.month_key,
         free_used = excluded.free_used,
         pack_credits = excluded.pack_credits,
         pro_until = excluded.pro_until`,
      q.monthKey,
      q.freeUsed,
      q.packCredits,
      q.proUntil,
    );
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // 1) WebSocket Upgrade
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const headerRoomId = request.headers.get('X-Room-Id') || '';
      if (headerRoomId) {
        this.sql.exec(
          `INSERT INTO room_meta (id, room_id, auth_token) VALUES (1, ?, NULL)
           ON CONFLICT(id) DO UPDATE SET room_id = excluded.room_id`,
          headerRoomId,
        );
      }
      const activeSockets = this.ctx.getWebSockets();
      if (activeSockets.length >= MAX_SOCKETS_PER_ROOM) {
        return new Response('Room connection limit reached.', { status: 429 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);

      // Replay bounded opaque ciphertext ring buffer to help reconnecting mobile clients catch up
      const history = this.sql
        .exec('SELECT frame FROM cipher_history ORDER BY seq DESC LIMIT ?', MAX_HISTORY_ROWS)
        .toArray()
        .reverse();
      for (const row of history) {
        server.send(String((row as Record<string, unknown>).frame));
      }

      return new Response(null, { status: 101, webSocket: client });
    }

    // 2) Quota Query
    if (url.pathname.endsWith('/quota') && request.method === 'GET') {
      const q = this.readQuota();
      return Response.json({
        ok: true,
        mode: 'cloudflare-e2ee-relay',
        freeMonthlyLimit: this.freeLimit(),
        freeUsed: q.freeUsed,
        packCredits: q.packCredits,
        proUntil: q.proUntil,
        proActive: q.proUntil > Date.now(),
      });
    }

    // 3) Internal credit grant invoked by verified RedeemRegistry / Paddle webhook
    if (url.pathname.endsWith('/grant') && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { sku?: string; txId?: string };
      const plan = body.sku ? CLOUD_PLANS[body.sku] : null;
      if (!plan || !body.txId) {
        return Response.json({ ok: false, error: 'Missing sku or txId' }, { status: 400 });
      }
      const idempKey = `GRANT:${body.txId}`;
      const existing = this.sql.exec('SELECT code FROM redeemed_codes WHERE code = ?', idempKey).toArray();
      if (existing.length > 0) {
        const cur = this.readQuota();
        return Response.json({ ok: true, deduplicated: true, quota: cur });
      }
      const next = applyPlanToQuota(this.readQuota(), plan);
      this.sql.exec(
        'INSERT INTO redeemed_codes (code, sku, redeemed_at) VALUES (?, ?, ?)',
        idempKey,
        plan.sku,
        Date.now(),
      );
      this.writeQuota(next);
      return Response.json({ ok: true, quota: next });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
    if (raw.length === 0 || raw.length > MAX_ENVELOPE_BYTES) {
      ws.send(JSON.stringify({ type: 'error', error: 'Envelope exceeds 64 KiB limit.' }));
      return;
    }

    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(raw);
    } catch {
      ws.send(JSON.stringify({ type: 'error', error: 'Malformed JSON frame.' }));
      return;
    }

    if (frame.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      return;
    }
    if (
      frame.type !== 'cipher' ||
      frame.v !== 1 ||
      typeof frame.roomId !== 'string' ||
      typeof frame.auth !== 'string' ||
      !/^[0-9A-F]{32}$/.test(frame.auth) ||
      typeof frame.ct !== 'string' ||
      typeof frame.iv !== 'string'
    ) {
      ws.send(JSON.stringify({ type: 'error', error: 'Invalid v1 cipher envelope or missing room auth token.' }));
      return;
    }

    // Verify roomId + zero-knowledge HMAC auth token BEFORE charging quota or touching history.
    const metaRows = this.sql.exec('SELECT room_id, auth_token FROM room_meta WHERE id = 1').toArray();
    if (metaRows.length > 0) {
      const meta = metaRows[0] as Record<string, unknown>;
      if (meta.room_id && frame.roomId !== String(meta.room_id)) {
        ws.send(JSON.stringify({ type: 'error', error: 'Envelope roomId mismatch.' }));
        return;
      }
      if (!meta.auth_token) {
        this.sql.exec('UPDATE room_meta SET auth_token = ? WHERE id = 1', frame.auth);
      } else if (String(meta.auth_token) !== frame.auth) {
        ws.send(JSON.stringify({ type: 'error', error: 'Room auth token rejected.' }));
        return;
      }
    }

    // Metered zero-knowledge relay check
    const charge = consumeRelayCredit(this.readQuota(), this.freeLimit());
    if (!charge.allowed) {
      ws.send(
        JSON.stringify({
          type: 'quota_exceeded',
          error: 'Monthly free relay quota reached. Redeem a non-expiring credit pack or upgrade to Pro.',
        }),
      );
      return;
    }
    this.writeQuota(charge.next);

    // Store opaque ciphertext in bounded history & broadcast to other peers
    this.sql.exec('INSERT INTO cipher_history (frame, created_at) VALUES (?, ?)', raw, Date.now());
    this.sql.exec(
      `DELETE FROM cipher_history WHERE seq NOT IN (
         SELECT seq FROM cipher_history ORDER BY seq DESC LIMIT ?
       )`,
      MAX_HISTORY_ROWS,
    );

    for (const peer of this.ctx.getWebSockets()) {
      if (peer !== ws) {
        try {
          peer.send(raw);
        } catch {
          // stale socket will be cleaned on close
        }
      }
    }
  }

  webSocketClose(_ws: WebSocket): void {
    // Handled natively by Cloudflare Hibernation runtime
  }
}
