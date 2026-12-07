/**
 * Navigation rail: the iOS tab bar turned vertical. Devices / Agent / Tasks / Activity / Me, with
 * Settings pinned to the bottom. Badges: red for approvals waiting, blue for agents working.
 */
import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { CircleUser, FolderGit2, MessagesSquare, Monitor, Settings, ShieldHalf } from 'lucide-react';
import { NAV_PAGES, useStore, type NavPage } from '../state/store';
import { SpinningLogo } from '../components/Logo';

const ICONS: Record<NavPage, LucideIcon> = {
  devices: Monitor,
  agents: MessagesSquare,
  tasks: FolderGit2,
  activity: ShieldHalf,
  me: CircleUser,
  settings: Settings,
};

export function NavRail() {
  const { state, t, nav, actions } = useStore();
  const label: Record<NavPage, string> = {
    devices: t.navDevices,
    agents: t.navAgents,
    tasks: t.navTasks,
    activity: t.navActivity,
    me: t.navMe,
    settings: t.navSettings,
  };
  const busyChats = state.conversations.filter((c) => c.kind !== 'task' && state.busy[c.id]).length;
  const badges: Partial<Record<NavPage, { n: number; tone: 'redline' | 'accent' }>> = {
    activity: state.approvals.length ? { n: state.approvals.length, tone: 'redline' } : undefined,
    tasks: state.turns.running + state.turns.queued ? { n: state.turns.running + state.turns.queued, tone: 'accent' } : undefined,
    agents: busyChats ? { n: busyChats, tone: 'accent' } : undefined,
  };

  const item = (page: NavPage, index: number) => {
    const Icon = ICONS[page];
    const badge = badges[page];
    return (
      <button
        key={page}
        type="button"
        className={`rail-item ${nav === page ? 'is-on' : ''}`}
        aria-current={nav === page ? 'page' : undefined}
        title={`${label[page]}  (Ctrl+${index + 1})`}
        onClick={() => actions.setNav(page)}
      >
        <span className="rail-icon">
          <Icon size={20} strokeWidth={nav === page ? 2.2 : 1.8} />
          {badge ? <span className={`rail-badge tone-${badge.tone}`}>{badge.n > 99 ? '99+' : badge.n}</span> : null}
        </span>
        <span className="rail-label">{label[page]}</span>
      </button>
    );
  };

  return (
    <nav className="rail" aria-label="NodeWeare">
      <div className="rail-logo">
        <SpinningLogo size={26} />
      </div>
      <div className="rail-items">{NAV_PAGES.slice(0, 5).map(item)}</div>
      <div className="rail-foot">
        <span className={`rail-conn ${state.online ? '' : 'is-off'}`} title={state.online ? t.online : t.reconnecting} />
        {item('settings', 5)}
      </div>
    </nav>
  );
}
