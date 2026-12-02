/**
 * Local Zero-Knowledge E2EE Relay + Static Host for Landing Page & Mobile PWA.
 *
 * Security property:
 * - Never receives or stores the E2EE secret key in HTTP requests or WebSocket frames.
 * - Only forwards opaque encrypted AES-256-GCM envelopes inside the matching roomId.
 * - Buffers up to 64 recent opaque ciphertext envelopes per room in RAM so a phone
 *   reconnecting after sleep or Wi-Fi->4G switch catches up without plaintext exposure.
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { validateWireEnvelope, ProtocolError, MAX_ENVELOPE_BYTES } from './protocol.mjs';
import { verifyRedeemCode } from './quota-codes.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const WEB_DIR = resolve(__dirname, '../web');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const MAX_ROOM_HISTORY = 64;
const MAX_CLIENTS_PER_ROOM = 32;

export function createLocalRelayServer({
  host = '127.0.0.1',
  port = 8780,
  redeemSecret = process.env.NWB_REDEEM_SECRET || 'nwb-local-dev-secret-change-in-prod',
  onLog = () => {},
} = {}) {
  /** @type {Map<string, Set<import('ws').WebSocket>>} */
  const rooms = new Map();
  /** @type {Map<string, Array<string>>} */
  const roomCipherHistory = new Map();
  /** @type {Map<string, string>} */
  const roomAuthTokens = new Map();
  /** @type {Set<string>} */
  const redeemedCodes = new Set();
  /** @type {Map<string, {freeUsed: number, packCredits: number, proUntil: number}>} */
  const localQuotas = new Map();

  function getRoomQuota(roomId) {
    if (!localQuotas.has(roomId)) {
      localQuotas.set(roomId, { freeUsed: 0, packCredits: 0, proUntil: 0 });
    }
    return localQuotas.get(roomId);
  }

  function sendJson(res, status, body) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  async function readJsonBody(req) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_ENVELOPE_BYTES) {
        throw new ProtocolError('Request body too large.', 413);
      }
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  }

  const httpServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = url.pathname;

      if (pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'nodeweare-bridge-local-relay',
          mode: 'e2ee-zero-knowledge',
          activeRooms: rooms.size,
          ts: Date.now(),
        });
      }

      if (pathname === '/api/quota' && req.method === 'GET') {
        const roomId = url.searchParams.get('room') || '';
        if (!/^nw_[A-Za-z0-9_-]{8,64}$/.test(roomId)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid room ID.' });
        }
        const q = getRoomQuota(roomId);
        return sendJson(res, 200, {
          ok: true,
          mode: 'local-unlimited',
          roomId,
          freeMonthlyLimit: 1000,
          freeUsed: q.freeUsed,
          packCredits: q.packCredits,
          proUntil: q.proUntil,
          proActive: q.proUntil > Date.now(),
        });
      }

      if (pathname === '/api/redeem' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const roomId = String(body.roomId || '');
        if (!/^nw_[A-Za-z0-9_-]{8,64}$/.test(roomId)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid room ID.' });
        }
        const check = verifyRedeemCode(body.code, redeemSecret);
        if (!check.valid) {
          return sendJson(res, 400, { ok: false, error: check.reason });
        }
        if (redeemedCodes.has(check.code)) {
          return sendJson(res, 409, { ok: false, error: 'Code has already been redeemed.' });
        }
        redeemedCodes.add(check.code);
        const q = getRoomQuota(roomId);
        q.packCredits += check.plan.creditsDelta;
        if (check.plan.proDays > 0) {
          const base = Math.max(Date.now(), q.proUntil);
          q.proUntil = base + check.plan.proDays * 86_400_000;
        }
        return sendJson(res, 200, {
          ok: true,
          plan: check.plan,
          quota: {
            packCredits: q.packCredits,
            proUntil: q.proUntil,
            proActive: q.proUntil > Date.now(),
          },
        });
      }

      // Static file hosting for web/ (Landing page + Mobile PWA)
      let relPath = pathname === '/' ? '/index.html' : pathname;
      if (relPath === '/app') relPath = '/app.html';
      const safePath = resolve(WEB_DIR, `.${relPath}`);
      if (!safePath.startsWith(WEB_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const content = await readFile(safePath);
      const mime = MIME_TYPES[extname(safePath)] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': extname(safePath) === '.html' ? 'no-cache' : 'public, max-age=300',
      });
      res.end(content);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const status = err instanceof ProtocolError ? err.status : 500;
      sendJson(res, status, { ok: false, error: err?.message || 'Internal error' });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_ENVELOPE_BYTES });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const match = url.pathname.match(/^\/ws\/(nw_[A-Za-z0-9_-]{8,64})$/);
      if (!match) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }
      const roomId = match[1];
      const existing = rooms.get(roomId);
      if (existing && existing.size >= MAX_CLIENTS_PER_ROOM) {
        socket.write('HTTP/1.1 429 Too Many Connections\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws._roomId = roomId;
        ws._alive = true;
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const roomId = ws._roomId;
    if (!rooms.has(roomId)) rooms.set(roomId, new Set());
    const peers = rooms.get(roomId);
    peers.add(ws);
    onLog(`[relay] peer joined room=${roomId} (connections=${peers.size})`);

    // Replay recent opaque ciphertext history to help newly connected mobile/agent catch up.
    const history = roomCipherHistory.get(roomId) || [];
    for (const rawFrame of history) {
      if (ws.readyState === ws.OPEN) ws.send(rawFrame);
    }

    ws.on('pong', () => {
      ws._alive = true;
    });

    ws.on('message', (data) => {
      try {
        const text = typeof data === 'string' ? data : data.toString('utf8');
        const frame = validateWireEnvelope(text);
        if (frame.type === 'ping') {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }
        if (frame.type === 'pong') return;
        if (frame.roomId !== roomId) {
          throw new ProtocolError('Envelope roomId mismatch.', 403);
        }
        const pinnedAuth = roomAuthTokens.get(roomId);
        if (!pinnedAuth) {
          roomAuthTokens.set(roomId, frame.auth);
        } else if (pinnedAuth !== frame.auth) {
          throw new ProtocolError('Room auth token mismatch.', 403);
        }

        // Store opaque ciphertext in bounded ring buffer
        let buf = roomCipherHistory.get(roomId);
        if (!buf) {
          buf = [];
          roomCipherHistory.set(roomId, buf);
        }
        buf.push(text);
        if (buf.length > MAX_ROOM_HISTORY) buf.shift();

        // Broadcast opaque ciphertext to all other peers in the room
        for (const peer of peers) {
          if (peer !== ws && peer.readyState === peer.OPEN) {
            peer.send(text);
          }
        }
      } catch (err) {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: 'error', error: err?.message || 'Invalid frame' }));
        }
      }
    });

    ws.on('close', () => {
      peers.delete(ws);
      if (peers.size === 0) rooms.delete(roomId);
      onLog(`[relay] peer left room=${roomId} (connections=${peers.size})`);
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws._alive) {
        ws.terminate();
        continue;
      }
      ws._alive = false;
      ws.ping();
    }
  }, 25_000);
  heartbeatTimer.unref();

  return {
    httpServer,
    wss,
    start() {
      return new Promise((resolveStart, rejectStart) => {
        httpServer.once('error', rejectStart);
        httpServer.listen(port, host, () => {
          const addr = httpServer.address();
          resolveStart({
            host: typeof addr === 'object' ? addr.address : host,
            port: typeof addr === 'object' ? addr.port : port,
          });
        });
      });
    },
    stop() {
      clearInterval(heartbeatTimer);
      for (const ws of wss.clients) ws.terminate();
      return new Promise((resolveStop) => httpServer.close(() => resolveStop()));
    },
  };
}

