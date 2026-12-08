/**
 * A tiny hub for host events that only a panel cares about (terminal output, discovered URLs,
 * "the folder changed"). The store forwards every SSE event here; panels subscribe while mounted.
 */
import { useEffect, useRef } from 'react';

type HostEvent = { type: string; [key: string]: unknown };
type Listener = (evt: HostEvent) => void;

const listeners = new Set<Listener>();

export function emitHostEvent(evt: HostEvent) {
  for (const fn of listeners) {
    try {
      fn(evt);
    } catch {
      // a panel's handler must never break the event stream
    }
  }
}

/** Calls `handler` for host events of the given types while the component is mounted. */
export function useHostEvent(types: string[], handler: Listener) {
  const ref = useRef(handler);
  ref.current = handler;
  const key = types.join('|');
  useEffect(() => {
    const wanted = new Set(key.split('|'));
    const fn: Listener = (evt) => {
      if (wanted.has(evt.type)) ref.current(evt);
    };
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, [key]);
}
