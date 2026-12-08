/**
 * Search palette (Ctrl+K): one box for chats (by name, agent, project or latest message) and for
 * agents / roles. Arrow keys move, Enter opens, Esc closes.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CircleUser, Folder, MessageSquare, Search, Users } from 'lucide-react';
import { projectPathOf, folderName } from '../lib/projects';
import { providerLabel } from '../lib/agents';
import { selectAgents, useStore } from '../state/store';
import type { AgentInfo, Conversation } from '../types';
import { AgentMark } from '../components/primitives';

type Hit = { kind: 'chat'; conv: Conversation } | { kind: 'agent'; agent: AgentInfo };

export function SearchPalette({ open, onClose, onAgent }: { open: boolean; onClose: () => void; onAgent: (a: AgentInfo) => void }) {
  const { state, t, actions } = useStore();
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setPick(0);
    }
  }, [open]);

  const hits = useMemo<Hit[]>(() => {
    const q = query.trim().toLocaleLowerCase();
    const textOf = (c: Conversation) => {
      const path = projectPathOf(c);
      const last = state.messages[c.id]?.at(-1)?.content || c.preview?.content || '';
      return `${c.name} ${c.members.map((m) => m.name).join(' ')} ${path ? folderName(path) : ''} ${last}`.toLocaleLowerCase();
    };
    const chats = [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt).filter((c) => !q || textOf(c).includes(q));
    const agents = selectAgents(state)
      .filter((a) => a.authStatus !== 'not_installed' || a.persona)
      .filter((a) => !q || `${a.name} ${a.handle} ${providerLabel(a.provider)} ${a.persona?.instructions || ''}`.toLocaleLowerCase().includes(q));
    return [...chats.slice(0, q ? 30 : 8).map((conv) => ({ kind: 'chat', conv }) as Hit), ...agents.slice(0, q ? 12 : 6).map((agent) => ({ kind: 'agent', agent }) as Hit)];
  }, [query, state]);

  useEffect(() => setPick(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [pick]);

  if (!open) return null;

  const choose = (hit: Hit | undefined) => {
    if (!hit) return;
    onClose();
    if (hit.kind === 'chat') actions.openConversation(hit.conv.id);
    else onAgent(hit.agent);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (hits.length) setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      choose(hits[pick]);
    }
  };

  const firstAgent = hits.findIndex((h) => h.kind === 'agent');
  return (
    <div className="palette-scrim" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t.sbSearch} onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={17} strokeWidth={1.8} />
          <input autoFocus value={query} placeholder={t.palettePh} aria-label={t.palettePh} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} />
          <kbd className="sb-kbd">Esc</kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {hits.length === 0 && <p className="palette-empty">{t.noMatches}</p>}
          {hits.map((hit, i) => {
            const caption = i === 0 && hit.kind === 'chat' ? t.paletteChats : i === firstAgent ? t.paletteAgents : null;
            const selected = i === pick;
            return (
              <React.Fragment key={hit.kind === 'chat' ? hit.conv.id : hit.agent.ref}>
                {caption && <div className="palette-caption">{caption}</div>}
                <button type="button" role="option" aria-selected={selected} className={`palette-row ${selected ? 'is-on' : ''}`} onMouseMove={() => setPick(i)} onClick={() => choose(hit)}>
                  {hit.kind === 'chat' ? <ChatHit conv={hit.conv} /> : <AgentHit agent={hit.agent} />}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <div className="palette-foot">{t.paletteHint}</div>
      </div>
    </div>
  );
}

function ChatHit({ conv }: { conv: Conversation }) {
  const path = projectPathOf(conv);
  const lead = conv.kind !== 'group' ? conv.members[0] : null;
  return (
    <>
      <span className="palette-icon">{conv.kind === 'group' ? <Users size={15} strokeWidth={1.8} /> : path ? <Folder size={15} strokeWidth={1.8} /> : <MessageSquare size={15} strokeWidth={1.8} />}</span>
      <span className="palette-title">{conv.name}</span>
      <span className="palette-sub">{path ? folderName(path) : lead ? lead.name : conv.members.map((m) => m.name).join('、')}</span>
    </>
  );
}

function AgentHit({ agent }: { agent: AgentInfo }) {
  const { t } = useStore();
  return (
    <>
      <span className="palette-icon">{agent.persona ? <CircleUser size={15} strokeWidth={1.8} /> : <AgentMark agent={agent} size={18} />}</span>
      <span className="palette-title">{agent.shortName || agent.name}</span>
      <span className="palette-sub">{agent.persona ? t.roleBadge : providerLabel(agent.provider)}</span>
    </>
  );
}
