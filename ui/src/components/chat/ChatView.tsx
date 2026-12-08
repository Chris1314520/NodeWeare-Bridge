/**
 * A conversation in the Claude Code / Codex layout: a slim header (title with its options menu on the
 * left, one button per right-hand panel on the right), the feed, approvals raised here, the composer,
 * and the right panel (process / changes / profile / members).
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowDown, ChevronDown, Copy, Download, FolderTree, GitCompare, Globe, ListChecks, ListTree, PanelLeftOpen, Pencil, Pin, RotateCcw, Search, SquareTerminal, Trash2, UserRound, Users, X } from 'lucide-react';
import { providerLabel } from '../../lib/agents';
import { folderName, projectPathOf } from '../../lib/projects';
import { useStore } from '../../state/store';
import { useShell } from '../../shell/shell-context';
import type { Conversation } from '../../types';
import { AgentMark, Button, IconButton } from '../primitives';
import { MoreMenu } from '../MoreMenu';
import { RedlineTray } from '../RedlineTray';
import { Composer } from './Composer';
import { MessageBubble } from './MessageBubble';
import { SidePanel, panelLabels as labelsFor, panelTabs, type PanelTab } from './SidePanel';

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
  const { state, t, actions, pins, settings } = useStore();
  const { sidebarOpen, toggleSidebar } = useShell();
  const messages = state.messages[conv.id];
  const feedRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const members = new Map(conv.members.map((m) => [m.ref, m]));
  const last = messages?.[messages.length - 1];
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(conv.name);
  const [following, setFollowing] = useState(true);
  const ws = conv.workspace;
  const [panel, setPanel] = useState<{ open: boolean; tab: PanelTab }>({ open: false, tab: ws ? 'changes' : 'process' });
  const byId = new Map((messages || []).map((m) => [m.id, m]));
  const busy = Boolean(state.busy[conv.id]);
  const term = query.trim().toLocaleLowerCase();
  const visible = (messages || []).filter((m) => !term || `${m.senderName} ${m.content}`.toLocaleLowerCase().includes(term));
  const me = state.account?.name || '';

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
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages?.length, last?.content.length, last?.meta?.tools?.length, last?.meta?.todos, last?.meta?.subagents, conv.id]);

  const onScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setFollowing(stick.current);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText((messages || []).map((m) => `${m.senderName}:\n${m.content}`).join('\n\n'));
      actions.toast(t.copied);
    } catch {
      actions.toast(t.copyFailed, 'error');
    }
  };
  const exportMessages = () => {
    const content = [`# ${conv.name}`, ...(messages || []).map((m) => `## ${m.senderName} · ${new Date(m.createdAt).toISOString()} · ${m.status}\n\n${m.content}`)].join('\n\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `NodeWeare-${conv.id.replace(/[^a-zA-Z0-9._-]+/g, '-')}.md`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const rename = async () => {
    if (name.trim() && (await actions.renameConversation(conv.id, name.trim()))) setEditing(false);
  };

  const lead = conv.kind === 'dm' || conv.kind === 'task' ? conv.members[0] : null;
  const pinned = pins.includes(conv.id);
  const hasSession = Object.keys(conv.sessions || {}).length > 0;
  const project = projectPathOf(conv);
  const subline = ws
    ? `${lead ? `${lead.name} · ` : ''}${ws.computer ? t.homeComputer : project ? folderName(project) : ''}${ws.isolated && ws.branch ? ` · ${ws.branch}` : ''}`
    : lead
      ? `${lead.origin === 'remote' ? lead.hostName : t.local} · ${providerLabel(lead.provider)}`
      : conv.members.map((m) => `@${m.handle}`).join('  ');
  const tabs = panelTabs(conv);
  const panelLabels = labelsFor(t);
  const togglePanel = (tab: PanelTab) => setPanel((p) => (p.open && p.tab === tab ? { ...p, open: false } : { open: true, tab }));
  const menuItems = [
    { label: pinned ? t.unpin : t.pin, icon: <Pin size={14} />, onClick: () => actions.togglePin(conv.id) },
    { label: t.rename, icon: <Pencil size={14} />, onClick: () => { setName(conv.name); setEditing(true); } },
    ...(ws || hasSession ? [{ label: t.newSession, icon: <RotateCcw size={14} />, onClick: () => actions.resetSession(conv.id), disabled: busy }] : []),
    { label: t.copyConversation, icon: <Copy size={14} />, onClick: copy, disabled: !messages?.length },
    { label: t.exportConversation, icon: <Download size={14} />, onClick: exportMessages, disabled: !messages?.length },
    { label: t.deleteConversation, icon: <Trash2 size={14} />, danger: true, disabled: busy, onClick: () => window.confirm(t.confirmDelete) && actions.deleteConversation(conv.id) },
  ];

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
                <input autoFocus className="input" aria-label={t.rename} maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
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
                {busy ? t.typingReply : subline}
              </span>
            )}
          </div>
          <div className="chat-tools">
            <IconButton label={t.searchMessages} aria-pressed={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setQuery(''); }}>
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
            <input className="input" type="search" autoFocus value={query} aria-label={t.searchMessages} placeholder={t.searchMessages} onChange={(e) => setQuery(e.target.value)} />
            <span>{visible.length} / {messages?.length || 0}</span>
            <IconButton label={t.cancel} onClick={() => { setSearchOpen(false); setQuery(''); }}><X size={16} /></IconButton>
          </div>
        )}

        <div className="feed" ref={feedRef} onScroll={onScroll}>
          <div className="feed-inner">
            {messages?.length === 0 && <p className="feed-empty">{ws ? t.taskEmptyFeed : t.emptyFeed}</p>}
            {term && visible.length === 0 && <p className="feed-empty">{t.noMatches}</p>}
            {visible.map((m) => (
              <MessageBubble
                key={m.id}
                msg={m}
                member={members.get(m.senderRef)}
                me={me}
                latest={m.id === last?.id}
                quoted={m.replyToId && m.senderType === 'human' ? byId.get(m.replyToId) || null : undefined}
              />
            ))}
          </div>
        </div>
        {!following && (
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
