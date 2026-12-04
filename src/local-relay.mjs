/**
 * Local Zero-Knowledge E2EE Relay + Static Host for Desktop UI & Mobile PWA.
 * Pure Open-Source (MIT): zero billing/paywall logic; supports mounting custom /api/* handlers
 * so the Desktop Host Server and E2EE WebSocket Relay share one single clean port.
 */
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { validateWireEnvelope, ProtocolError, MAX_ENVELOPE_BYTES } from './protocol.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DEFAULT_WEB_DIR = resolve(__dirname, '../web');
const DIST_WEB_DIR = resolve(__dirname, '../web-dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const MAX_ROOM_HISTORY = 64;
const MAX_CLIENTS_PER_ROOM = 32;

export function createLocalRelayServer({
  host = '127.0.0.1',
  port = 8780,
  apiHandler = null,
  publicOnly = false,
  onLog = () => {},
} = {}) {
  /** @type {Map<string, Set<import('ws').WebSocket>>} */
  const rooms = new Map();
  /** @type {Map<string, Array<string>>} */
  const roomCipherHistory = new Map();
  /** @type {Map<string, string>} */
  const roomAuthTokens = new Map();

  function sendJson(res, status, body) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
  }

  const httpServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = url.pathname;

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

      if (!publicOnly && pathname.startsWith('/api/') && typeof apiHandler === 'function') {
        const handled = await apiHandler(req, res, url);
        if (handled !== false) return;
      }

      // Public relay only serves Mobile PWA, offline demo, shared assets, /api/health, and /ws/*.
      // Desktop UI and /api/* admin endpoints are strictly unreachable on publicOnly listeners.
      if (publicOnly) {
        if (pathname === '/') {
          res.writeHead(302, { Location: '/app.html', 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        const allowedPublic =
          pathname === '/app' ||
          pathname === '/app.html' ||
          pathname === '/mobile-demo.html' ||
          pathname === '/manifest.json' ||
          pathname === '/sw.js' ||
          pathname.startsWith('/assets/');
        if (!allowedPublic) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
      }

      // Mobile PWA routes always resolve cleanly from web/
      const isPwaRoute =
        publicOnly ||
        pathname === '/app' ||
        pathname === '/app.html' ||
        pathname === '/mobile-demo.html' ||
        pathname === '/manifest.json' ||
        pathname === '/sw.js';
      const hasDesktopDist = existsSync(resolve(DIST_WEB_DIR, 'index.html'));
      const activeRoot = !isPwaRoute && hasDesktopDist ? DIST_WEB_DIR : DEFAULT_WEB_DIR;

      let relPath = pathname === '/' ? '/index.html' : pathname;
      if (relPath === '/app') relPath = '/app.html';
      let safePath = resolve(activeRoot, `.${relPath}`);
      if (!safePath.startsWith(activeRoot)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      // Fallback static asset lookup into web/ for shared icons/PWA scripts
      if (!existsSync(safePath) && activeRoot === DIST_WEB_DIR) {
        const fallback = resolve(DEFAULT_WEB_DIR, `.${relPath}`);
        if (fallback.startsWith(DEFAULT_WEB_DIR) && existsSync(fallback)) {
          safePath = fallback;
        }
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

        let buf = roomCipherHistory.get(roomId);
        if (!buf) {
          buf = [];
          roomCipherHistory.set(roomId, buf);
        }
        buf.push(text);
        if (buf.length > MAX_ROOM_HISTORY) buf.shift();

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

export async function startCloudflaredTunnel(localPort, { timeoutMs = 18_000 } = {}) {
  try {
    return await spawnCloudflaredOnce(localPort, 'http2', timeoutMs);
  } catch (http2Err) {
    return spawnCloudflaredOnce(localPort, 'quic', timeoutMs).catch(() => {
      throw http2Err;
    });
  }
}
