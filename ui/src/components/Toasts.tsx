/**
 * Toasts, bottom right. A toast may carry one reversing action (Undo): it is a real button, and
 * Ctrl+Z runs the newest one unless the focused text field has typing of its own to undo.
 */
import React, { useEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { hasTypedText } from '../shell/useShortcuts';

export function Toasts() {
  const { state, actions } = useStore();
  const latestUndo = [...state.toasts].reverse().find((toast) => toast.action);
  const undoRef = useRef(latestUndo);
  undoRef.current = latestUndo;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const toast = undoRef.current;
      if (!toast?.action || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || hasTypedText(e.target)) return;
      e.preventDefault();
      actions.dismissToast(toast.id);
      toast.action.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions]);

  return (
    <div className="toasts" aria-live="polite">
      {state.toasts.map((toast) => (
        <div key={toast.id} className={`toast tone-${toast.tone} ${toast.action ? 'has-action' : ''}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <button type="button" className="toast-text" onClick={() => actions.dismissToast(toast.id)}>
            {toast.text}
          </button>
          {toast.action && (
            <button
              type="button"
              className="toast-action"
              title={`${toast.action.label} (Ctrl+Z)`}
              onClick={() => {
                actions.dismissToast(toast.id);
                toast.action!.run();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
