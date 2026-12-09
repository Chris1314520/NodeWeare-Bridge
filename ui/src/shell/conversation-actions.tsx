/**
 * What can be done to one conversation, defined once and offered wherever the conversation is:
 * its header menu, its sidebar row (right-click) and the command palette. Each place only passes
 * how renaming works there (in place in the sidebar, in the header elsewhere).
 */
import React from 'react';
import { Copy, Download, PanelRight, Pencil, Pin, RotateCcw, Search, Square, Trash2 } from 'lucide-react';
import { format } from '../lib/i18n';
import { useStore } from '../state/store';
import type { Conversation } from '../types';
import type { MenuItem } from '../components/MoreMenu';
import { panelLabels, panelTabs } from '../components/chat/SidePanel';
import { sendChatCommand, type ChatCommand } from './chat-commands';

export interface CommandItem extends MenuItem {
  id: string;
  /** Shortcut shown next to the command (the palette lists it). */
  keys?: string;
}

type Where = 'header' | 'sidebar' | 'palette';

export function useConversationActions() {
  const { state, t, actions, pins, nav } = useStore();
  return (conv: Conversation, where: Where, rename?: () => void): CommandItem[] => {
    const busy = Boolean(state.busy[conv.id]);
    const pinned = pins.includes(conv.id);
    const inView = nav === 'chat' && state.activeId === conv.id;
    // Commands for the conversation view: open it first when it is not the one on screen.
    const view = (cmd: ChatCommand) => () => {
      if (!inView) actions.openConversation(conv.id);
      sendChatCommand(conv.id, cmd);
    };
    const ws = conv.workspace;
    const hasSession = Object.keys(conv.sessions || {}).length > 0;
    const icon = (I: typeof Pin) => <I size={14} strokeWidth={1.9} />;

    const items: CommandItem[] = [];
    if (where === 'palette') {
      if (busy) items.push({ id: 'stop', label: t.cmdStop, icon: icon(Square), keys: 'Esc', onClick: () => void actions.stop(conv.id) });
      items.push({ id: 'find', label: t.cmdFind, icon: icon(Search), keys: 'Ctrl+F', onClick: view('search') });
    }
    items.push(
      { id: 'pin', label: pinned ? t.unpin : t.pin, icon: icon(Pin), onClick: () => actions.togglePin(conv.id) },
      { id: 'rename', label: t.rename, icon: icon(Pencil), onClick: rename || view('rename') },
    );
    if (where !== 'sidebar') {
      if (ws || hasSession) items.push({ id: 'new-session', label: t.newSession, icon: icon(RotateCcw), disabled: busy, onClick: () => void actions.resetSession(conv.id) });
      items.push(
        { id: 'copy', label: t.copyConversation, icon: icon(Copy), onClick: view('copy') },
        { id: 'export', label: t.exportConversation, icon: icon(Download), onClick: view('export') },
      );
    }
    if (where === 'palette') {
      const labels = panelLabels(t);
      for (const tab of panelTabs(conv)) {
        items.push({ id: `panel:${tab}`, label: format(t.cmdPanel, { name: labels[tab] }), icon: icon(PanelRight), onClick: view({ panel: tab }) });
      }
    }
    items.push({ id: 'delete', label: t.deleteConversation, icon: icon(Trash2), danger: true, divider: true, disabled: busy, onClick: () => actions.deleteConversation(conv.id) });
    return items;
  };
}
