/**
 * Resilient relay socket on top of uni.connectSocket (works on H5, App and mini-programs):
 * exponential-backoff reconnect, 25 s keep-alive pings, and an explicit close that stops retrying.
 */
const PING_MS = 25_000;

export function createRelaySocket({ url, onOpen, onFrame, onState }) {
  let task = null;
  let closed = false;
  let attempt = 0;
  let retryTimer = null;
  let pingTimer = null;

  const setState = (s) => onState && onState(s);

  function clearTimers() {
    if (retryTimer) clearTimeout(retryTimer);
    if (pingTimer) clearInterval(pingTimer);
    retryTimer = null;
    pingTimer = null;
  }

  function scheduleRetry() {
    if (closed) return;
    clearTimers();
    const delay = Math.min(10_000, 600 * 2 ** attempt++);
    setState('connecting');
    retryTimer = setTimeout(open, delay);
  }

  function open() {
    if (closed) return;
    setState('connecting');
    const current = uni.connectSocket({ url, complete: () => {} });
    task = current;
    current.onOpen(() => {
      if (task !== current) return;
      attempt = 0;
      setState('live');
      pingTimer = setInterval(() => send({ type: 'ping' }), PING_MS);
      onOpen && onOpen();
    });
    current.onMessage((ev) => {
      if (task !== current) return;
      let frame;
      try {
        frame = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
      } catch {
        return;
      }
      if (frame && frame.type === 'cipher') onFrame(frame);
    });
    current.onClose(() => {
      if (task === current) scheduleRetry();
    });
    current.onError(() => {
      if (task === current) {
        try {
          current.close({});
        } catch {
          // already closed
        }
      }
    });
  }

  function send(obj) {
    if (!task) return false;
    try {
      task.send({ data: JSON.stringify(obj) });
      return true;
    } catch {
      return false;
    }
  }

  open();

  return {
    send,
    /** Reconnect immediately (e.g. app returned to foreground). */
    kick() {
      if (closed) return;
      attempt = 0;
      const old = task;
      task = null;
      clearTimers();
      try {
        old && old.close({});
      } catch {
        // ignore
      }
      open();
    },
    close() {
      closed = true;
      clearTimers();
      const old = task;
      task = null;
      try {
        old && old.close({});
      } catch {
        // ignore
      }
      setState('idle');
    },
  };
}
