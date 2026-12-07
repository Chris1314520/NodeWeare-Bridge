import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Copy, Download, FileDiff, FolderGit2, MoreHorizontal, Pencil, Pin, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useStore } from '../state/store';
import type { ChatMessage, Conversation, ConversationMember, GroupMode, PermissionMode } from '../types';
import { Markdown } from '../lib/markdown';
import { format } from '../lib/i18n';
import { AgentMark, Button, IconButton } from './primitives';
import { Composer } from './Composer';
import { RedlineTray } from './RedlineTray';
import { ToolTimeline } from './ToolTimeline';
import { ChangesPanel } from './ChangesPanel';

const MODES: GroupMode[] = ['directed', 'coordinator', 'handoff'];
const PERMISSIONS: PermissionMode[] = ['supervised', 'edits', 'full'];

/** Compact per-task permission switch (T3 Code-style), next to the task title. */
function PermissionSwitch({ conv }: { conv: Conversation }) {
  const { t, actions } = useStore();
  const label = { supervised: t.permSupervised, edits: t.permEdits, full: t.permFull };
  const hint = { supervised: t.permSupervisedHint, edits: t.permEditsHint, full: t.permFullHint };
  const current = conv.permissionMode || 'edits';
  return (
    <div className="segmented perm" role="radiogroup" aria-label={t.permissionMode} style={{ '--idx': PERMISSIONS.indexOf(current) } as React.CSSProperties}>
      <span className="segmented-thumb" aria-hidden />
      {PERMISSIONS.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={current === m} title={hint[m]} onClick={() => current !== m && actions.setPermissionMode(conv.id, m)}>
          {label[m]}
        </button>
      ))}
    </div>
  );
}

