/**
 * Local Zero-Knowledge E2EE Relay + static host for the Desktop UI & Mobile app.
 * Pure Open-Source (MIT): the relay only ever sees opaque AES-256-GCM ciphertext.
 *
 * One factory, two roles:
 *   site: 'admin'  -> loopback-only listener: desktop UI + /api/* (via apiHandler) + relay
 *   site: 'public' -> tunnel/LAN-facing listener: mobile app + /ws/* relay + /api/health only
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { validateWireEnvelope, ProtocolError, MAX_ENVELOPE_BYTES } from './protocol.mjs';
import { serveStatic } from './static-files.mjs';

const MAX_ROOM_HISTORY = 64;
const MAX_CLIENTS_PER_ROOM = 32;
const MAX_TOTAL_CLIENTS = 256;
/** Bounded offline buffers: anyone who can reach a public relay can open rooms, so cap memory. */
const MAX_BUFFERED_ROOMS = 256;
const MAX_ROOM_HISTORY_BYTES = 512 * 1024;
const MAX_TOTAL_HISTORY_BYTES = 16 * 1024 * 1024;
const MAX_QUEUED_PEER_BYTES = 1024 * 1024;
const IDLE_ROOM_TTL_MS = 30 * 60_000;

export function createLocalRelayServer({
  host = '127.0.0.1',
  port = 8780,
  apiHandler = null,
  publicOnly = false,
  onLog = () => {},
} = {}) {
  const site = publicOnly ? 'public' : 'admin';
  /** @type {Map<string, Set<import('ws').WebSocket>>} */
  const rooms = new Map();
  /** roomId -> { frames: string[], bytes: number, auth: string, touchedAt: number } (Map order = LRU order) */
  const roomBuffers = new Map();
  let totalHistoryBytes = 0;

  function deleteBuffer(roomId) {
    totalHistoryBytes -= roomBuffers.get(roomId)?.bytes || 0;
    roomBuffers.delete(roomId);
  }

  function reserveBuffer(roomId) {
    if (roomBuffers.has(roomId)) return true;
    if (roomBuffers.size >= MAX_BUFFERED_ROOMS) {
      // A live LRU entry must not prevent us from evicting the next idle entry.
      for (const candidate of roomBuffers.keys()) {
        if (rooms.has(candidate)) continue;
        deleteBuffer(candidate);
        break;
      }
    }
    if (roomBuffers.size >= MAX_BUFFERED_ROOMS) return false;
    roomBuffers.set(roomId, { frames: [], bytes: 0, auth: null, touchedAt: Date.now() });
    return true;
  }

  function touchBuffer(roomId) {
    if (!reserveBuffer(roomId)) throw new ProtocolError('Relay room capacity reached.', 429);
    const buf = roomBuffers.get(roomId);
    roomBuffers.delete(roomId);
    buf.touchedAt = Date.now();
    roomBuffers.set(roomId, buf);
    return buf;
  }

  function removeOldestFrame(buf) {
    const bytes = Buffer.byteLength(buf.frames.shift(), 'utf8');
    buf.bytes -= bytes;
    totalHistoryBytes -= bytes;
  }

  function rememberFrame(buf, text) {
    const bytes = Buffer.byteLength(text, 'utf8');
    buf.frames.push(text);
    buf.bytes += bytes;
    totalHistoryBytes += bytes;
    while (buf.frames.length > MAX_ROOM_HISTORY || buf.bytes > MAX_ROOM_HISTORY_BYTES) removeOldestFrame(buf);
    while (totalHistoryBytes > MAX_TOTAL_HISTORY_BYTES) {
      const oldest = [...roomBuffers.values()].find((entry) => entry.frames.length > 0);
      if (!oldest) break;
      removeOldestFrame(oldest);
    }
  }

  function sendFrame(ws, text) {
    if (ws.readyState !== ws.OPEN) return false;
    if (ws.bufferedAmount + Buffer.byteLength(text, 'utf8') > MAX_QUEUED_PEER_BYTES) {
      ws.terminate();
      return false;
    }
    try {
      ws.send(text, (err) => { if (err) ws.terminate(); });
      return true;
    } catch {
      ws.terminate();
      return false;
    }
  }

  function sendJson(res, status, body) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  const httpServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://relay.local');
      const { pathname } = url;

      if (pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'nodeweare-oss-host',
          license: 'MIT',
          mode: 'e2ee-zero-knowledge',
          activeRooms: rooms.size,
          ts: Date.now(),
        });
      }

      if (pathname.startsWith('/api/')) {
        if (site === 'admin' && typeof apiHandler === 'function') {
          const handled = await apiHandler(req, res, url);
          if (handled !== false) return;
        }
        return sendJson(res, 404, { ok: false, error: 'Not found' });
      }

      if (await serveStatic(req, res, pathname, site)) return;
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const status = err instanceof ProtocolError ? err.status : Number(err?.status) || 500;
      sendJson(res, status, { ok: false, error: err?.message || 'Internal error' });
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_ENVELOPE_BYTES });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      // Admin listener serves desktop UI + guarded /api/* only; never accept cross-origin WS upgrades here.
      if (site === 'admin' && typeof apiHandler === 'function') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const match = url.pathname.match(/^\/ws\/(nw_[A-Za-z0-9_-]{8,64})$/);
      if (!match) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }
      const roomId = match[1];
      const existing = rooms.get(roomId);
      if (wss.clients.size >= MAX_TOTAL_CLIENTS || (existing && existing.size >= MAX_CLIENTS_PER_ROOM)) {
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

    ws.on('error', () => ws.terminate());
    for (const rawFrame of roomBuffers.get(roomId)?.frames || []) {
      if (!sendFrame(ws, rawFrame)) break;
    }

    ws.on('pong', () => {
      ws._alive = true;
    });

    ws.on('message', (data) => {
      try {
        const text = typeof data === 'string' ? data : data.toString('utf8');
        const frame = validateWireEnvelope(text);
        if (frame.type === 'ping') {
          ws._alive = true;
          sendFrame(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }
        if (frame.type === 'pong') {
          ws._alive = true;
          return;
        }
        if (frame.roomId !== roomId) {
          throw new ProtocolError('Envelope roomId mismatch.', 403);
        }
        const existingAuth = roomBuffers.get(roomId)?.auth;
        if (existingAuth && existingAuth !== frame.auth) throw new ProtocolError('Room auth token mismatch.', 403);
        const buf = touchBuffer(roomId);
        if (!buf.auth) buf.auth = frame.auth;

        // Streaming deltas / presence are live-only: never let them evict real history.
        if (frame.eph !== 1) {
          rememberFrame(buf, text);
        }

        for (const peer of peers) {
          if (peer !== ws) sendFrame(peer, text);
        }
      } catch (err) {
        sendFrame(ws, JSON.stringify({ type: 'error', error: err?.message || 'Invalid frame' }));
      }
    });

    ws.on('close', () => {
      peers.delete(ws);
      if (peers.size === 0) rooms.delete(roomId);
      onLog(`[relay] peer left room=${roomId} (connections=${peers.size})`);
    });
  });

  const heartbeatTimer = setInterval(() => {
    const cutoff = Date.now() - IDLE_ROOM_TTL_MS;
    for (const [roomId, buf] of roomBuffers) {
      if (!rooms.has(roomId) && buf.touchedAt < cutoff) deleteBuffer(roomId);
    }
    for (const ws of wss.clients) {
      if (!ws._alive || ws.bufferedAmount >= MAX_QUEUED_PEER_BYTES) {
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

function spawnCloudflaredOnce(localPort, protocol, timeoutMs, onExit = null) {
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
      } else if (typeof onExit === 'function') {
        onExit(code);
      }
    });
  });
}

export async function startCloudflaredTunnel(localPort, { timeoutMs = 18_000, onExit = null } = {}) {
  try {
    return await spawnCloudflaredOnce(localPort, 'http2', timeoutMs, onExit);
  } catch (http2Err) {
    return spawnCloudflaredOnce(localPort, 'quic', timeoutMs, onExit).catch(() => {
      throw http2Err;
    });
  }
}
