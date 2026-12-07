/** Shell-level actions any page may trigger: the new-task and new-group dialogs. */
import { createContext, useContext } from 'react';

export interface ShellActions {
  openNewTask: (agentRef?: string | null) => void;
  openNewGroup: () => void;
}

export const ShellContext = createContext<ShellActions>({ openNewTask: () => {}, openNewGroup: () => {} });

export const useShell = () => useContext(ShellContext);
