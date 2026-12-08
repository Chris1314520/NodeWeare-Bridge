/**
 * Sidebar in the Claude Code / Codex layout: the main entries on top (new chat, search, agents,
 * more), then pinned chats, the project tree (each folder with its coding chats), groups and plain
 * chats, and the account / device menu at the bottom.
 */
import React, { useMemo, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  ChevronRight,
  CircleUser,
  Folder,
  FolderOpen,
  Hourglass,
  MessageSquarePlus,
  Monitor,
  MoreHorizontal,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  ShieldHalf,
  UserRound,
  Users,
} from 'lucide-react';
import { format } from '../lib/i18n';
import { groupProjects, projectPathOf, type Project } from '../lib/projects';
import { useStore } from '../state/store';
import type { Conversation } from '../types';
import { MoreMenu, type MenuItem } from '../components/MoreMenu';
import { AgentMark, IconButton } from '../components/primitives';
import { SpinningLogo } from '../components/Logo';
import { useShell } from './shell-context';

const PREVIEW_LIMIT = 5;

function NavItem({ icon: Icon, label, onClick, active = false, hint, badge }: { icon: LucideIcon; label: string; onClick: () => void; active?: boolean; hint?: string; badge?: number }) {
  return (
    <button type="button" className={`sb-item ${active ? 'is-on' : ''}`} aria-current={active ? 'page' : undefined} title={hint ? `${label}  (${hint})` : label} onClick={onClick}>
      <Icon size={16} strokeWidth={1.8} />
      <span className="sb-item-label">{label}</span>
      {badge ? <span className="sb-badge tone-redline">{badge > 99 ? '99+' : badge}</span> : hint ? <kbd className="sb-kbd">{hint}</kbd> : null}
    </button>
  );
}

function Section({ title, children, action, storageKey }: { title: string; children: React.ReactNode; action?: React.ReactNode; storageKey: string }) {
  const [open, setOpen] = useState(() => localStorage.getItem(`nwb_sb_${storageKey}`) !== '0');
  const toggle = () => {
    localStorage.setItem(`nwb_sb_${storageKey}`, open ? '0' : '1');
    setOpen(!open);
  };
  return (
    <section className={`sb-section ${open ? 'is-open' : ''}`}>
      <div className="sb-section-head">
        <button type="button" className="sb-section-title" aria-expanded={open} onClick={toggle}>
          {title}
          <ChevronRight size={12} strokeWidth={2.2} className="sb-caret" />
        </button>
        {action}
      </div>
      {open && <div className="sb-section-body">{children}</div>}
    </section>
  );
}

/** One conversation row: running / waiting state, title, and (for chats) who it is with. */
function ThreadRow({ conv, indent = false, showAgent = false }: { conv: Conversation; indent?: boolean; showAgent?: boolean }) {
  const { state, actions, nav, t } = useStore();
  const active = nav === 'chat' && state.activeId === conv.id;
  const busy = Boolean(state.busy[conv.id]);
  const waiting = state.turns.waiting.some((w) => w.conversationId === conv.id);
  const agent = conv.kind !== 'group' ? conv.members[0] : null;
  return (
    <button
      type="button"
      className={`sb-thread ${indent ? 'is-indented' : ''} ${active ? 'is-on' : ''} ${conv.unread && !active ? 'is-unread' : ''}`}
      aria-current={active ? 'true' : undefined}
      title={conv.name}
      onClick={() => actions.openConversation(conv.id)}
    >
      {showAgent && agent ? (
        <AgentMark agent={agent} size={18} />
      ) : conv.kind === 'group' ? (
        <Users size={14} strokeWidth={1.8} className="sb-thread-icon" />
      ) : null}
      <span className="sb-thread-title">{conv.name}</span>
      {waiting ? (
        <span className="sb-state" title={t.sbQueued}>
          <Hourglass size={12} strokeWidth={2} />
        </span>
      ) : busy ? (
        <span className="sb-state" title={t.typingReply}>
          <span className="tool-spin" />
        </span>
      ) : conv.unread && !active ? (
        <span className="sb-dot" aria-hidden />
      ) : null}
    </button>
  );
}

