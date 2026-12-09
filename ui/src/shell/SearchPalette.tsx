/**
 * Command palette (Ctrl+K): one box to find a chat or an agent and to do things.
 * - Empty: what you can do to the open conversation, then recent chats and agents.
 * - Typing: matching actions, chats (by name, agent, project or latest message) and agents.
 * - Starting with ">": actions only.
 * Arrow keys move, Enter runs, Esc closes.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CircleUser, Folder, MessageSquare, MessageSquarePlus, Monitor, PanelLeft, Search, Settings, ShieldHalf, Activity, Users } from 'lucide-react';
import { projectPathOf, folderName } from '../lib/projects';
import { providerLabel } from '../lib/agents';
import { selectAgents, useStore } from '../state/store';
import type { AgentInfo, Conversation } from '../types';
import { AgentMark } from '../components/primitives';
import { useShell } from './shell-context';
import { useConversationActions, type CommandItem } from './conversation-actions';

type Hit =
  | { kind: 'cmd'; cmd: CommandItem; group: 'here' | 'app' }
  | { kind: 'chat'; conv: Conversation }
  | { kind: 'agent'; agent: AgentInfo };

/** App-wide commands; the same keys as the shortcuts, so the palette also teaches them. */
function useAppCommands(): CommandItem[] {
  const { state, t, actions } = useStore();
  const shell = useShell();
  const icon = (I: typeof Search) => <I size={14} strokeWidth={1.9} />;
  return [
    { id: 'new-chat', label: t.cmdNewChat, icon: icon(MessageSquarePlus), keys: 'Ctrl+N', onClick: () => shell.openHome() },
    { id: 'new-group', label: t.cmdNewGroup, icon: icon(Users), onClick: shell.openNewGroup },
    { id: 'agents', label: t.sbAgents, icon: icon(CircleUser), onClick: () => actions.setNav('agents') },
    { id: 'approvals', label: t.sbApprovals, icon: icon(ShieldHalf), badge: state.approvals.length || undefined, onClick: () => actions.setNav('approvals') },
    { id: 'schedule', label: t.sbSchedule, icon: icon(Activity), onClick: () => actions.setNav('schedule') },
    { id: 'devices', label: t.sbDevices, icon: icon(Monitor), onClick: () => actions.setNav('devices') },
    { id: 'sidebar', label: t.cmdSidebar, icon: icon(PanelLeft), keys: 'Ctrl+B', onClick: shell.toggleSidebar },
    { id: 'settings', label: t.cmdSettings, icon: icon(Settings), keys: 'Ctrl+,', onClick: () => actions.setNav('settings') },
  ];
}

export function SearchPalette({ open, onClose, onAgent }: { open: boolean; onClose: () => void; onAgent: (a: AgentInfo) => void }) {
  const { state, t, actions, nav } = useStore();
  const conversationActions = useConversationActions();
  const appCommands = useAppCommands();
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setPick(0);
    }
  }, [open]);

  const active = nav === 'chat' ? state.conversations.find((c) => c.id === state.activeId) || null : null;
  const hits = useMemo<Hit[]>(() => {
    const onlyCommands = query.trimStart().startsWith('>');
    const q = query.trim().replace(/^>\s*/, '').toLocaleLowerCase();
    const here = active ? conversationActions(active, 'palette').filter((c) => !c.disabled) : [];
    const matches = (c: CommandItem) => !q || c.label.toLocaleLowerCase().includes(q);
    const commands: Hit[] = [
      ...here.filter(matches).slice(0, q || onlyCommands ? undefined : 4).map((cmd) => ({ kind: 'cmd', cmd, group: 'here' }) as Hit),
      ...(q || onlyCommands ? appCommands.filter(matches).map((cmd) => ({ kind: 'cmd', cmd, group: 'app' }) as Hit) : []),
    ];
    if (onlyCommands) return commands;

    const textOf = (c: Conversation) => {
      const path = projectPathOf(c);
      const last = state.messages[c.id]?.at(-1)?.content || c.preview?.content || '';
      return `${c.name} ${c.members.map((m) => m.name).join(' ')} ${path ? folderName(path) : ''} ${last}`.toLocaleLowerCase();
    };
    const chats = [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt).filter((c) => c.id !== active?.id && (!q || textOf(c).includes(q)));
    const agents = selectAgents(state)
      .filter((a) => a.authStatus !== 'not_installed' || a.persona)
      .filter((a) => !q || `${a.name} ${a.handle} ${providerLabel(a.provider)} ${a.persona?.instructions || ''}`.toLocaleLowerCase().includes(q));
    return [
      ...commands,
      ...chats.slice(0, q ? 30 : 8).map((conv) => ({ kind: 'chat', conv }) as Hit),
      ...agents.slice(0, q ? 12 : 6).map((agent) => ({ kind: 'agent', agent }) as Hit),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, state, active, nav]);

  useEffect(() => setPick(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [pick]);

  if (!open) return null;

  const choose = (hit: Hit | undefined) => {
    if (!hit) return;
    onClose();
    if (hit.kind === 'cmd') hit.cmd.onClick();
    else if (hit.kind === 'chat') actions.openConversation(hit.conv.id);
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

  const groupOf = (h: Hit) => (h.kind === 'cmd' ? h.group : h.kind);
  const captions: Record<string, string> = {
    here: active ? `${t.paletteHere} · ${active.name}` : t.paletteHere,
    app: t.paletteActions,
    chat: t.paletteChats,
    agent: t.paletteAgents,
  };
  return (
    <div className="palette-scrim" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t.sbSearch} onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={17} strokeWidth={1.8} />
          <input autoFocus value={query} placeholder={t.paletteCmdPh} aria-label={t.paletteCmdPh} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} />
          <kbd className="sb-kbd">Esc</kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {hits.length === 0 && <p className="palette-empty">{t.noMatches}</p>}
          {hits.map((hit, i) => {
            const caption = i === 0 || groupOf(hits[i - 1]) !== groupOf(hit) ? captions[groupOf(hit)] : null;
            const selected = i === pick;
            const key = hit.kind === 'cmd' ? `cmd:${hit.group}:${hit.cmd.id}` : hit.kind === 'chat' ? hit.conv.id : hit.agent.ref;
            return (
              <React.Fragment key={key}>
                {caption && <div className="palette-caption">{caption}</div>}
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`palette-row ${selected ? 'is-on' : ''} ${hit.kind === 'cmd' && hit.cmd.danger ? 'is-danger' : ''}`}
                  onMouseMove={() => setPick(i)}
                  onClick={() => choose(hit)}
                >
                  {hit.kind === 'cmd' ? <CommandHit cmd={hit.cmd} /> : hit.kind === 'chat' ? <ChatHit conv={hit.conv} /> : <AgentHit agent={hit.agent} />}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <div className="palette-foot">{t.paletteCmdHint}</div>
      </div>
    </div>
  );
}

function CommandHit({ cmd }: { cmd: CommandItem }) {
  return (
    <>
      <span className="palette-icon">{cmd.icon}</span>
      <span className="palette-title">{cmd.label}</span>
      {cmd.badge ? <span className="menu-badge">{cmd.badge}</span> : null}
      {cmd.keys && <kbd className="sb-kbd palette-keys">{cmd.keys}</kbd>}
    </>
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
