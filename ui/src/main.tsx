import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { WorkspaceProvider } from './state/store';
import { installWindowChrome } from './lib/window-chrome';
import { installScrollActivity } from './lib/scroll-activity';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/tasks.css';
import './styles/shell.css';
import './styles/ios.css';
import './styles/chat.css';
import './styles/agent.css';
import './styles/sidebar.css';
import './styles/process.css';
import './styles/workbench.css';
import './styles/motion.css';

installWindowChrome();
installScrollActivity();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkspaceProvider>
      <App />
    </WorkspaceProvider>
  </React.StrictMode>,
);
