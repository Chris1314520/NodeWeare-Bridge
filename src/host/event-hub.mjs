/**
 * Server-Sent Events hub for the desktop UI.
 * Keeps idle connections alive through proxies with comment heartbeats and tells
 * EventSource to reconnect quickly after a host restart.
 */
const HEARTBEAT_MS = 20_000;
const MAX_CLIENTS = 24;
const MAX_PENDING_BYTES = 1024 * 1024;

export function createEventHub() {
  /** @type {Set<import('node:http').ServerResponse>} */
  const clients = new Set();
  function send(res, line) {
    if (res.destroyed || res.writableLength + Buffer.byteLength(line) > MAX_PENDING_BYTES) {
      clients.delete(res);
      res.destroy();
      return;
    }
    res.write(line);
  }

  const heartbeat = setInterval(() => {
    for (const res of clients) {
      try {
        send(res, ': keepalive\n\n');
      } catch {
        clients.delete(res);
      }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    attach(req, res) {
      if (clients.size >= MAX_CLIENTS) {
        res.writeHead(503, { 'Retry-After': '5' });
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: 1500\ndata: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);
      clients.add(res);
      const cleanup = () => clients.delete(res);
      req.on('close', cleanup);
      res.on('close', cleanup);
      res.on('error', cleanup);
    },

    broadcast(evt) {
      if (clients.size === 0) return;
      const line = `data: ${JSON.stringify(evt)}\n\n`;
      for (const res of clients) {
        try {
          send(res, line);
        } catch {
          clients.delete(res);
        }
      }
    },

    close() {
      clearInterval(heartbeat);
      for (const res of clients) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      clients.clear();
    },
  };
}