const QUICK_TUNNEL_RE = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i;

function spawnCloudflaredOnce(localPort, protocol, timeoutMs) {
  return new Promise((resolveTunnel, rejectTunnel) => {
    const args = ['tunnel', '--no-autoupdate', '--protocol', protocol, '--url', `http://127.0.0.1:${localPort}`];
    const child = spawn('cloudflared', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let settled = false;
    let combined = '';
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        rejectTunnel(new Error(`Timed out waiting for cloudflared (${protocol}).`));
      }
    }, timeoutMs);

    const onChunk = (buf) => {
      combined += buf.toString('utf8');
      if (combined.length > 32_768) combined = combined.slice(-16_384);
      const match = combined.match(QUICK_TUNNEL_RE);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        resolveTunnel({
          publicUrl: match[0],
          protocol,
          stop: () => {
            try {
              child.kill();
            } catch {
              // ignore
            }
          },
          process: child,
        });
      }
    };

    child.stdout.on('data', onChunk);
    child.stderr.on('data', onChunk);
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectTunnel(err);
      }
    });
    child.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        const tail = combined.trim().split('\n').slice(-3).join(' | ');
        rejectTunnel(new Error(`cloudflared (${protocol}) exited code=${code}: ${tail}`));
      }
    });
  });
}

/**
 * Spawns `cloudflared tunnel` with buffered URL parsing and automatic HTTP/2 fallback
 * when ISP/CGNAT blocks UDP QUIC (very common on residential networks).
 */
export async function startCloudflaredTunnel(localPort, { timeoutMs = 18_000 } = {}) {
  try {
    return await spawnCloudflaredOnce(localPort, 'http2', timeoutMs);
  } catch (http2Err) {
    return spawnCloudflaredOnce(localPort, 'quic', timeoutMs).catch(() => {
      throw http2Err;
    });
  }
}