/** Shows the first few rows, with "show N more" for the rest. */
function Capped({ items, render, limit = PREVIEW_LIMIT, indent = false }: { items: Conversation[]; render: (c: Conversation) => React.ReactNode; limit?: number; indent?: boolean }) {
  const { t, state } = useStore();
  const [all, setAll] = useState(false);
  // Never hide the open conversation behind "show more".
  const activeIndex = items.findIndex((c) => c.id === state.activeId);
  const cap = Math.max(limit, activeIndex + 1);
  const shown = all ? items : items.slice(0, cap);
  return (
    <>
      {shown.map(render)}
      {items.length > cap && (
        <button type="button" className={`sb-more ${indent ? 'is-indented' : ''}`} onClick={() => setAll(!all)}>
          {all ? t.sbShowLess : format(t.sbShowMore, { n: items.length - cap })}
        </button>
      )}
    </>
  );
}

function ProjectGroup({ project }: { project: Project }) {
  const { t, state } = useStore();
  const { openHome } = useShell();
  const holdsActive = project.conversations.some((c) => c.id === state.activeId);
  const [open, setOpen] = useState(() => localStorage.getItem(`nwb_proj_${project.key}`) !== '0' || holdsActive);
  const toggle = () => {
    localStorage.setItem(`nwb_proj_${project.key}`, open ? '0' : '1');
    setOpen(!open);
  };
  const busy = project.conversations.some((c) => state.busy[c.id]);
  return (
    <div className={`sb-project ${open ? 'is-open' : ''}`}>
      <div className="sb-project-row">
        <button type="button" className="sb-project-name" aria-expanded={open} title={project.path} onClick={toggle}>
          {open ? <FolderOpen size={15} strokeWidth={1.8} /> : <Folder size={15} strokeWidth={1.8} />}
          <span>{project.name}</span>
          {!open && busy && <span className="tool-spin" />}
        </button>
        <IconButton label={t.sbNewInProject} className="sb-project-add" onClick={() => openHome({ folder: project.path })}>
          <Plus size={14} strokeWidth={2} />
        </IconButton>
      </div>
      {open && <Capped items={project.conversations} indent render={(c) => <ThreadRow key={c.id} conv={c} indent />} />}
    </div>
  );
}

function AccountButton() {
  const { state, t, actions } = useStore();
  const name = state.account?.name || state.device?.hostName || t.sbThisPc;
  const initial = (name.trim()[0] || 'N').toUpperCase();
  const items: MenuItem[] = [
    { label: t.sbAccount, icon: <UserRound size={15} />, onClick: () => actions.setNav('me') },
    { label: t.sbDevices, icon: <Monitor size={15} />, onClick: () => actions.setNav('devices') },
    { label: t.sbSettings, icon: <Settings size={15} />, onClick: () => actions.setNav('settings'), divider: true },
  ];
  return (
    <MoreMenu
      label={t.sbAccount}
      placement="above"
      className="sb-account-anchor"
      items={items}
      trigger={({ open, toggle }) => (
        <button type="button" className={`sb-account ${open ? 'is-open' : ''}`} aria-expanded={open} onClick={toggle}>
          {state.account?.avatarUrl ? <img className="sb-avatar" src={state.account.avatarUrl} alt="" /> : <span className="sb-avatar">{initial}</span>}
          <span className="sb-account-text">
            <span className="sb-account-name">{name}</span>
            <span className="sb-account-sub">
              <span className={`sb-conn ${state.online ? '' : 'is-off'}`} />
              {state.online ? `${state.device?.hostName || t.sbThisPc} · ${t.sbConnected}` : t.reconnecting}
            </span>
          </span>
        </button>
      )}
    />
  );
}

