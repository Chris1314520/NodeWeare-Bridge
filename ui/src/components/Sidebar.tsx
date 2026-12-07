import React, { useLayoutEffect, useRef, useState } from 'react';
import { FolderGit2, Hash, Pin, Plus, Search, Settings2, ShieldAlert, Smartphone, SquarePen, Users } from 'lucide-react';
import { selectAgents, useStore } from '../state/store';
import type { AgentInfo, Conversation } from '../types';
import { AgentMark, IconButton } from './primitives';
import { format } from '../lib/i18n';

function ConversationRow({ conv, active, busy, pinned, onSelect, rowRef }: {
  conv: Conversation;
  active: boolean;
  busy: boolean;
  pinned: boolean;
  onSelect: () => void;
  rowRef: (el: HTMLButtonElement | null) => void;
}) {
  const { t } = useStore();
  const first = conv.members[0];
  return (
    <button ref={rowRef} type="button" className={`row ${active ? 'is-active' : ''}`} onClick={onSelect} aria-current={active || undefined}>
      {conv.kind === 'group' ? (
        <span className="group-mark" aria-hidden>
          <Hash size={14} strokeWidth={2} />
        </span>
      ) : conv.kind === 'task' ? (
        <span className="group-mark task-mark" aria-hidden>
          <FolderGit2 size={14} strokeWidth={1.75} />
        </span>
      ) : (
        first && <AgentMark agent={first} size={24} />
      )}
      <span className="row-main">
        <span className="row-title">{conv.name}</span>
        {conv.kind === 'group' && <span className="row-sub">{format(t.members, { n: conv.members.length })}</span>}
        {conv.kind === 'task' && conv.workspace && (
          <span className="row-sub">
            {first?.name} · {conv.workspace.isolated ? conv.workspace.branch?.replace(/^nodeweare\//, '') : conv.workspace.cwd.split(/[\/]/).filter(Boolean).pop()}
          </span>
        )}
      </span>
      {busy && <span className="busy-dot" aria-label={t.working} />}
      {pinned && <Pin size={12} className="pin-mark" aria-label={t.pinned} />}
    </button>
  );
}

function AgentRow({ agent }: { agent: AgentInfo }) {
  const { t, actions } = useStore();
  const status = agent.authStatus === 'ready' ? (agent.origin === 'remote' ? agent.hostName : agent.sharedToRemote ? t.shared : t.ready) : agent.authStatus === 'unsupported' ? t.unsupported : t.needsLogin;
  return (
    <button type="button" className={`row row-agent ${agent.authStatus !== 'ready' ? 'is-muted' : ''}`} disabled={agent.authStatus === 'unsupported'} onClick={() => actions.openAgent(agent)}>
      <AgentMark agent={agent} size={24} />
      <span className="row-main">
        <span className="row-title">{agent.shortName || agent.name}</span>
        <span className={`row-sub ${agent.authStatus !== 'ready' ? 'tone-warn' : ''}`}>{status}</span>
      </span>
      {agent.origin === 'remote' && <span className="chip">{t.remote}</span>}
    </button>
  );
}

export function Sidebar({ onNewTask, onNewGroup, onSettings, onPair, onNavigate }: { onNewTask: () => void; onNewGroup: () => void; onSettings: () => void; onPair: () => void; onNavigate: () => void }) {
  const { state, t, actions, pins } = useStore();
  const agents = selectAgents(state);
  const listRef = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const [indicator, setIndicator] = useState<{ y: number; h: number } | null>(null);
  const [query, setQuery] = useState('');
  const [busyOnly, setBusyOnly] = useState(false);
  const term = query.trim().toLocaleLowerCase();
  const matches = (value: string) => value.toLocaleLowerCase().includes(term);
  const conversations = state.conversations.filter((c) =>
    (!busyOnly || state.busy[c.id]) && matches([c.name, ...c.members.map((m) => m.name + ' ' + m.handle)].join(' ')))
    .sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)) || b.updatedAt - a.updatedAt);
  const visibleAgents = agents.filter((a) => matches([a.name, a.shortName, a.hostName, a.provider].filter(Boolean).join(' ')));

  // The selection plate slides between rows instead of blinking.
  useLayoutEffect(() => {
    const el = state.activeId ? rows.current.get(state.activeId) : null;
    setIndicator(el ? { y: el.offsetTop, h: el.offsetHeight } : null);
  }, [state.activeId, state.conversations, query, busyOnly, state.busy, pins]);

  const pending = state.approvals.length;

  return (
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => { actions.select(null); onNavigate(); }} aria-label={t.taskOverview}>
        <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden>
          <circle cx="6" cy="7" r="2.4" />
          <circle cx="18" cy="7" r="2.4" />
          <circle cx="12" cy="17.5" r="2.4" />
          <path d="M7.8 8.6l3 6.6M16.2 8.6l-3 6.6M8.4 7h7.2" />
        </svg>
        <span className="brand-name">NodeWeare</span>
        <span className={`conn ${state.online ? '' : 'is-off'}`} title={state.online ? state.device?.hostName : t.reconnecting} />
      </button>

      <button type="button" className="new-task-btn" onClick={onNewTask}>
        <SquarePen size={15} strokeWidth={1.75} />
        {t.newTask}
      </button>

      <div className="workspace-filter">
        <label className="workspace-search">
          <Search size={16} strokeWidth={1.75} aria-hidden />
          <input id="workspace-search" type="search" placeholder={t.searchWorkspace} aria-label={t.searchWorkspace} value={query} onChange={(e) => setQuery(e.target.value)} />
          <kbd>Ctrl K</kbd>
        </label>
        <div className="workspace-tabs">
          <button type="button" aria-pressed={!busyOnly} onClick={() => setBusyOnly(false)}>{t.all}</button>
          <button type="button" aria-pressed={busyOnly} onClick={() => setBusyOnly(true)}>{t.activeTasks} · {Object.keys(state.busy).length}</button>
        </div>
      </div>

      {pending > 0 && (
        <div className="redline-pill" role="status">
          <ShieldAlert size={14} strokeWidth={2} />
          {format(t.pendingApprovals, { n: pending })}
        </div>
      )}

      <div className="sidebar-scroll">
        <section className="nav-section">
          <header className="nav-head">
            <span>{t.conversations}</span>
            <IconButton label={t.newGroup} onClick={onNewGroup}>
              <Plus size={15} strokeWidth={1.75} />
            </IconButton>
          </header>
          <div className="nav-list" ref={listRef}>
            {indicator && <span className="nav-indicator" style={{ transform: `translateY(${indicator.y}px)`, height: indicator.h }} />}
            {conversations.map((c) => (
              <ConversationRow
                key={c.id}
                conv={c}
                active={c.id === state.activeId}
                busy={Boolean(state.busy[c.id])}
                pinned={pins.includes(c.id)}
                onSelect={() => { actions.select(c.id); onNavigate(); }}
                rowRef={(el) => { if (el) rows.current.set(c.id, el); else rows.current.delete(c.id); }}
              />
            ))}
            {state.ready && conversations.length === 0 && <p className="nav-empty">{term || busyOnly ? t.noMatches : t.noConversations}</p>}
          </div>
        </section>

        <section className="nav-section">
          <header className="nav-head">
            <span>{t.agents}</span>
            <span className="count">{visibleAgents.length}</span>
          </header>
          <div className="nav-list">
            {visibleAgents.map((a) => (
              <AgentRow key={a.ref} agent={a} />
            ))}
            {state.ready && visibleAgents.length === 0 && <p className="nav-empty">{term ? t.noMatches : t.noAgents}</p>}
          </div>
        </section>
      </div>

      <footer className="sidebar-foot">
        <button type="button" className="foot-btn" onClick={onPair}>
          <Smartphone size={16} strokeWidth={1.75} />
          {t.pairPhone}
        </button>
        <IconButton label={t.newGroup} onClick={onNewGroup}>
          <Users size={16} strokeWidth={1.75} />
        </IconButton>
        <IconButton label={t.settings} onClick={onSettings}>
          <Settings2 size={16} strokeWidth={1.75} />
        </IconButton>
      </footer>
    </aside>
  );
}
