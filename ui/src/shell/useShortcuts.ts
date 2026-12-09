/** Global keyboard shortcuts (listed in Settings → Shortcuts), the same keys as Claude Code / Codex. */
import { useEffect, useRef } from 'react';

export const SHORTCUTS = [
  { keys: 'Ctrl + N', label: 'scNewChat' },
  { keys: 'Ctrl + K', label: 'scPalette' },
  { keys: 'Ctrl + F', label: 'scFind' },
  { keys: 'Ctrl + B', label: 'scSidebar' },
  { keys: 'Ctrl + ,', label: 'scSettings' },
  { keys: 'Ctrl + Z', label: 'scUndo' },
  { keys: 'Shift + F10', label: 'scMenu' },
  { keys: 'Enter / Ctrl + Enter', label: 'scSend' },
  { keys: 'Shift + Enter', label: 'scNewline' },
  { keys: 'Esc', label: 'scStop' },
] as const;

export interface ShortcutHandlers {
  newChat: () => void;
  palette: () => void;
  find: () => void;
  settings: () => void;
  sidebar: () => void;
}

/** Typing targets keep their own meaning for keys like Ctrl+Z. */
export const isEditable = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/** A text field with something typed in it: there Ctrl+Z undoes typing, not the last app action. */
export const hasTypedText = (el: EventTarget | null) =>
  isEditable(el) && Boolean((el as HTMLInputElement).value ?? (el as HTMLElement).textContent);

export function useShortcuts(handlers: ShortcutHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const action = ({ n: 'newChat', k: 'palette', f: 'find', ',': 'settings', b: 'sidebar' } as const)[e.key.toLowerCase() as 'n'];
      if (!action) return;
      e.preventDefault();
      ref.current[action]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