export function Sidebar() {
  const { state, t, actions, nav, pins } = useStore();
  const { openHome, openNewGroup, openPalette, toggleSidebar } = useShell();
  const convs = state.conversations;

  const { pinned, projects, groups, chats } = useMemo(() => {
    const byRecent = [...convs].sort((a, b) => b.updatedAt - a.updatedAt);
    const isPinned = (c: Conversation) => pins.includes(c.id);
    return {
      pinned: pins.map((id) => convs.find((c) => c.id === id)).filter((c): c is Conversation => Boolean(c)),
      projects: groupProjects(byRecent.filter((c) => !isPinned(c))),
      groups: byRecent.filter((c) => c.kind === 'group' && !isPinned(c)),
      chats: byRecent.filter((c) => c.kind !== 'group' && !projectPathOf(c) && !isPinned(c)),
    };
  }, [convs, pins]);

  const approvals = state.approvals.length;
  const moreItems: MenuItem[] = [
    { label: t.newGroup, icon: <Users size={15} />, onClick: openNewGroup },
    { label: t.sbSchedule, icon: <Activity size={15} />, onClick: () => actions.setNav('schedule'), badge: state.turns.queued || undefined, divider: true },
    { label: t.sbApprovals, icon: <ShieldHalf size={15} />, onClick: () => actions.setNav('approvals'), badge: approvals || undefined },
    { label: t.sbDevices, icon: <Monitor size={15} />, onClick: () => actions.setNav('devices') },
    { label: t.sbSettings, icon: <Settings size={15} />, onClick: () => actions.setNav('settings'), divider: true },
  ];
  const home = nav === 'chat' && !state.activeId;

  return (
    <nav className="sidebar" aria-label="NodeWeare">
      <div className="sb-head">
        <span className="sb-brand">
          <SpinningLogo size={20} />
          NodeWeare
        </span>
        <IconButton label={`${t.sbCollapse} (Ctrl+B)`} onClick={toggleSidebar}>
          <PanelLeftClose size={16} strokeWidth={1.8} />
        </IconButton>
      </div>

      <div className="sb-nav">
        <NavItem icon={MessageSquarePlus} label={t.sbNewChat} hint="Ctrl+N" active={home} onClick={() => openHome()} />
        <NavItem icon={Search} label={t.sbSearch} hint="Ctrl+K" onClick={openPalette} />
        <NavItem icon={CircleUser} label={t.sbAgents} active={nav === 'agents'} onClick={() => actions.setNav('agents')} />
        <MoreMenu
          label={t.sbMore}
          items={moreItems}
          trigger={({ open, toggle }) => (
            <button type="button" className={`sb-item ${open || ['schedule', 'approvals', 'devices'].includes(nav) ? 'is-on' : ''}`} aria-expanded={open} onClick={toggle}>
              <MoreHorizontal size={16} strokeWidth={1.8} />
              <span className="sb-item-label">{t.sbMore}</span>
              {approvals ? <span className="sb-badge tone-redline">{approvals}</span> : null}
            </button>
          )}
        />
        {approvals > 0 && (
          <button type="button" className="sb-pending" onClick={() => actions.setNav('approvals')}>
            <ShieldHalf size={14} strokeWidth={2} />
            {format(t.sbPending, { n: approvals })}
          </button>
        )}
      </div>

      <div className="sb-scroll">
        {pinned.length > 0 && (
          <Section title={t.sbPinned} storageKey="pinned">
            {pinned.map((c) => (
              <ThreadRow key={c.id} conv={c} showAgent={c.kind === 'dm'} />
            ))}
          </Section>
        )}
        {projects.length > 0 && (
          <Section title={t.sbProjects} storageKey="projects">
            {projects.map((p) => (
              <ProjectGroup key={p.key} project={p} />
            ))}
          </Section>
        )}
        {groups.length > 0 && (
          <Section
            title={t.sbGroups}
            storageKey="groups"
            action={
              <IconButton label={t.newGroup} className="sb-section-add" onClick={openNewGroup}>
                <Plus size={13} strokeWidth={2} />
              </IconButton>
            }
          >
            <Capped items={groups} render={(c) => <ThreadRow key={c.id} conv={c} />} />
          </Section>
        )}
        {chats.length > 0 && (
          <Section title={t.sbChats} storageKey="chats">
            <Capped items={chats} limit={8} render={(c) => <ThreadRow key={c.id} conv={c} showAgent />} />
          </Section>
        )}
        {convs.length === 0 && <p className="sb-empty">{t.sbEmpty}</p>}
      </div>

      <div className="sb-foot">
        <AccountButton />
      </div>
    </nav>
  );
}
