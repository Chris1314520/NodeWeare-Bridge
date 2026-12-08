/** Shell-level actions any page may trigger: the new-chat home, the new-group dialog, search, the sidebar. */
import { createContext, useContext } from 'react';

/** What the new-chat home starts with (an agent from a profile card, a folder from the project tree). */
export interface HomePreset {
  agentRef?: string | null;
  folder?: string | null;
}

export interface ShellActions {
  /** Opens the new-chat home, optionally with an agent and/or a project folder already chosen. */
  openHome: (preset?: HomePreset) => void;
  /** Kept for callers from v3 (profile card "New task"): same as openHome with that agent. */
  openNewTask: (agentRef?: string | null) => void;
  openNewGroup: () => void;
  openPalette: () => void;
  /** Opens an agent's profile card on the Agents & roles page. */
  showAgent: (ref: string) => void;
  /** The agent the Agents & roles page should show (set by showAgent). */
  agentFocus: { ref: string; seq: number } | null;
  toggleSidebar: () => void;
  sidebarOpen: boolean;
  homePreset: HomePreset;
}

export const ShellContext = createContext<ShellActions>({
  openHome: () => {},
  openNewTask: () => {},
  openNewGroup: () => {},
  openPalette: () => {},
  showAgent: () => {},
  agentFocus: null,
  toggleSidebar: () => {},
  sidebarOpen: true,
  homePreset: {},
});

export const useShell = () => useContext(ShellContext);
