/** Global keyboard shortcuts (listed in Settings → Shortcuts), the same keys as Claude Code / Codex. */
import { useEffect, useRef } from 'react';

export const SHORTCUTS = [
  { keys: 'Ctrl + N', label: 'scNewChat' },
  { keys: 'Ctrl + K', label: 'scPalette' },
  { keys: 'Ctrl + B', label: 'scSidebar' },
  { keys: 'Ctrl + ,', label: 'scSettings' },
  { keys: 'Enter / Ctrl + Enter', label: 'scSend' },
  { keys: 'Shift + Enter', label: 'scNewline' },
  { keys: 'Esc', label: 'scStop' },
] as const;

export interface ShortcutHandlers {
  newChat: () => void;
  palette: () => void;
  settings: () => void;
  sidebar: () => void;
}

export function useShortcuts(handlers: ShortcutHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const action = { n: 'newChat', k: 'palette', ',': 'settings', b: 'sidebar' }[e.key.toLowerCase()] as keyof ShortcutHandlers | undefined;
      if (!action) return;
      e.preventDefault();
      ref.current[action]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
