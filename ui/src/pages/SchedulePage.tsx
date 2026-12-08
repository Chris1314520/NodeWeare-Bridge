/**
 * Run queue (调度总览, from the sidebar's "More"): which agent turns run right now, which wait for a
 * free slot (global cap or a role's own cap), and the concurrency limit. Any of them can be stopped.
 */
import React, { useEffect, useState } from 'react';
import { Activity, FolderGit2, Hourglass, Layers, Settings2, Square, Timer } from 'lucide-react';
import { format } from '../lib/i18n';
import { useStore } from '../state/store';
import { Card, CardHeader, LargeTitle, PageScroll, StatTile } from '../components/ios';
import { Button, IconButton } from '../components/primitives';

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

export function SchedulePage() {
  const { state, t, actions, settings } = useStore();
  const { turns } = state;
  useTicker(turns.running > 0);
  const tasks = state.conversations.filter((c) => c.kind === 'task').length;
  const nameOf = (id: string | null) => state.conversations.find((c) => c.id === id)?.name || '—';
  return (
    <PageScroll>
      <LargeTitle title={t.scheduleTitle} sub={t.scheduleHint} />
      <div className="stat-grid">
        <StatTile icon={Activity} label={t.statRunning} value={turns.running} tone={turns.running ? 'accent' : 'ink'} />
        <StatTile icon={Hourglass} label={t.statQueued} value={turns.queued} tone={turns.queued ? 'redline' : 'ink'} />
        <StatTile icon={Layers} label={t.statLimit} value={settings['threads.maxConcurrent']} />
        <StatTile icon={FolderGit2} label={t.statTasks} value={tasks} />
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
