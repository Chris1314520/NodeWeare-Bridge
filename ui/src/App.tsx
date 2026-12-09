/**
 * App shell in the Claude Code / Codex layout: a sidebar (new chat, search, projects with their chats,
 * groups, chats, account) and one main area — the open chat, the new-chat home, or a page reached from
 * the sidebar. Settings takes over the whole window, as in both apps.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { PanelLeftOpen, WifiOff } from 'lucide-react';
import { useStore } from './state/store';
import { Sidebar } from './shell/Sidebar';
import { SearchPalette } from './shell/SearchPalette';
import { ShellContext, type HomePreset, type ShellActions } from './shell/shell-context';
import { useShortcuts } from './shell/useShortcuts';
import { sendChatCommand } from './shell/chat-commands';
import { ChatView } from './components/chat/ChatView';
import { HomePage } from './pages/HomePage';
import { AgentsPage } from './pages/AgentsPage';
import { SchedulePage } from './pages/SchedulePage';
import { DevicesPage } from './pages/DevicesPage';
import { ActivityPage } from './pages/ActivityPage';
import { MePage } from './pages/MePage';
import { SettingsPage } from './pages/settings/SettingsPage';
import { NewGroupDialog } from './components/NewGroupDialog';
import { IconButton } from './components/primitives';
import { Toasts } from './components/Toasts';
import { Splash } from './components/Splash';

function useSidebarOpen() {
  const [open, setOpen] = useState(() => localStorage.getItem('nwb_sidebar') !== '0');
  const toggle = useCallback(() => {
    setOpen((o) => {
      localStorage.setItem('nwb_sidebar', o ? '0' : '1');
      return !o;
    });
  }, []);
  return [open, toggle] as const;
}

export function App() {
  const { state, t, nav, actions } = useStore();
  const [sidebarOpen, toggleSidebar] = useSidebarOpen();
  const [groupOpen, setGroupOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [homePreset, setHomePreset] = useState<HomePreset>({});
  const [agentFocus, setAgentFocus] = useState<{ ref: string; seq: number } | null>(null);

  const openHome = useCallback(
    (preset: HomePreset = {}) => {
      setHomePreset({ ...preset });
      actions.newChat();
    },
    [actions],
  );
  const showAgent = useCallback(
    (ref: string) => {
      setAgentFocus((f) => ({ ref, seq: (f?.seq || 0) + 1 }));
      actions.setNav('agents');
    },
    [actions],
  );
  const shell = useMemo<ShellActions>(
    () => ({
      openHome,
      openNewTask: (agentRef = null) => openHome({ agentRef }),
      openNewGroup: () => setGroupOpen(true),
      openPalette: () => setPaletteOpen(true),
      showAgent,
      agentFocus,
      toggleSidebar,
      sidebarOpen,
      homePreset,
    }),
    [openHome, showAgent, agentFocus, toggleSidebar, sidebarOpen, homePreset],
  );
  useShortcuts({
    newChat: () => openHome(),
    palette: () => setPaletteOpen(true),
    // Search inside the open conversation; with none open, the palette searches everything.
    find: () => (nav === 'chat' && state.activeId ? sendChatCommand(state.activeId, 'search') : setPaletteOpen(true)),
    settings: () => actions.setNav('settings'),
    sidebar: toggleSidebar,
  });

  const active = nav === 'chat' ? state.conversations.find((c) => c.id === state.activeId) || null : null;
  let main: React.ReactNode;
  if (nav === 'chat') main = active ? <ChatView conv={active} /> : <HomePage />;
  else if (nav === 'agents') main = <AgentsPage />;
  else if (nav === 'schedule') main = <SchedulePage />;
  else if (nav === 'approvals') main = <ActivityPage />;
  else if (nav === 'devices') main = <DevicesPage />;
  else main = <MePage />;

  return (
    <ShellContext.Provider value={shell}>
      <div className="window-drag" aria-hidden />
      {nav === 'settings' ? (
        <div className="app is-settings">
          <div className="page" key="settings">
            <SettingsPage onBack={() => actions.setNav('chat')} />
          </div>
        </div>
      ) : (
        <div className={`app ${sidebarOpen ? '' : 'is-collapsed'}`}>
          {sidebarOpen && <Sidebar />}
          <div className="page" key={nav === 'chat' ? `chat-${active?.id || 'home'}` : nav}>
            {!sidebarOpen && !active && (
              <IconButton label={`${t.sbExpand} (Ctrl+B)`} className="main-expand" onClick={toggleSidebar}>
                <PanelLeftOpen size={16} strokeWidth={1.8} />
              </IconButton>
            )}
            {main}
          </div>
        </div>
      )}
      {!state.online && (
        <div className="offline-bar" role="status">
          <WifiOff size={14} strokeWidth={1.75} />
          {t.reconnecting}
        </div>
      )}
      <SearchPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onAgent={(a) => showAgent(a.ref)} />
      <NewGroupDialog open={groupOpen} onClose={() => setGroupOpen(false)} />
      <Toasts />
      <Splash />
    </ShellContext.Provider>
  );
}
