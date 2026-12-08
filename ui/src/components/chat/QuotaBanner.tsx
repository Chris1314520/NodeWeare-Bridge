/**
 * Quota banner above the composer (Codex style): the agent's plan quota ran out — when it comes back,
 * whether we'll continue by ourselves, and a "continue now" button; or a quiet warning when it's close.
 * Driven by the newest reply's meta.rateLimit, so it disappears as soon as anything else happens.
 */
import React from 'react';
import { Gauge, Hourglass } from 'lucide-react';
import { format } from '../../lib/i18n';
import { useStore } from '../../state/store';
import { formatTime } from '../../state/settings';
import type { Conversation } from '../../types';
import { Button } from '../primitives';

export function QuotaBanner({ conv }: { conv: Conversation }) {
  const { state, t, lang, settings, actions } = useStore();
  const list = state.messages[conv.id] || [];
  const last = list[list.length - 1];
  const info = last?.senderType === 'agent' ? last.meta?.rateLimit : undefined;
  if (!info || state.busy[conv.id]) return null;
  const agent = last.senderName;
  const clock = (ms: number) => formatTime(ms, settings['chat.timeFormat'], lang);

  if (info.status !== 'rejected') {
    const pct = typeof info.utilization === 'number' ? format(t.quotaPct, { n: Math.round(info.utilization * (info.utilization <= 1 ? 100 : 1)) }) : '';
    return (
      <div className="quota-banner is-warn" role="status">
        <Gauge size={15} strokeWidth={1.9} />
        <span className="quota-text">{format(t.quotaWarn, { agent, pct })}</span>
      </div>
    );
  }

  const back = info.resetsAt ? format(t.quotaBack, { time: clock(info.resetsAt * 1000) }) : t.quotaUnknown;
  const auto = info.autoResumeAt ? format(t.quotaAutoAt, { time: clock(info.autoResumeAt) }) : '';
  return (
    <div className="quota-banner is-hit" role="status">
      <Hourglass size={15} strokeWidth={1.9} />
      <span className="quota-text">
        <strong>{format(t.quotaHit, { agent })}</strong>
        <span>{[back, auto].filter(Boolean).join(' · ')}</span>
      </span>
      <Button size="sm" onClick={() => actions.send(conv.id, t.quotaContinueText)}>
        {t.quotaContinue}
      </Button>
    </div>
  );
}
