/**
 * Tasks page: every coding task (one agent, one folder or worktree) grouped by running / queued / recent,
 * and — when none is open — the scheduling overview: what runs now, what waits, and the concurrency cap.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Activity, FolderGit2, GitBranch, Hourglass, Layers, Plus, Settings2, Square, Timer } from 'lucide-react';
import { format } from '../lib/i18n';
import { useStore } from '../state/store';
import { formatTime } from '../state/settings';
import type { Conversation } from '../types';
import { useShell } from '../shell/shell-context';
import { ChatView } from '../components/chat/ChatView';
import { Card, CardHeader, EmptyState, LargeTitle, PageScroll, SearchField, StatTile } from '../components/ios';
import { AgentMark, Button, IconButton } from '../components/primitives';

function elapsed(since: number) {
  const s = Math.max(0, Math.round((Date.now() - since) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Re-render every second while something is running, so elapsed times tick. */
function useTicker(active: boolean) {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
}

function TaskRow({ conv, active, state: rowState, onOpen }: { conv: Conversation; active: boolean; state: 'running' | 'queued' | 'idle'; onOpen: () => void }) {
  const { t, lang, settings } = useStore();
  const ws = conv.workspace;
  const where = ws?.isolated ? ws.branch?.split('/').pop() : ws?.cwd.split(/[\\/]/).filter(Boolean).pop();
  const lead = conv.members[0];
  return (
    <button type="button" className={`list-row task-row ${active ? 'is-active' : ''}`} onClick={onOpen} aria-current={active ? 'true' : undefined}>
      <span className={`task-tile is-${rowState}`} aria-hidden>
        {rowState === 'running' ? <span className="tool-spin" /> : rowState === 'queued' ? <Hourglass size={17} strokeWidth={2} /> : ws?.isolated ? <GitBranch size={17} strokeWidth={2} /> : <FolderGit2 size={17} strokeWidth={2} />}
      </span>
      <span className="list-row-main">
        <span className="list-row-top">
          <span className="list-row-title">{conv.name}</span>
          <span className="list-row-time">{formatTime(conv.updatedAt, settings['chat.timeFormat'], lang)}</span>
        </span>
        <span className="list-row-sub">
          {lead && <AgentMark agent={lead} size={14} optional />}
          <span className="mono">{where}</span>
          {rowState === 'queued' && <span className="tag tag-muted">{t.waitingSlot}</span>}
        </span>
      </span>
    </button>
  );
}

function ScheduleOverview({ tasks }: { tasks: Conversation[] }) {
  const { state, t, actions, settings } = useStore();
  const { openNewTask } = useShell();
  const { turns } = state;
  useTicker(turns.running > 0);
  const nameOf = (id: string | null) => state.conversations.find((c) => c.id === id)?.name || '—';
  if (!tasks.length) {
    return (
      <EmptyState
        icon={FolderGit2}
        title={t.noTasksTitle}
        hint={t.noTasksHint}
        action={
          <Button variant="primary" onClick={() => openNewTask(null)}>
            <Plus size={15} strokeWidth={2} />
            {t.newTask}
          </Button>
        }
      />
    );
  }
  return (
    <PageScroll>
      <LargeTitle title={t.scheduleTitle} sub={t.scheduleHint} />
      <div className="stat-grid">
        <StatTile icon={Activity} label={t.statRunning} value={turns.running} tone={turns.running ? 'accent' : 'ink'} />
        <StatTile icon={Hourglass} label={t.statQueued} value={turns.queued} tone={turns.queued ? 'redline' : 'ink'} />
        <StatTile icon={Layers} label={t.statLimit} value={settings['threads.maxConcurrent']} />
        <StatTile icon={FolderGit2} label={t.statTasks} value={tasks.length} />
      </div>
      <Card flush>
        <CardHeader
          icon={Timer}
          title={t.tasksRunning}
          trailing={
            <Button size="sm" variant="quiet" onClick={() => actions.setNav('settings')}>
              <Settings2 size={14} strokeWidth={1.8} />
              {t.changeLimit}
            </Button>
          }
        />
        {turns.active.length === 0 && turns.waiting.length === 0 && <p className="card-empty">{t.idleNow}</p>}
        {turns.active.map((turn) => (
          <div key={turn.id} className="sched-row">
            <span className="tool-spin" />
            <button type="button" className="sched-name" onClick={() => turn.conversationId && actions.openConversation(turn.conversationId)}>
              {nameOf(turn.conversationId)}
            </button>
            <span className="sched-agent">{turn.agentName}</span>
            <span className="sched-time mono">{format(t.runningFor, { t: elapsed(turn.startedAt || turn.since) })}</span>
            {turn.conversationId && (
              <IconButton label={t.stopTask} onClick={() => actions.stop(turn.conversationId!)}>
                <Square size={11} strokeWidth={0} fill="currentColor" />
              </IconButton>
            )}
          </div>
        ))}
        {turns.waiting.map((turn) => (
          <div key={turn.id} className="sched-row is-waiting">
            <Hourglass size={14} strokeWidth={2} />
            <button type="button" className="sched-name" onClick={() => turn.conversationId && actions.openConversation(turn.conversationId)}>
              {nameOf(turn.conversationId)}
            </button>
            <span className="sched-agent">{turn.agentName}</span>
            <span className="sched-time">{t.waitingSlot}</span>
            {turn.conversationId && (
              <IconButton label={t.stopTask} onClick={() => actions.stop(turn.conversationId!)}>
                <Square size={11} strokeWidth={0} fill="currentColor" />
              </IconButton>
            )}
          </div>
        ))}
      </Card>
    </PageScroll>
  );
}