/** Overflow menu for the occasional conversation actions. */
function MoreMenu({ items }: { items: Array<{ label: string; icon: React.ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean }> }) {
  const { t } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="menu-anchor" ref={ref}>
      <IconButton label={t.more} aria-expanded={open} onClick={() => setOpen(!open)}>
        <MoreHorizontal size={16} strokeWidth={1.75} />
      </IconButton>
      {open && (
        <div className="menu" role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={it.danger ? 'is-danger' : ''} disabled={it.disabled} onClick={() => { setOpen(false); it.onClick(); }}>
              {it.icon}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ModeSwitch({ conv }: { conv: Conversation }) {
  const { t, actions } = useStore();
  const label = { directed: t.modeDirected, coordinator: t.modeCoordinator, handoff: t.modeHandoff };
  const hint = { directed: t.modeDirectedHint, coordinator: t.modeCoordinatorHint, handoff: t.modeHandoffHint };
  const idx = MODES.indexOf(conv.mode);
  return (
    <div className="segmented" role="radiogroup" style={{ '--idx': idx } as React.CSSProperties}>
      <span className="segmented-thumb" aria-hidden />
      {MODES.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={conv.mode === m} title={hint[m]} onClick={() => conv.mode !== m && actions.setMode(conv.id, m)}>
          {label[m]}
        </button>
      ))}
    </div>
  );
}

function StatusTag({ msg }: { msg: ChatMessage }) {
  const { t } = useStore();
  const map: Partial<Record<ChatMessage['status'], [string, string]>> = {
    awaiting_approval: [t.awaiting, 'tag-redline'],
    blocked: [t.blocked, 'tag-redline'],
    stopped: [t.stopped, 'tag-muted'],
    error: [t.error, 'tag-redline'],
  };
  const hit = map[msg.status];
  return hit ? <span className={`tag ${hit[1]}`}>{hit[0]}</span> : null;
}

const Message = React.memo(function Message({ msg, member }: { msg: ChatMessage; member?: ConversationMember }) {
  const { t } = useStore();
  if (msg.senderType === 'system') return <div className="msg msg-system">{msg.content}</div>;
  if (msg.senderType === 'human') {
    return (
      <div className="msg msg-human">
        <div className="bubble">{msg.content}</div>
      </div>
    );
  }
  const streaming = msg.status === 'streaming';
  return (
    <div className={`msg msg-agent status-${msg.status}`}>
      <AgentMark agent={member || { provider: 'simulator', name: msg.senderName, origin: 'local' }} size={28} />
      <div className="msg-body">
        <div className="msg-meta">
          <span className="msg-name">{member?.name || msg.senderName}</span>
          {member?.origin === 'remote' && <span className="msg-host">{member.hostName}</span>}
          {msg.hopCount > 0 && <span className="tag tag-muted">{format(t.hop, { n: msg.hopCount })}</span>}
          <StatusTag msg={msg} />
        </div>
        {msg.meta?.tools?.length ? <ToolTimeline tools={msg.meta.tools} /> : null}
        {msg.content ? (
          <div className={`msg-text ${streaming ? 'is-streaming' : ''}`}>
            {msg.status === 'awaiting_approval' || msg.status === 'blocked' ? <p>{msg.content}</p> : <Markdown text={msg.content} />}
          </div>
        ) : streaming ? (
          <div className="thinking" aria-label={t.working}>
            <span />
            <span />
            <span />
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function ConversationView({ conv }: { conv: Conversation }) {
  const { state, t, actions, pins } = useStore();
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
  const term = query.trim().toLocaleLowerCase();
  const visible = (messages || []).filter((m) => !term || (m.senderName + ' ' + m.content).toLocaleLowerCase().includes(term));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText((messages || []).map((m) => `${m.senderName}:\n${m.content}`).join('\n\n'));
      actions.toast(t.copied);
    } catch { actions.toast(t.copyFailed, 'error'); }
  };
  const exportMessages = () => {
    const content = [`# ${conv.name}`, ...(messages || []).map((m) => `## ${m.senderName} · ${new Date(m.createdAt).toISOString()} · ${m.status}\n\n${m.content}`)].join('\n\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    const safeId = conv.id.replace(/[^a-zA-Z0-9._-]+/g, '-');
    anchor.download = `NodeWeare-${safeId}.md`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const rename = async () => {
    if (name.trim() && (await actions.renameConversation(conv.id, name.trim()))) setEditing(false);
  };

  useEffect(() => {
    stick.current = true;
  }, [conv.id]);

  // Follow the stream only while the reader is already at the bottom.
  useLayoutEffect(() => {
    const el = feedRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages?.length, last?.content.length, conv.id]);

  const onScroll = () => {
    const el = feedRef.current;
    if (el) { stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; setFollowing(stick.current); }
  };

  const lead = conv.kind === 'dm' || conv.kind === 'task' ? conv.members[0] : null;
  const ws = conv.workspace;
  const [showChanges, setShowChanges] = useState(false);
  const pinned = pins.includes(conv.id);
  const subline = ws
    ? `${ws.isolated ? ws.branch : ws.cwd}${lead ? ` · ${lead.name}` : ''}`
    : lead
      ? `${lead.origin === 'remote' ? `${t.remote} · ${lead.hostName}` : t.local} · ${lead.provider}`
      : conv.members.map((m) => `@${m.handle}`).join('  ');
  const menuItems = [
    { label: pinned ? t.unpin : t.pin, icon: <Pin size={14} />, onClick: () => actions.togglePin(conv.id) },
    { label: t.rename, icon: <Pencil size={14} />, onClick: () => { setName(conv.name); setEditing(true); } },
    ...(ws ? [{ label: t.newSession, icon: <RotateCcw size={14} />, onClick: () => actions.resetSession(conv.id), disabled: Boolean(state.busy[conv.id]) }] : []),
    { label: t.copyConversation, icon: <Copy size={14} />, onClick: copy, disabled: !messages?.length },
    { label: t.exportConversation, icon: <Download size={14} />, onClick: exportMessages, disabled: !messages?.length },
    { label: t.deleteConversation, icon: <Trash2 size={14} />, danger: true, disabled: Boolean(state.busy[conv.id]), onClick: () => window.confirm(t.confirmDelete) && actions.deleteConversation(conv.id) },
  ];

  return (
    <div className="conversation">
      <header className="conv-head">
        <div className="conv-title">
          {lead ? <AgentMark agent={lead} size={28} /> : null}
          <div>
            {editing ? <form className="rename-form" onSubmit={(e) => { e.preventDefault(); rename(); }}><input autoFocus className="input" aria-label={t.rename} maxLength={64} value={name} onChange={(e) => setName(e.target.value)} /><Button size="sm" disabled={!name.trim()} onClick={rename}>{t.save}</Button><IconButton label={t.cancel} onClick={() => setEditing(false)}><X size={15}/></IconButton></form> : <h1>{conv.name}</h1>}
            <p className="conv-sub" title={ws?.cwd}>
              {ws && <FolderGit2 size={12} strokeWidth={1.75} className="sub-icon" />}
              {subline}
            </p>
          </div>
        </div>
        <div className="conv-tools">
          {conv.kind === 'group' && <ModeSwitch conv={conv} />}
          {ws && <PermissionSwitch conv={conv} />}
          {ws && (
            <Button size="sm" variant={showChanges ? 'primary' : 'ghost'} onClick={() => setShowChanges(!showChanges)}>
              <FileDiff size={14} strokeWidth={1.75} />
              {t.changes}
            </Button>
          )}
          <IconButton label={t.searchMessages} aria-pressed={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setQuery(''); }}>
            <Search size={16} strokeWidth={1.75} />
          </IconButton>
          <MoreMenu items={menuItems} />
        </div>
      </header>
      {searchOpen && <div className="conv-search"><input className="input" type="search" autoFocus value={query} aria-label={t.searchMessages} placeholder={t.searchMessages} onChange={(e) => setQuery(e.target.value)} /><span>{visible.length} / {messages?.length || 0}</span><IconButton label={t.cancel} onClick={() => { setSearchOpen(false); setQuery(''); }}><X size={16} /></IconButton></div>}

      <RedlineTray />

      <div className="conv-body">
        <div className="conv-main">
          <div className="feed" ref={feedRef} onScroll={onScroll}>
            <div className="feed-inner">
              {messages?.length === 0 && <p className="feed-empty">{ws ? t.taskEmptyFeed : t.emptyFeed}</p>}
              {term && visible.length === 0 && <p className="feed-empty">{t.noMatches}</p>}
              {visible.map((m) => <Message key={m.id} msg={m} member={members.get(m.senderRef)} />)}
            </div>
          </div>
          {!following && <div className="jump-latest"><Button size="sm" onClick={() => { const el = feedRef.current; if (el) el.scrollTop = el.scrollHeight; stick.current = true; setFollowing(true); }}><ArrowDown size={14} />{t.latestMessage}</Button></div>}
          <Composer conv={conv} />
        </div>
        {ws && showChanges && <ChangesPanel conv={conv} onClose={() => setShowChanges(false)} />}
      </div>
    </div>
  );
}
