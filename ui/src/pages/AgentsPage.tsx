/**
 * Agent page — the iOS "Agent" tab on a desktop: a WeChat-style list on the left (chats, plus a full
 * contacts directory with your roles), and on the right the open chat, a contact's profile card,
 * or the role editor. Coding tasks live on the Tasks page.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessagesSquare, Pin, UserPlus, Users } from 'lucide-react';
import { format } from '../lib/i18n';
import { providerLabel } from '../lib/agents';
import { selectAgents, useStore } from '../state/store';
import { formatTime } from '../state/settings';
import type { AgentInfo, Conversation } from '../types';
import { useShell } from '../shell/shell-context';
import { ChatView } from '../components/chat/ChatView';
import { AgentProfile } from '../components/agent/AgentProfile';
import { PersonaEditor } from '../components/agent/PersonaEditor';
import { EmptyState, LargeTitle, PageScroll, SearchField, Segmented } from '../components/ios';
import { AgentMark, IconButton } from '../components/primitives';

type Filter = 'all' | 'active' | 'groups' | 'contacts';

/** What the main pane shows: the open chat, a contact's profile, or the role editor. */
type View = { kind: 'chat' } | { kind: 'profile'; ref: string } | { kind: 'editor'; personaId: string | null; baseRef: string | null };

function ChatRow({ conv, active, busy, pinned, onOpen }: { conv: Conversation; active: boolean; busy: boolean; pinned: boolean; onOpen: () => void }) {
  const { state, t, lang, settings } = useStore();
  const lead = conv.kind === 'dm' ? conv.members[0] : null;
  // Loaded messages win; before that, the host's preview of the latest one.
  const loaded = state.messages[conv.id]?.filter((m) => m.senderType !== 'system' && m.content).at(-1);
  const last = loaded ? { senderType: loaded.senderType, content: loaded.content } : conv.preview;
  const preview = busy
    ? t.typingReply
    : last?.content
      ? `${last.senderType === 'human' ? t.youPrefix : ''}${last.content.replace(/\s+/g, ' ')}`
      : lead
        ? `${lead.origin === 'remote' ? lead.hostName : t.local} · ${providerLabel(lead.provider)}`
        : conv.members.map((m) => m.name).join('、');
  return (
    <button type="button" className={`list-row ${active ? 'is-active' : ''}`} onClick={onOpen} aria-current={active ? 'true' : undefined}>
      {lead ? (
        <AgentMark agent={lead} size={42} status={busy ? 'busy' : lead.origin === 'local' || state.remotePeers.some((p) => p.connected) ? 'online' : null} optional />
      ) : (
        <span className="group-tile" aria-hidden>
          <Users size={19} strokeWidth={2} />
        </span>
      )}
      <span className="list-row-main">
        <span className="list-row-top">
          <span className="list-row-title">{conv.name}</span>
          {lead ? <span className="provider-pill">{providerLabel(lead.provider)}</span> : <span className="provider-pill">{format(t.agentsOnPc, { n: conv.members.length })}</span>}
          {pinned && <Pin size={11} className="pin-mark" />}
          <span className="list-row-time">{formatTime(conv.updatedAt, settings['chat.timeFormat'], lang)}</span>
        </span>
        <span className={`list-row-sub ${busy ? 'is-live' : ''}`}>{preview}</span>
      </span>
    </button>
  );
}

function ContactRow({ agent, active, onOpen }: { agent: AgentInfo; active: boolean; onOpen: () => void }) {
  const { t } = useStore();
  const ready = agent.authStatus === 'ready';
  const role = agent.persona;
  const sub = !ready
    ? agent.authStatus === 'needs_login'
      ? t.needsLogin
      : role
        ? t.engineMissing
        : t.unsupported
    : role
      ? role.instructions.replace(/\s+/g, ' ') || format(t.runsOn, { name: role.baseName })
      : `${agent.origin === 'remote' ? `${agent.hostName}${agent.access === 'read-only' ? ` · ${t.readOnly}` : ''}` : t.local} · ${t.tapForProfile}`;
  return (
    <button type="button" className={`list-row ${ready ? '' : 'is-muted'} ${active ? 'is-active' : ''}`} onClick={onOpen} aria-current={active ? 'true' : undefined}>
      <AgentMark agent={agent} size={42} status={ready ? 'online' : null} optional />
      <span className="list-row-main">
        <span className="list-row-top">
          <span className="list-row-title">{agent.shortName || agent.name}</span>
          <span className="provider-pill">{role ? t.roleBadge : providerLabel(agent.provider)}</span>
        </span>
        <span className="list-row-sub">{sub}</span>
      </span>
    </button>
  );
}

function ContactSection({ title, agents, view, onOpen }: { title: string; agents: AgentInfo[]; view: View; onOpen: (a: AgentInfo) => void }) {
  if (!agents.length) return null;
  return (
    <>
      <div className="list-caption">{title}</div>
      <div className="list-card">
        {agents.map((a) => (
          <ContactRow key={a.ref} agent={a} active={view.kind === 'profile' && view.ref === a.ref} onOpen={() => onOpen(a)} />
        ))}
      </div>
    </>
  );
}

