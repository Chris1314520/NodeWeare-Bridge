/**
 * Agents & roles (from the sidebar): the directory of everyone you can talk to — your roles first,
 * then the installed / shared agents — with a profile card or the role editor on the right.
 * Chats themselves live in the sidebar.
 */
import React, { useEffect, useState } from 'react';
import { CircleUser, UserPlus } from 'lucide-react';
import { format } from '../lib/i18n';
import { providerLabel } from '../lib/agents';
import { selectAgents, useStore } from '../state/store';
import type { AgentInfo } from '../types';
import { useShell } from '../shell/shell-context';
import { AgentProfile } from '../components/agent/AgentProfile';
import { PersonaEditor } from '../components/agent/PersonaEditor';
import { EmptyState, LargeTitle, PageScroll, SearchField } from '../components/ios';
import { AgentMark, IconButton } from '../components/primitives';

/** What the right side shows: a profile card or the role editor. */
type View = { kind: 'profile'; ref: string } | { kind: 'editor'; personaId: string | null; baseRef: string | null } | { kind: 'none' };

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
  const { state, t } = useStore();
  const { agentFocus } = useShell();
  const [query, setQuery] = useState('');
  const agents = selectAgents(state).filter((a) => a.authStatus !== 'not_installed' || a.persona);
  const [view, setView] = useState<View>(() => (agentFocus ? { kind: 'profile', ref: agentFocus.ref } : agents[0] ? { kind: 'profile', ref: agents[0].ref } : { kind: 'none' }));

  // The search palette (or another page) asked for a specific agent.
  useEffect(() => {
    if (agentFocus) setView({ kind: 'profile', ref: agentFocus.ref });
  }, [agentFocus]);
  // Opened before the agent list arrived: show the first one as soon as it does.
  const firstRef = agents[0]?.ref;
  useEffect(() => {
    if (view.kind === 'none' && firstRef) setView({ kind: 'profile', ref: firstRef });
  }, [view.kind, firstRef]);

  const q = query.trim().toLocaleLowerCase();
  const matches = (a: AgentInfo) => !q || `${a.name} ${a.handle} ${a.provider} ${a.persona?.instructions || ''}`.toLocaleLowerCase().includes(q);
  const roles = agents.filter((a) => a.persona && matches(a));
  const engines = agents.filter((a) => !a.persona && matches(a));
  const readyCount = agents.filter((a) => a.authStatus === 'ready').length;

  const profiled = view.kind === 'profile' ? agents.find((a) => a.ref === view.ref) || null : null;
  const editing = view.kind === 'editor' && view.personaId ? agents.find((a) => a.persona?.id === view.personaId)?.persona || null : null;

  let main: React.ReactNode;
  if (view.kind === 'editor') {
    main = (
      <div className="focus-swap" key={`editor-${view.personaId || view.baseRef || 'new'}`}>
        <PersonaEditor
          persona={editing}
          baseRef={view.baseRef}
          onDone={(saved) => setView(saved ? { kind: 'profile', ref: `local:persona:${saved.id}` } : view.personaId ? { kind: 'profile', ref: `local:persona:${view.personaId}` } : { kind: 'none' })}
        />
      </div>
    );
  } else if (profiled) {
    main = (
      <div className="focus-swap" key={`profile-${profiled.ref}`}>
        <PageScroll>
          <AgentProfile
            agent={profiled}
            onEdit={profiled.persona ? () => setView({ kind: 'editor', personaId: profiled.persona!.id, baseRef: null }) : undefined}
            onMakeRole={() => setView({ kind: 'editor', personaId: null, baseRef: profiled.ref })}
          />
        </PageScroll>
      </div>
    );
  } else {
    main = <EmptyState icon={CircleUser} title={t.sbAgents} hint={t.rolesEmpty} />;
  }

  return (
    <div className="split">
      <aside className="list-pane">
        <div className="list-pane-head">
          <LargeTitle
            title={t.sbAgents}
            count={readyCount}
            sub={state.device?.hostName || t.agentsSub}
            trailing={
              <IconButton label={t.newRole} onClick={() => setView({ kind: 'editor', personaId: null, baseRef: null })}>
                <UserPlus size={17} strokeWidth={1.9} />
              </IconButton>
            }
          />
          <SearchField value={query} onChange={setQuery} placeholder={t.searchRolesPh} />
        </div>
        <div className="list-pane-body">
          <ContactSection title={t.sectionRoles} agents={roles} view={view} onOpen={(a) => setView({ kind: 'profile', ref: a.ref })} />
          {roles.length === 0 && !q && <p className="list-empty">{t.rolesEmpty}</p>}
          <ContactSection title={t.sectionEngines} agents={engines} view={view} onOpen={(a) => setView({ kind: 'profile', ref: a.ref })} />
          {q && roles.length === 0 && engines.length === 0 && <p className="list-empty">{t.noMatches}</p>}
        </div>
      </aside>
      <main className="main-pane">{main}</main>
    </div>
  );
}
