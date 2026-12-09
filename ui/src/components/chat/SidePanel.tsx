/**
 * Right-hand panel of a conversation (T3 Code's right panel): the agent's to-do list and sub-agents;
 * the full step-by-step process of every agent turn; for conversations with a folder the changes
 * (diffs, commit, branch, push, PR), a terminal, the files and a browser for local pages; the agent's
 * profile card in one-to-one conversations; the member list in groups.
 */
import React, { useState } from 'react';
import { PanelRightClose } from 'lucide-react';
import { format } from '../../lib/i18n';
import { selectAgents, useStore } from '../../state/store';
import { formatTime } from '../../state/settings';
import type { Conversation } from '../../types';
import { IconButton } from '../primitives';
import { ToolTimeline } from '../ToolTimeline';
import { AgentProfile } from '../agent/AgentProfile';
import { GroupMembers } from '../agent/GroupMembers';
import { ChangesTab } from './ChangesTab';
import { SubagentList, TodoList } from './message/TurnProgress';
import { TerminalTab } from './panels/TerminalTab';
import { FilesTab } from './panels/FilesTab';
import { BrowserTab } from './panels/BrowserTab';

export type PanelTab = 'todos' | 'process' | 'changes' | 'terminal' | 'files' | 'browser' | 'profile' | 'members';

/** Tab labels, shared by the panel header and the top-bar buttons. */
export function panelLabels(t: Record<string, string>): Record<PanelTab, string> {
  return {
    todos: t.todosTitle,
    process: t.process,
    changes: t.changes,
    terminal: t.panelTerminal,
    files: t.panelFiles,
    browser: t.panelBrowser,
    profile: t.panelProfile,
    members: t.panelMembers,
  };
}

/** The newest to-do list in the conversation, and the sub-agents of the latest turns. */
function TodosTab({ conv }: { conv: Conversation }) {
  const { state, t } = useStore();
  const list = state.messages[conv.id] || [];
  const withTodos = [...list].reverse().find((m) => m.senderType === 'agent' && m.meta?.todos?.length);
  const runs = list.filter((m) => m.senderType === 'agent' && m.meta?.subagents?.length).slice(-3).flatMap((m) => m.meta!.subagents!);
  if (!withTodos && !runs.length) return <p className="hint changes-empty">{t.todosEmpty}</p>;
  const todos = withTodos?.meta?.todos || [];
  const done = todos.filter((x) => x.status === 'completed').length;
  return (
    <div className="todos-tab">
      {todos.length > 0 && (
        <section>
          <header className="todos-tab-head">
            <span>{t.todosTitle}</span>
            <span className="todo-count">{format(t.todosProgress, { done, total: todos.length })}</span>
          </header>
          <TodoList todos={todos} live={withTodos?.status === 'streaming'} />
        </section>
      )}
      {runs.length > 0 && (
        <section>
          <header className="todos-tab-head">
            <span>{t.subagentsTitle}</span>
          </header>
          <SubagentList runs={runs} />
        </section>
      )}
    </div>
  );
}

function ProcessTab({ conv }: { conv: Conversation }) {
  const { state, t, lang, settings } = useStore();
  const turns = (state.messages[conv.id] || []).filter((m) => m.senderType === 'agent' && m.meta?.tools?.length).reverse();
  if (!turns.length) return <p className="hint changes-empty">{t.noSteps}</p>;
  return (
    <div className="process-tab">
      {turns.map((m) => (
        <section key={m.id} className="process-turn">
          <header>
            <span className="process-who">{m.senderName}</span>
            <span className="process-time">{formatTime(m.createdAt, settings['chat.timeFormat'], lang)}</span>
          </header>
          <ToolTimeline tools={m.meta!.tools!} />
        </section>
      ))}
    </div>
  );
}

function ProfileTab({ conv }: { conv: Conversation }) {
  const { state, t } = useStore();
  const ref = conv.members[0]?.ref;
  const agent = selectAgents(state).find((a) => a.ref === ref);
  if (!agent) return <p className="hint changes-empty">{t.unavailable}</p>;
  return <AgentProfile agent={agent} compact hideMessage={conv.kind === 'dm'} />;
}

/** Tabs this conversation offers, in order. */
export function panelTabs(conv: Conversation): PanelTab[] {
  if (conv.kind === 'group') return ['members', 'todos', 'process'];
  if (!conv.workspace) return ['todos', 'process', 'profile'];
  // "This computer" has no project to diff; its terminal / files / browser still work.
  return conv.workspace.computer
    ? ['todos', 'process', 'terminal', 'files', 'browser']
    : ['todos', 'process', 'changes', 'terminal', 'files', 'browser'];
}

export function SidePanel({ conv, tab, onTab, onClose }: { conv: Conversation; tab: PanelTab; onTab: (t: PanelTab) => void; onClose: () => void }) {
  const { t } = useStore();
  const tabs = panelTabs(conv);
  const current: PanelTab = tabs.includes(tab) ? tab : tabs[0];
  const labels = panelLabels(t);
  // The browser panel's address, per conversation, survives switching tabs.
  const [urls, setUrls] = useState<Record<string, string>>({});
  const url = urls[conv.id] || '';
  const openUrl = (next: string) => {
    setUrls((u) => ({ ...u, [conv.id]: next }));
    onTab('browser');
  };
  return (
    <aside className={`side-panel ${['terminal', 'browser', 'files'].includes(current) ? 'is-wide' : ''}`} aria-label={labels[current]}>
      <header className="side-head">
        <div className="side-tabs" role="tablist" aria-label={t.process}>
          {tabs.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={k === current} className={`side-tab ${k === current ? 'is-on' : ''}`} onClick={() => onTab(k)}>
              {labels[k]}
            </button>
          ))}
        </div>
        <IconButton label={t.closePanel} onClick={onClose}>
          <PanelRightClose size={16} strokeWidth={1.75} />
        </IconButton>
      </header>
      <div className="side-body" key={current}>
        {current === 'changes' ? (
          <ChangesTab conv={conv} />
        ) : current === 'terminal' ? (
          <TerminalTab conv={conv} onOpenUrl={openUrl} />
        ) : current === 'files' ? (
          <FilesTab conv={conv} />
        ) : current === 'browser' ? (
          <BrowserTab conv={conv} url={url} onUrl={(u) => setUrls((m) => ({ ...m, [conv.id]: u }))} />
        ) : current === 'profile' ? (
          <ProfileTab conv={conv} />
        ) : current === 'members' ? (
          <GroupMembers conv={conv} />
        ) : current === 'todos' ? (
          <TodosTab conv={conv} />
        ) : (
          <ProcessTab conv={conv} />
        )}
      </div>
    </aside>
  );
}
