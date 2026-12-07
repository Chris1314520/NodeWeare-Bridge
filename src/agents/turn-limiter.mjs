/**
 * Caps how many local agent turns run at once (Settings → Threads → "Run at most N at once"),
 * plus an optional cap per agent (an agent profile's "at most N at once").
 *
 * Turns past a cap wait in FIFO order; a turn held back only by its own agent's cap does not block
 * other agents queued behind it. A waiting turn that is stopped leaves the queue without ever starting.
 * Caps are read on every release, so changing a setting takes effect immediately.
 */
export function createTurnLimiter({ getMax = () => 3, onChange = () => {} } = {}) {
  let running = 0;
  /** @type {Array<{ start: () => void, info: object, key: string|null, keyMax: number }>} */
  const queue = [];
  const active = new Map(); // id -> info
  const runningByKey = new Map(); // agent key -> running count
  let seq = 0;

  const globalFree = () => running < Math.max(1, getMax());
  const keyFree = (key, keyMax) => !key || !keyMax || (runningByKey.get(key) || 0) < keyMax;

  const status = () => ({ running, queued: queue.length, active: [...active.values()], waiting: queue.map((q) => q.info) });
  const notify = () => onChange(status());

  const pump = () => {
    for (let i = 0; i < queue.length && globalFree(); ) {
      const item = queue[i];
      if (keyFree(item.key, item.keyMax)) {
        queue.splice(i, 1);
        item.start();
      } else {
        i += 1;
      }
    }
    notify();
  };

  return {
    /**
     * Runs `fn` once a slot is free.
     * @template T
     * @param {() => Promise<T>} fn
     * @param {{ signal?: AbortSignal, info?: object, key?: string|null, keyMax?: number, onQueued?: (position: number) => void }} [opts]
     *   key / keyMax: at most `keyMax` turns with the same key run together (0 = only the global cap)
     * @returns {Promise<T>}
     */
    run(fn, { signal, info = {}, key = null, keyMax = 0, onQueued } = {}) {
      const id = ++seq;
      const cap = Number.isInteger(keyMax) && keyMax > 0 ? keyMax : 0;
      const entry = { id, since: Date.now(), ...info, ...(cap ? { agentCap: cap } : {}) };
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('Agent turn aborted by user.'));
        let onAbort = null;
        const start = () => {
          if (onAbort) signal?.removeEventListener('abort', onAbort);
          running += 1;
          if (key) runningByKey.set(key, (runningByKey.get(key) || 0) + 1);
          active.set(id, { ...entry, startedAt: Date.now() });
          Promise.resolve()
            .then(fn)
            .then(resolve, reject)
            .finally(() => {
              running -= 1;
              if (key) {
                const left = (runningByKey.get(key) || 1) - 1;
                if (left > 0) runningByKey.set(key, left);
                else runningByKey.delete(key);
              }
              active.delete(id);
              pump();
            });
        };
        // After every pump, anything still queued while the global cap has room is held by its own agent's
        // cap — so only an earlier turn of the same agent can be "ahead" of this one.
        const ahead = Boolean(key) && queue.some((q) => q.key === key);
        if (globalFree() && keyFree(key, cap) && !ahead) {
          start();
          notify();
          return;
        }
        const item = { start, info: entry, key, keyMax: cap };
        queue.push(item);
        onAbort = () => {
          const i = queue.indexOf(item);
          if (i >= 0) queue.splice(i, 1);
          notify();
          reject(new Error('Agent turn aborted by user.'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        onQueued?.(queue.length);
        notify();
      });
    },

    /** Re-checks the queue (call after raising a cap). */
    pump,

    status,
  };
}
