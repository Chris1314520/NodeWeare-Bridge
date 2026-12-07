import React, { useCallback, useEffect, useState } from 'react';
import { Menu, WifiOff, X } from 'lucide-react';
import { useStore } from './state/store';
import { Sidebar } from './components/Sidebar';
import { ConversationView } from './components/ConversationView';
import { Home } from './components/Home';
import { RedlineTray } from './components/RedlineTray';
import { NewGroupDialog } from './components/NewGroupDialog';
import { NewTaskDialog } from './components/NewTaskDialog';
import { SettingsSheet, type SettingsTab } from './components/SettingsSheet';
import { Toasts } from './components/Toasts';

export function App() {
  const { state, t } = useStore();
  const [groupOpen, setGroupOpen] = useState(false);
  const [task, setTask] = useState<{ open: boolean; agentRef: string | null }>({ open: false, agentRef: null });
  const openTask = useCallback((agentRef: string | null = null) => setTask({ open: true, agentRef }), []);
  const closeTask = useCallback(() => setTask((s) => ({ ...s, open: false })), []);
  const [navOpen, setNavOpen] = useState(false);
  const [sheet, setSheet] = useState<{ open: boolean; tab: SettingsTab }>({ open: false, tab: 'pairing' });
  const active = state.conversations.find((c) => c.id === state.activeId) || null;

  const openSheet = useCallback((tab: SettingsTab) => setSheet({ open: true, tab }), []);
  const closeSheet = useCallback(() => setSheet((s) => ({ ...s, open: false })), []);
  const closeGroup = useCallback(() => setGroupOpen(false), []);
  const closeNav = useCallback(() => setNavOpen(false), []);
  useEffect(() => { closeNav(); }, [state.activeId, closeNav]);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setNavOpen(true);
        requestAnimationFrame(() => document.getElementById('workspace-search')?.focus());
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);

  return (
    <div className={`app ${navOpen ? 'nav-open' : ''}`}>
      <Sidebar onNavigate={closeNav} onNewTask={() => { closeNav(); openTask(); }} onNewGroup={() => { closeNav(); setGroupOpen(true); }} onSettings={() => { closeNav(); openSheet('agents'); }} onPair={() => { closeNav(); openSheet('pairing'); }} />
      {navOpen && <button className="nav-scrim" type="button" onClick={closeNav} aria-label={t.cancel} />}
      <main className="main">
        <div className="small-nav">
          <button type="button" onClick={() => setNavOpen(!navOpen)} aria-expanded={navOpen} aria-label={t.conversations}>{navOpen ? <X size={20} /> : <Menu size={20} />}</button>
          <span>NodeWeare</span>
        </div>
        {!state.online && (
          <div className="offline-bar" role="status">
            <WifiOff size={14} strokeWidth={1.75} />
            {t.reconnecting}
          </div>
        )}
        {active ? (
          <ConversationView key={active.id} conv={active} />
        ) : (
          <>
            <RedlineTray />
            <Home onManage={() => openSheet('remote')} onNewTask={openTask} />
          </>
        )}
      </main>
      <NewGroupDialog open={groupOpen} onClose={closeGroup} />
      <NewTaskDialog open={task.open} initialAgentRef={task.agentRef} onClose={closeTask} />
      <SettingsSheet open={sheet.open} tab={sheet.tab} onTab={(tab) => setSheet({ open: true, tab })} onClose={closeSheet} />
      <Toasts />
    </div>
  );
}
