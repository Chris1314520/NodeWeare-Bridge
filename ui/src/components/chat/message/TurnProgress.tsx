/**
 * An agent turn's progress beside its text: its own to-do list, the sub-agents it started, and
 * "context compacted" notices. The same TodoList is used in the side panel's To-dos tab.
 */
import React, { useState } from 'react';
import { Bot, Check, ChevronDown, Circle, LoaderCircle, Shrink, X } from 'lucide-react';
import { format } from '../../../lib/i18n';
import { useStore } from '../../../state/store';
import type { Compaction, SubagentRun, TodoItem } from '../../../types';

export function TodoList({ todos, live }: { todos: TodoItem[]; live: boolean }) {
  return (
    <ol className="todo-list">
      {todos.map((item) => {
        const doing = item.status === 'in_progress';
        return (
          <li key={item.id} className={`todo-item status-${item.status}`}>
            <span className="todo-mark" aria-hidden>
              {item.status === 'completed' ? <Check size={11} strokeWidth={3} /> : doing ? <LoaderCircle size={12} strokeWidth={2.4} className={live ? 'spin' : ''} /> : <Circle size={11} strokeWidth={2} />}
            </span>
            <span className="todo-text">{doing && live && item.activeForm ? item.activeForm : item.content}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Folded to one line once everything is done; open while the agent is still working through it. */
export function TodoCard({ todos, live }: { todos: TodoItem[]; live: boolean }) {
  const { t } = useStore();
  const done = todos.filter((x) => x.status === 'completed').length;
  const [open, setOpen] = useState<boolean | null>(null);
  const expanded = open ?? done < todos.length;
  if (!todos.length) return null;
  return (
    <div className={`todo-card ${expanded ? 'is-open' : ''}`}>
      <button type="button" className="todo-head" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        <span className="todo-title">{t.todosTitle}</span>
        <span className="todo-count">{format(t.todosProgress, { done, total: todos.length })}</span>
        <span className="todo-bar" aria-hidden>
          <span style={{ width: `${(done / todos.length) * 100}%` }} />
        </span>
        <ChevronDown size={14} strokeWidth={2} className="todo-caret" />
      </button>
      {expanded && <TodoList todos={todos} live={live} />}
    </div>
  );
}

export function SubagentList({ runs }: { runs: SubagentRun[] }) {
  const { t } = useStore();
  if (!runs.length) return null;
  const label = (r: SubagentRun) =>
    r.status === 'running' ? (r.lastTool ? `${r.lastTool}…` : '') : r.status === 'done' ? t.subagentDone : r.status === 'stopped' ? t.subagentStopped : t.subagentFailed;
  return (
    <ul className="subagent-list">
      {runs.map((r) => (
        <li key={r.id} className={`subagent-row status-${r.status}`} title={r.summary || r.description}>
          <span className="subagent-mark" aria-hidden>
            {r.status === 'running' ? <span className="tool-spin" /> : r.status === 'done' ? <Check size={12} strokeWidth={2.6} /> : <X size={12} strokeWidth={2.6} />}
          </span>
          <Bot size={14} strokeWidth={1.9} className="subagent-bot" />
          <span className="subagent-what">{format(t.subagentStarted, { what: r.description })}</span>
          {r.agentType && <span className="subagent-type">{r.agentType}</span>}
          <span className="subagent-meta">{[r.toolUses ? format(t.subagentTools, { n: r.toolUses }) : '', label(r)].filter(Boolean).join(' · ')}</span>
        </li>
      ))}
    </ul>
  );
}

const kTokens = (n: number | null, t: { tokensK: string }) => (typeof n === 'number' ? format(t.tokensK, { n: Math.max(1, Math.round(n / 1000)) }) : '?');

export function CompactNotices({ items }: { items: Compaction[] }) {
  const { t } = useStore();
  if (!items.length) return null;
  return (
    <>
      {items.map((c) => (
        <div key={c.at} className="compact-note" role="note">
          <Shrink size={13} strokeWidth={2} />
          <span>{format(c.trigger === 'manual' ? t.compactedManual : t.compactedAuto, { before: kTokens(c.preTokens, t), after: kTokens(c.postTokens, t) })}</span>
        </div>
      ))}
    </>
  );
}
