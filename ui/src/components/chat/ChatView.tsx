/**
 * A conversation in the Claude Code / Codex layout: a slim header (title with its options menu on the
 * left, one button per right-hand panel on the right), the feed, approvals raised here, the composer,
 * and the right panel (process / changes / profile / members).
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowDown, ChevronDown, FolderTree, GitCompare, Globe, ListChecks, ListTree, PanelLeftOpen, Search, SquareTerminal, UserRound, Users, X } from 'lucide-react';
import { api } from '../../lib/api';
import { historyText } from '../../lib/history';
import { HistoryResults } from './HistoryResults';
import { providerLabel } from '../../lib/agents';
import { folderName, projectPathOf } from '../../lib/projects';
import { useStore } from '../../state/store';
import { useShell } from '../../shell/shell-context';
import { useChatCommands } from '../../shell/chat-commands';
import { useConversationActions } from '../../shell/conversation-actions';
import type { ChatMessage, Conversation } from '../../types';
import { AgentMark, Button, IconButton } from '../primitives';
import { MoreMenu } from '../MoreMenu';
import { RedlineTray } from '../RedlineTray';
import { Composer } from './Composer';
import { MessageBubble } from './MessageBubble';
import { SidePanel, panelLabels as labelsFor, panelTabs, type PanelTab } from './SidePanel';

const EMPTY_MESSAGES: readonly ChatMessage[] = [];

const PANEL_ICONS: Record<PanelTab, LucideIcon> = {
  todos: ListChecks,
  process: ListTree,
  changes: GitCompare,
  terminal: SquareTerminal,
  files: FolderTree,
  browser: Globe,
  profile: UserRound,
  members: Users,
};

export function ChatView({ conv }: { conv: Conversation }) {
  const { state, t, lang, actions, settings } = useStore();
  const conversationActions = useConversationActions();
  const { sidebarOpen, toggleSidebar } = useShell();
  const messages = state.messages[conv.id];
  const feedRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const members = useMemo(() => new Map(conv.members.map((m) => [m.ref, m])), [conv.members]);
  const last = messages?.[messages.length - 1];
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(conv.name);
  const [following, setFollowing] = useState(true);
  const ws = conv.workspace;
  const [panel, setPanel] = useState<{ open: boolean; tab: PanelTab }>({ open: false, tab: ws ? 'changes' : 'process' });
  const byId = useMemo(() => new Map((messages ?? EMPTY_MESSAGES).map((m) => [m.id, m])), [messages]);
  const busy = Boolean(state.busy[conv.id]);
  const term = searchOpen ? query.trim().toLowerCase() : '';
  const transfer = useRef<AbortController | null>(null);
  const [transferring, setTransferring] = useState(false);
  useLayoutEffect(() => {
    setTransferring(false);
    return () => { transfer.current?.abort(); transfer.current = null; };
  }, [conv.id]);
  const me = state.account?.name || '';
  const loading = state.loading[conv.id];
  const searchRef = useRef<HTMLInputElement>(null);

  // Settings → Diffs → open changes when a task finishes.
  useEffect(() => {
    const onFinished = (e: Event) => {
      const id = (e as CustomEvent).detail?.id;
      if (id === conv.id && ws && settings['diff.openOnFinish']) setPanel({ open: true, tab: 'changes' });
    };
    window.addEventListener('nw:turn-finished', onFinished);
    return () => window.removeEventListener('nw:turn-finished', onFinished);
  }, [conv.id, ws, settings]);

  useEffect(() => {
    stick.current = true;
    setFollowing(true);
  }, [conv.id]);

  // Follow the stream only while the reader is already at the bottom.
  useLayoutEffect(() => {
    const el = feedRef.current;
    if (el && !term && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages?.length, last?.content.length, last?.meta?.tools?.length, last?.meta?.todos, last?.meta?.subagents, conv.id, term]);

  const onScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setFollowing(stick.current);
  };

  const transferHistory = async (mode: 'copy' | 'export') => {
    if (transfer.current) return;
    const ctrl = new AbortController();
    transfer.current = ctrl;
    setTransferring(true);
    try {
      const content = await historyText((before, signal) => api.history(conv.id, before, '', signal), ctrl.signal, mode, conv.name);
      ctrl.signal.throwIfAborted();
      if (mode === 'copy') {
        try { await navigator.clipboard.writeText(content); actions.toast(t.copied); }
        catch { actions.toast(t.copyFailed, 'error'); }
      } else {
        const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
        try {
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `NodeWeare-${conv.id.replace(/[^a-zA-Z0-9._-]+/g, '-')}.md`;
          anchor.click();
        } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
      }
    } catch {
      if (!ctrl.signal.aborted) actions.toast(t.historyFailed, 'error');
    } finally {
      if (transfer.current === ctrl) { transfer.current = null; setTransferring(false); }
    }
  };
  // Optimistic: the header shows the new name at once; the store rolls it back if the host refuses.
  const rename = () => {
    const next = name.trim();
    if (!next) return;
    setEditing(false);
    if (next !== conv.name) void actions.renameConversation(conv.id, next);
  };
  const startRename = () => {
    setName(conv.name);
    setEditing(true);
  };
  const openSearch = () => {
    setSearchOpen(true);
    searchRef.current?.focus();
  };
  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
  };

  const lead = conv.kind === 'dm' || conv.kind === 'task' ? conv.members[0] : null;
  const project = projectPathOf(conv);
  const subline = ws
    ? `${lead ? `${lead.name} · ` : ''}${ws.computer ? t.homeComputer : project ? folderName(project) : ''}${ws.isolated && ws.branch ? ` · ${ws.branch}` : ''}`
    : lead
      ? `${lead.origin === 'remote' ? lead.hostName : t.local} · ${providerLabel(lead.provider)}`
      : conv.members.map((m) => `@${m.handle}`).join('  ');
  const tabs = panelTabs(conv);
  const panelLabels = labelsFor(t);
  const togglePanel = (tab: PanelTab) => setPanel((p) => (p.open && p.tab === tab ? { ...p, open: false } : { open: true, tab }));
  // From the command palette (Ctrl+K, Ctrl+F) and the sidebar's context menu.
  useChatCommands(conv.id, (cmd) => {
    if (cmd === 'search') openSearch();
    else if (cmd === 'rename') startRename();
    else if (cmd === 'copy' || cmd === 'export') void transferHistory(cmd);
    else if (tabs.includes(cmd.panel)) setPanel({ open: true, tab: cmd.panel });
  });
  const menuItems = conversationActions(conv, 'header', startRename).map((it) =>
    it.id === 'copy' || it.id === 'export' ? { ...it, disabled: transferring } : it);

  const renderRow = (m: ChatMessage) => (
    <MessageBubble
      key={m.id}
      msg={m}
      member={members.get(m.senderRef)}
      me={m.senderType === 'human' ? me : ''}
      t={t}
      lang={lang}
      timeFormat={settings['chat.timeFormat']}
      hideUntilDone={m.status === 'streaming' && !settings['chat.streaming']}
      onQuote={actions.setQuote}
      latest={m.id === last?.id}
      quoted={m.replyToId && m.senderType === 'human' ? byId.get(m.replyToId) || null : undefined}
    />
  );

  return (
    <div className="chat">
      <div className="chat-main">
        <header className="chat-head">
          <div className="chat-title">
            {!sidebarOpen && (
              <IconButton label={`${t.sbExpand} (Ctrl+B)`} onClick={toggleSidebar}>
                <PanelLeftOpen size={16} strokeWidth={1.8} />
              </IconButton>
            )}
            {editing ? (
              <form className="rename-form" onSubmit={(e) => { e.preventDefault(); rename(); }}>
                <input autoFocus className="input" aria-label={t.rename} maxLength={64} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} />
                <Button size="sm" disabled={!name.trim()} onClick={rename}>{t.save}</Button>
                <IconButton label={t.cancel} onClick={() => setEditing(false)}><X size={15} /></IconButton>
              </form>
            ) : (
              <MoreMenu
                label={t.convOptions}
                items={menuItems}
                className="chat-title-menu"
                trigger={({ open, toggle }) => (
                  <button type="button" className={`chat-title-btn ${open ? 'is-open' : ''}`} aria-expanded={open} title={t.convOptions} onClick={toggle}>
                    {lead ? <AgentMark agent={lead} size={20} status={busy ? 'busy' : null} optional /> : <Users size={16} strokeWidth={1.8} />}
                    <h1>{conv.name}</h1>
                    <ChevronDown size={14} strokeWidth={2} className="chat-title-caret" />
                  </button>
                )}
              />
            )}
            {!editing && (
              <span className="chat-sub" title={ws?.cwd}>
                {transferring ? t.historyLoading : busy ? t.typingReply : subline}
              </span>
            )}
          </div>
          <div className="chat-tools">
            <IconButton label={`${t.searchMessages} (Ctrl+F)`} aria-pressed={searchOpen} onClick={() => (searchOpen ? closeSearch() : openSearch())}>
              <Search size={16} strokeWidth={1.75} />
            </IconButton>
            {tabs.map((tab) => {
              const Icon = PANEL_ICONS[tab];
              const on = panel.open && panel.tab === tab;
              return (
                <IconButton key={tab} label={panelLabels[tab]} aria-pressed={on} className={on ? 'is-on' : ''} onClick={() => togglePanel(tab)}>
                  <Icon size={16} strokeWidth={1.8} />
                </IconButton>
              );
            })}
          </div>
        </header>
        {searchOpen && (
          <div className="conv-search">
            <input ref={searchRef} className="input" type="search" autoFocus value={query} aria-label={t.searchMessages} placeholder={t.searchMessages} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), closeSearch())} />
            <IconButton label={`${t.cancel} (Esc)`} onClick={closeSearch}><X size={16} /></IconButton>
          </div>
        )}

        <div className="feed" ref={feedRef} onScroll={onScroll}>
          <div className="feed-inner">
            {!term && loading === 'pending' && <p className="feed-empty" role="status">{t.convLoading}</p>}
            {!term && loading === 'failed' && (
              <p className="feed-empty feed-failed" role="alert">
                {t.convLoadFailed}
                <Button size="sm" onClick={() => actions.retryLoad(conv.id)}>{t.historyRetry}</Button>
              </p>
            )}
            {!term && !loading && messages?.length === 0 && <p className="feed-empty">{ws ? t.taskEmptyFeed : t.emptyFeed}</p>}
            {term
              ? <HistoryResults key={JSON.stringify([conv.id, term])} id={conv.id} query={term} t={t} renderRow={renderRow} />
              : (messages ?? EMPTY_MESSAGES).map(renderRow)}
          </div>
        </div>
        {!term && !following && (
          <div className="jump-latest">
            <Button size="sm" onClick={() => { const el = feedRef.current; if (el) el.scrollTop = el.scrollHeight; stick.current = true; setFollowing(true); }}>
              <ArrowDown size={14} />
              {t.latestMessage}
            </Button>
          </div>
        )}
        <div className="chat-approvals">
          <RedlineTray conversationId={conv.id} />
        </div>
        <Composer conv={conv} />
      </div>
      {panel.open && <SidePanel conv={conv} tab={panel.tab} onTab={(tab) => setPanel({ open: true, tab })} onClose={() => setPanel((p) => ({ ...p, open: false }))} />}
    </div>
  );
}