export function TasksPage() {
  const { state, t, actions } = useStore();
  const { openNewTask } = useShell();
  const [query, setQuery] = useState('');
  const tasks = useMemo(() => state.conversations.filter((c) => c.kind === 'task'), [state.conversations]);
  const active = tasks.find((c) => c.id === state.activeId) || null;
  const waitingIds = new Set(state.turns.waiting.map((w) => w.conversationId));

  const q = query.trim().toLocaleLowerCase();
  const visible = tasks.filter((c) => !q || `${c.name} ${c.workspace?.cwd || ''} ${c.workspace?.branch || ''}`.toLocaleLowerCase().includes(q));
  const stateOf = (c: Conversation) => (waitingIds.has(c.id) ? 'queued' : state.busy[c.id] ? 'running' : 'idle');
  const groups: Array<[string, Conversation[], 'running' | 'queued' | 'idle']> = [
    [t.tasksRunning, visible.filter((c) => stateOf(c) === 'running'), 'running'],
    [t.tasksQueued, visible.filter((c) => stateOf(c) === 'queued'), 'queued'],
    [t.tasksRecent, visible.filter((c) => stateOf(c) === 'idle'), 'idle'],
  ];

  return (
    <div className="split">
      <aside className="list-pane">
        <div className="list-pane-head">
          <LargeTitle
            title={t.navTasks}
            count={tasks.length}
            sub={format(t.tasksSub, { running: state.turns.running, queued: state.turns.queued })}
            trailing={
              <IconButton label={`${t.newTask} (Ctrl+N)`} className="is-accent" onClick={() => openNewTask(null)}>
                <Plus size={18} strokeWidth={2.2} />
              </IconButton>
            }
          />
          <SearchField id="page-search" value={query} onChange={setQuery} placeholder={t.searchTasksPh} />
        </div>
        <div className="list-pane-body">
          <button type="button" className={`list-row overview-row ${active ? '' : 'is-active'}`} onClick={() => actions.select(null)}>
            <span className="task-tile is-overview" aria-hidden>
              <Activity size={17} strokeWidth={2} />
            </span>
            <span className="list-row-main">
              <span className="list-row-title">{t.scheduleTitle}</span>
              <span className="list-row-sub">{format(t.tasksSub, { running: state.turns.running, queued: state.turns.queued })}</span>
            </span>
          </button>
          {groups.map(([label, list, rowState]) =>
            list.length ? (
              <React.Fragment key={label}>
                <div className="list-caption">{label}</div>
                <div className="list-card">
                  {list.map((c) => (
                    <TaskRow key={c.id} conv={c} active={c.id === active?.id} state={rowState} onOpen={() => actions.select(c.id)} />
                  ))}
                </div>
              </React.Fragment>
            ) : null,
          )}
          {visible.length === 0 && tasks.length > 0 && <p className="list-empty">{t.noMatches}</p>}
        </div>
      </aside>
      <main className="main-pane">
        {active ? (
          <div className="focus-swap" key={active.id}>
            <ChatView conv={active} />
          </div>
        ) : (
          <div className="focus-swap" key="overview">
            <ScheduleOverview tasks={tasks} />
          </div>
        )}
      </main>
    </div>
  );
}
