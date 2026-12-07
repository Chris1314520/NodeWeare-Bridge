/**
 * App shell, laid out like the iOS app on a wide screen: a navigation rail (the iOS tab bar) and the
 * current page. Chat-type pages split into a list and a main pane; the rest are single scrolling columns.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { NAV_PAGES, useStore } from './state/store';
import { NavRail } from './shell/NavRail';
import { ShellContext } from './shell/shell-context';
import { useShortcuts } from './shell/useShortcuts';
import { AgentsPage } from './pages/AgentsPage';
import { TasksPage } from './pages/TasksPage';
import { DevicesPage } from './pages/DevicesPage';
import { ActivityPage } from './pages/ActivityPage';
import { MePage } from './pages/MePage';
import { SettingsPage } from './pages/settings/SettingsPage';
import { NewGroupDialog } from './components/NewGroupDialog';
import { NewTaskDialog } from './components/NewTaskDialog';
import { Toasts } from './components/Toasts';
import { Splash } from './components/Splash';

export function App() {
  const { state, t, nav, actions } = useStore();
  const [groupOpen, setGroupOpen] = useState(false);
  const [task, setTask] = useState<{ open: boolean; agentRef: string | null }>({ open: false, agentRef: null });
  const openNewTask = useCallback((agentRef: string | null = null) => setTask({ open: true, agentRef }), []);
  const closeTask = useCallback(() => setTask((s) => ({ ...s, open: false })), []);
  const closeGroup = useCallback(() => setGroupOpen(false), []);
  const shell = useMemo(() => ({ openNewTask, openNewGroup: () => setGroupOpen(true) }), [openNewTask]);
  useShortcuts({ setNav: actions.setNav, newTask: openNewTask });

  // Cross-blur page switch, sliding toward the side of the rail item you picked (like the iOS pager).
  const index = NAV_PAGES.indexOf(nav);
  const last = useRef({ nav, index, dir: 0 });
  if (last.current.nav !== nav) last.current = { nav, index, dir: Math.sign(index - last.current.index) };

  return (
    <ShellContext.Provider value={shell}>
      <div className="app">
        <NavRail />
        <div className="page" key={nav} style={{ '--page-dir': last.current.dir } as React.CSSProperties}>
          {nav === 'agents' && <AgentsPage />}
          {nav === 'tasks' && <TasksPage />}
          {nav === 'devices' && <DevicesPage />}
          {nav === 'activity' && <ActivityPage />}
          {nav === 'me' && <MePage />}
          {nav === 'settings' && <SettingsPage />}
        </div>
        {!state.online && (
          <div className="offline-bar" role="status">
            <WifiOff size={14} strokeWidth={1.75} />
            {t.reconnecting}
          </div>
        )}
        <NewGroupDialog open={groupOpen} onClose={closeGroup} />
        <NewTaskDialog open={task.open} initialAgentRef={task.agentRef} onClose={closeTask} />
        <Toasts />
        <Splash />
      </div>
    </ShellContext.Provider>
  );
}
