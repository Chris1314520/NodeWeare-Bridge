/**
 * A conversation: header (avatar, title, where it works), the bubble feed, approvals raised here,
 * the composer, and the collapsible right panel (process / changes / profile / members).
 * Clicking the avatar opens the profile card (or the member list in groups).
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Copy, Download, FolderGit2, PanelRightClose, PanelRightOpen, Pencil, Pin, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useStore } from '../../state/store';
import type { Conversation } from '../../types';
import { AgentMark, Button, IconButton } from '../primitives';
import { MoreMenu } from '../MoreMenu';
import { RedlineTray } from '../RedlineTray';
import { Composer } from './Composer';
import { MessageBubble } from './MessageBubble';
import { SidePanel, type PanelTab } from './SidePanel';

function GroupAvatar({ conv }: { conv: Conversation }) {
  return (
    <span className="group-avatar" aria-hidden>
      {conv.members.slice(0, 4).map((m) => (
        <AgentMark key={m.ref} agent={m} size={17} />
      ))}
    </span>
  );
}

export function ChatView({ conv }: { conv: Conversation }) {
  const { state, t, actions, pins, settings } = useStore();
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
  }, [messages?.length, last?.content.length, last?.meta?.tools?.length, conv.id]);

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
  const openWho = () => setPanel({ open: true, tab: conv.kind === 'group' ? 'members' : 'profile' });
  const subline = ws
    ? `${ws.isolated ? ws.branch : ws.cwd}${lead ? ` · ${lead.name}` : ''}`
    : lead
      ? `${lead.origin === 'remote' ? `${t.remote} · ${lead.hostName}` : t.local} · ${lead.provider}`
      : conv.members.map((m) => `@${m.handle}`).join('  ');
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
            <button type="button" className="chat-who" aria-label={conv.kind === 'group' ? t.panelMembers : t.panelProfile} title={conv.kind === 'group' ? t.panelMembers : t.panelProfile} onClick={openWho}>
              {lead ? <AgentMark agent={lead} size={36} status={busy ? 'busy' : 'online'} optional /> : <GroupAvatar conv={conv} />}
            </button>
            <div className="chat-title-text">
              {editing ? (
                <form className="rename-form" onSubmit={(e) => { e.preventDefault(); rename(); }}>
                  <input autoFocus className="input" aria-label={t.rename} maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
                  <Button size="sm" disabled={!name.trim()} onClick={rename}>{t.save}</Button>
                  <IconButton label={t.cancel} onClick={() => setEditing(false)}><X size={15} /></IconButton>
                </form>
              ) : (
                <h1>{conv.name}</h1>
              )}
              <p className="chat-sub" title={ws?.cwd}>
                {ws && <FolderGit2 size={12} strokeWidth={1.75} />}
                <span>{busy ? t.typingReply : subline}</span>
              </p>
            </div>
          </div>
          <div className="chat-tools">
            <IconButton label={t.searchMessages} aria-pressed={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setQuery(''); }}>
              <Search size={16} strokeWidth={1.75} />
            </IconButton>
            <IconButton label={panel.open ? t.closePanel : ws ? t.changes : t.process} aria-pressed={panel.open} onClick={() => setPanel((p) => ({ ...p, open: !p.open }))}>
              {panel.open ? <PanelRightClose size={17} strokeWidth={1.75} /> : <PanelRightOpen size={17} strokeWidth={1.75} />}
            </IconButton>
            <MoreMenu label={t.more} items={menuItems} />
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
              <MessageBubble key={m.id} msg={m} member={members.get(m.senderRef)} me={me} quoted={m.replyToId && m.senderType === 'human' ? byId.get(m.replyToId) || null : undefined} />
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
