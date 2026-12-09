/**
 * Undo instead of confirm: a delete leaves the screen at once but reaches the host only after
 * UNDO_MS, so Undo simply cancels it. If the window closes first, the pending deletes are sent
 * with `keepalive` so they still happen — closing never silently keeps what the user removed.
 */
export const UNDO_MS = 6000;

export function createDeferredDeletes(run: (id: string, keepalive: boolean) => Promise<unknown>, delay = UNDO_MS) {
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    /** Starts the countdown; `onFail` restores the item if the host refuses the delete. */
    schedule(id: string, onFail: (err: unknown) => void) {
      clearTimeout(pending.get(id));
      pending.set(id, setTimeout(() => {
        pending.delete(id);
        run(id, false).catch(onFail);
      }, delay));
    },
    /** True when the delete was still waiting (and is now called off). */
    cancel(id: string) {
      const timer = pending.get(id);
      if (timer === undefined) return false;
      clearTimeout(timer);
      pending.delete(id);
      return true;
    },
    has: (id: string) => pending.has(id),
    ids: () => [...pending.keys()],
    /** Sends every waiting delete now (window closing). */
    flush() {
      for (const [id, timer] of pending) {
        clearTimeout(timer);
        void run(id, true).catch(() => {});
      }
      pending.clear();
    },
  };
}
