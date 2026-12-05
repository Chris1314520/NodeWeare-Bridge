/**
 * Pure Open-Source Zero-Knowledge Hibernatable E2EE Room.
 *
 * Security invariants:
 * - Zero paywalls or telemetry; MIT open-source self-hostable on Cloudflare Free Tier.
 * - Routes opaque AES-256-GCM ciphertext only; enforces per-room HMAC auth token pinning.
 * - Ephemeral streaming/liveness frames (`eph: 1`) bypass SQLite history writes so token deltas
 *   never evict catalogs or approvals from offline history.
 */
import { DurableObject } from 'cloudflare:workers';

export interface Env {
  BRIDGE_ROOM: DurableObjectNamespace;
  RATE_LIMIT_PER_MINUTE?: string;
  ALLOWED_ORIGINS?: string;
}

const MAX_ENVELOPE_BYTES = 65_536;
const MAX_HISTORY_ROWS = 48;
const MAX_SOCKETS_PER_ROOM = 32;

export class BridgeRoom extends DurableObject<Env> {
  private sql: SqlStorage;
  private windowStart = 0;
  private windowCount = 0;
  private ephCount = 0;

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
        CREATE TABLE IF NOT EXISTS cipher_history (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          frame TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    });

    // Edge auto-ping keeps connections alive with $0 Durable Object compute wakeup.
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'),
    );
  }

  private allowRate(isEphemeral: boolean): boolean {
    const limit = Math.max(30, Number(this.env.RATE_LIMIT_PER_MINUTE) || 120);
    const now = Date.now();
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now;
      this.windowCount = 0;
      this.ephCount = 0;
    }
    if (isEphemeral) {
      this.ephCount += 1;
      return this.ephCount <= limit * 8;
    }
    this.windowCount += 1;
    return this.windowCount <= limit;
  }

  async fetch(request: Request): Promise<Response> {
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

      const history = this.sql
        .exec('SELECT frame FROM cipher_history ORDER BY seq DESC LIMIT ?', MAX_HISTORY_ROWS)
        .toArray()
        .reverse();
      for (const row of history) {
        server.send(String((row as Record<string, unknown>).frame));
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('WebSocket upgrade required', { status: 426 });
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
    if (frame.type === 'pong') return;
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

    // Verify roomId + zero-knowledge HMAC auth token before buffering or broadcasting.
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

    const isEphemeral = frame.eph === 1;
    if (!this.allowRate(isEphemeral)) {
      ws.send(JSON.stringify({ type: 'rate_limited', error: 'Room message rate limit exceeded; retry shortly.' }));
      return;
    }

    if (!isEphemeral) {
      this.sql.exec('INSERT INTO cipher_history (frame, created_at) VALUES (?, ?)', raw, Date.now());
      this.sql.exec(
        `DELETE FROM cipher_history WHERE seq NOT IN (
           SELECT seq FROM cipher_history ORDER BY seq DESC LIMIT ?
         )`,
        MAX_HISTORY_ROWS,
      );
    }

    for (const peer of this.ctx.getWebSockets()) {
      if (peer !== ws) {
        try {
          peer.send(raw);
        } catch {
          // stale socket cleaned on close
        }
      }
    }
  }

  webSocketClose(_ws: WebSocket): void {}
}
