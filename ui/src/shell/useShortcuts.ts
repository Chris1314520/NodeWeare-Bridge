/** Global keyboard shortcuts (listed in Settings → Shortcuts). */
import { useEffect } from 'react';
import { NAV_PAGES, type NavPage } from '../state/store';

export const SHORTCUTS = [
  { keys: 'Ctrl + 1 … 6', label: 'scNav' },
  { keys: 'Ctrl + N', label: 'scNewTask' },
  { keys: 'Ctrl + ,', label: 'scSettings' },
  { keys: 'Ctrl + K', label: 'scSearch' },
  { keys: 'Enter / Ctrl + Enter', label: 'scSend' },
  { keys: 'Shift + Enter', label: 'scNewline' },
  { keys: 'Esc', label: 'scStop' },
] as const;

export function useShortcuts({ setNav, newTask }: { setNav: (p: NavPage) => void; newTask: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (/^[1-6]$/.test(key)) {
        e.preventDefault();
        setNav(NAV_PAGES[Number(key) - 1]);
      } else if (key === 'n' && !e.shiftKey) {
        e.preventDefault();
        newTask();
      } else if (key === ',') {
        e.preventDefault();
        setNav('settings');
      } else if (key === 'k') {
        e.preventDefault();
        document.getElementById('page-search')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setNav, newTask]);
}
