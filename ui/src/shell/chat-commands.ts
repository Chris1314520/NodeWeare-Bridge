/**
 * Commands aimed at one conversation's view (search, rename, copy, export, open a panel) from
 * outside it: the command palette and the sidebar's context menu. The view may not be mounted
 * yet (the command also opens the conversation), so the newest command waits until it is.
 */
import { useEffect, useRef } from 'react';
import type { PanelTab } from '../components/chat/SidePanel';

export type ChatCommand = 'search' | 'rename' | 'copy' | 'export' | { panel: PanelTab };

const bus = new EventTarget();
let waiting: { id: string; cmd: ChatCommand } | null = null;

export function sendChatCommand(id: string, cmd: ChatCommand) {
  waiting = { id, cmd };
  bus.dispatchEvent(new Event('command'));
}

/** Used by the conversation view: runs commands for `id`, including one sent just before it mounted. */
export function useChatCommands(id: string, run: (cmd: ChatCommand) => void) {
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    const take = () => {
      if (waiting?.id !== id) return;
      const { cmd } = waiting;
      waiting = null;
      runRef.current(cmd);
    };
    take();
    bus.addEventListener('command', take);
    return () => bus.removeEventListener('command', take);
  }, [id]);
}
