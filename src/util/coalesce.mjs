/**
 * Coalesces high-frequency streaming text deltas (token-level SSE / CLI chunks) into
 * a few larger flushes. Cuts SSE + E2EE frame counts by 10-50x without adding visible latency.
 */
export function createDeltaCoalescer(flush, intervalMs = 40) {
  let pending = '';
  let timer = null;

  const drain = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return;
    const chunk = pending;
    pending = '';
    flush(chunk);
  };

  return {
    push(chunk) {
      if (!chunk) return;
      pending += chunk;
      if (!timer) timer = setTimeout(drain, intervalMs);
    },
    /** Emits whatever is buffered right now (call before sending a final/done event). */
    flush: drain,
  };
}