export function AgentsPage() {
  const { state, t, actions, pins } = useStore();
  const { openNewGroup } = useShell();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<View>({ kind: 'chat' });
  // Any conversation opened from elsewhere (new group, notification, "Message") takes over the main pane.
  const lastActive = useRef(state.activeId);
  useEffect(() => {
    if (state.activeId !== lastActive.current) setView({ kind: 'chat' });
    lastActive.current = state.activeId;
  }, [state.activeId]);
  const agents = selectAgents(state).filter((a) => a.authStatus !== 'not_installed' || a.persona);
  const active = state.conversations.find((c) => c.id === state.activeId && c.kind !== 'task') || null;
  const q = query.trim().toLocaleLowerCase();
  const matches = (a: AgentInfo) => !q || `${a.name} ${a.handle} ${a.provider} ${a.persona?.instructions || ''}`.toLocaleLowerCase().includes(q);

  const chats = useMemo(() => {
    if (filter === 'contacts') return [];
    return state.conversations
      .filter((c) => c.kind !== 'task')
      .filter((c) => filter !== 'groups' || c.kind === 'group')
      .filter((c) => filter !== 'active' || state.busy[c.id])
      .filter((c) => {
        if (!q) return true;
        const last = state.messages[c.id]?.at(-1)?.content || c.preview?.content || '';
        return `${c.name} ${c.members.map((m) => `${m.name} ${m.provider}`).join(' ')} ${last}`.toLocaleLowerCase().includes(q);
      })
      .sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)) || b.updatedAt - a.updatedAt);
  }, [state.conversations, state.busy, state.messages, filter, q, pins]);

  const dmRefs = new Set(state.conversations.filter((c) => c.kind === 'dm').map((c) => c.members[0]?.ref));
  // "All" lists only agents you haven't chatted with yet; "Contacts" is the full directory.
  const contactPool = filter === 'contacts' ? agents : filter === 'all' ? agents.filter((a) => !dmRefs.has(a.ref)) : [];
  const roles = contactPool.filter((a) => a.persona && matches(a));
  const engines = contactPool.filter((a) => !a.persona && matches(a));
  const readyCount = agents.filter((a) => a.authStatus === 'ready').length;

  const openChat = (id: string) => {
    setView({ kind: 'chat' });
    actions.select(id);
  };
  const openProfile = (a: AgentInfo) => setView({ kind: 'profile', ref: a.ref });
  const profiled = view.kind === 'profile' ? agents.find((a) => a.ref === view.ref) || null : null;
  const editing = view.kind === 'editor' ? (view.personaId ? agents.find((a) => a.persona?.id === view.personaId)?.persona || null : null) : null;

  let main: React.ReactNode;
  if (view.kind === 'editor') {
    main = (
      <div className="focus-swap" key={`editor-${view.personaId || view.baseRef || 'new'}`}>
        <PersonaEditor
          persona={editing}
          baseRef={view.baseRef}
          onDone={(saved) => setView(saved ? { kind: 'profile', ref: `local:persona:${saved.id}` } : view.personaId ? { kind: 'profile', ref: `local:persona:${view.personaId}` } : { kind: 'chat' })}
        />
      </div>
    );
  } else if (profiled) {
    main = (
      <div className="focus-swap" key={`profile-${profiled.ref}`}>
        <PageScroll>
          <AgentProfile
            agent={profiled}
            onOpened={() => setView({ kind: 'chat' })}
            onEdit={profiled.persona ? () => setView({ kind: 'editor', personaId: profiled.persona!.id, baseRef: null }) : undefined}
            onMakeRole={() => setView({ kind: 'editor', personaId: null, baseRef: profiled.ref })}
          />
        </PageScroll>
      </div>
    );
  } else if (active) {
    main = (
      <div className="focus-swap" key={active.id}>
        <ChatView conv={active} />
      </div>
    );
  } else {
    main = <EmptyState icon={MessagesSquare} title={t.pickChatTitle} hint={t.pickChatHint} />;
  }

  return (
    <div className="split">
      <aside className="list-pane">
        <div className="list-pane-head">
          <LargeTitle
            title={t.navAgents}
            count={readyCount}
            sub={state.device?.hostName || t.agentsSub}
            trailing={
              <>
                <IconButton label={t.newRole} onClick={() => setView({ kind: 'editor', personaId: null, baseRef: null })}>
                  <UserPlus size={17} strokeWidth={1.9} />
                </IconButton>
                <IconButton label={t.newGroup} onClick={openNewGroup}>
                  <Users size={17} strokeWidth={1.9} />
                </IconButton>
              </>
            }
          />
          <SearchField id="page-search" value={query} onChange={setQuery} placeholder={t.searchAgentsPh} />
          <Segmented<Filter>
            label={t.filterAll}
            value={filter}
            onChange={setFilter}
            options={[
              ['all', t.filterAll],
              ['active', t.filterActive],
              ['groups', t.filterGroups],
              ['contacts', t.filterContacts],
            ]}
          />
        </div>
        <div className="list-pane-body">
          {chats.length > 0 && (
            <>
              <div className="list-caption">{t.sectionChats}</div>
              <div className="list-card">
                {chats.map((c) => (
                  <ChatRow key={c.id} conv={c} active={view.kind === 'chat' && c.id === active?.id} busy={Boolean(state.busy[c.id])} pinned={pins.includes(c.id)} onOpen={() => openChat(c.id)} />
                ))}
              </div>
            </>
          )}
          <ContactSection title={t.sectionRoles} agents={roles} view={view} onOpen={openProfile} />
          <ContactSection title={filter === 'contacts' ? t.sectionEngines : t.sectionContacts} agents={engines} view={view} onOpen={openProfile} />
          {filter === 'contacts' && roles.length === 0 && !q && <p className="list-empty">{t.rolesEmpty}</p>}
          {chats.length === 0 && roles.length === 0 && engines.length === 0 && filter !== 'contacts' && <p className="list-empty">{query ? t.noMatches : t.noChatsHint}</p>}
        </div>
      </aside>
      <main className="main-pane">{main}</main>
    </div>
  );
}
