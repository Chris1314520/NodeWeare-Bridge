/**
 * "Continue when the quota is back" (Settings → Threads): when an agent stops because its plan quota
 * ran out and says when it resets, send "继续" to that conversation a minute after the reset — but only
 * if nothing has happened there since (the user may have moved on, deleted it, or continued by hand).
 * Timers live in memory; the host re-arms the ones still waiting when it starts.
 */
const GRACE_MS = 60_000;
const MAX_WAIT_MS = 24 * 60 * 60_000;

/**
 * @param {{
 *   enabled: () => boolean,
 *   lastMessageId: (conversationId: string) => string | null,
 *   isBusy: (conversationId: string) => boolean,
 *   resume: (conversationId: string) => Promise<unknown> | unknown,
 *   now?: () => number,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout,
 * }} deps
 */
export function createLimitResume({ enabled, lastMessageId, isBusy, resume, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  /** conversationId -> { timer, messageId, at } */
  const pending = new Map();

  function cancel(conversationId) {
    const p = pending.get(conversationId);
    if (!p) return false;
    clearTimer(p.timer);
    pending.delete(conversationId);
    return true;
  }

  /**
   * @param {{ conversationId: string, messageId: string, resetsAt: number|null }} hit  resetsAt in unix seconds
   * @returns {number|null} when it will continue (ms since epoch), or null when it won't
   */
  function schedule({ conversationId, messageId, resetsAt }) {
    cancel(conversationId);
    if (!enabled() || !resetsAt) return null;
    const at = Math.max(resetsAt * 1000 + GRACE_MS, now() + GRACE_MS);
    if (at - now() > MAX_WAIT_MS) return null;
    const timer = setTimer(() => {
      pending.delete(conversationId);
      // Only if the quota notice is still the last word and nobody is working there.
      if (lastMessageId(conversationId) !== messageId || isBusy(conversationId)) return;
      Promise.resolve()
        .then(() => resume(conversationId))
        .catch(() => {});
    }, at - now());
    timer.unref?.();
    pending.set(conversationId, { timer, messageId, at });
    return at;
  }

  return {
    schedule,
    cancel,
    pendingAt: (conversationId) => pending.get(conversationId)?.at ?? null,
    clear() {
      for (const id of [...pending.keys()]) cancel(id);
    },
  };
}
