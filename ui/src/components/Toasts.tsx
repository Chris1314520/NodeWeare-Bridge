import React from 'react';
import { useStore } from '../state/store';

export function Toasts() {
  const { state, actions } = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {state.toasts.map((toast) => (
        <button key={toast.id} type="button" className={`toast tone-${toast.tone}`} onClick={() => actions.dismissToast(toast.id)}>
          {toast.text}
        </button>
      ))}
    </div>
  );
}
