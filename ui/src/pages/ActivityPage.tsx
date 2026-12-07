/**
 * Activity page (iOS "活动"): approvals waiting for you, and the history of every redline request
 * with its decision, risk, who asked, and the exact command.
 */
import React, { useEffect, useState } from 'react';
import { ArrowUpRight, ShieldCheck, ShieldHalf } from 'lucide-react';
import { api } from '../lib/api';
import { format } from '../lib/i18n';
import { useStore } from '../state/store';
import { formatTime } from '../state/settings';
import type { ApprovalItem } from '../types';
import { ApprovalCard } from '../components/RedlineTray';
import { Card, EmptyState, LargeTitle, PageScroll, Pill, Segmented } from '../components/ios';

type Filter = 'pending' | 'all';

function stateTone(s: string): 'redline' | 'ok' | 'muted' | 'accent' {
  if (s === 'pending') return 'redline';
  if (s === 'approved' || s === 'done') return 'ok';
  if (s === 'rejected') return 'redline';
  return 'muted';
}

function HistoryCard({ item }: { item: ApprovalItem }) {
  const { t, lang, actions, settings } = useStore();
  const [open, setOpen] = useState(false);
  const stateLabel: Record<string, string> = {
    pending: t.statePending,
    approved: t.stateApproved,
    rejected: t.stateRejected,
    canceled: t.stateCanceled,
    cancelled: t.stateCanceled,
    expired: t.stateExpired,
    done: t.stateDone,
  };
  const riskLabel: Record<string, string> = { LOW: t.riskLow, MEDIUM: t.riskMedium, HIGH: t.riskHigh, CRITICAL: t.riskCritical };
  const reasons = item.payload.risk?.reasons || [];
  const convId = item.payload.conversationId;
  return (
    <Card className="history-card">
      <div className="history-top">
        <Pill tone={stateTone(item.state)}>{stateLabel[item.state] || item.state}</Pill>
        <Pill tone={item.riskLevel === 'LOW' ? 'muted' : item.riskLevel === 'MEDIUM' ? 'warn' : 'redline'}>{riskLabel[item.riskLevel] || item.riskLevel}</Pill>
        <span className="history-time">{formatTime(item.createdAt, settings['chat.timeFormat'], lang)}</span>
      </div>
      <h3 className="history-title">{item.title}</h3>
      <p className="history-who">
        {item.payload.agentName}
        {item.payload.host ? ` · ${item.payload.host}` : ''}
      </p>
      {reasons.length > 0 && (
        <ul className="redline-reasons">
          {reasons.map((r, i) => (
            <li key={i}>{lang === 'zh' ? r.labelZh || r.label : r.label}</li>
          ))}
        </ul>
      )}
      {item.decisionNote ? <p className="hint">{format(t.decisionNote, { note: item.decisionNote })}</p> : null}
      <div className="history-actions">
        {item.payload.command && (
          <button type="button" className="link link-quiet" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? t.hideSteps : t.showSteps}
          </button>
        )}
        {convId && (
          <button type="button" className="link link-quiet" onClick={() => actions.openConversation(convId)}>
            <ArrowUpRight size={13} strokeWidth={1.9} />
            {t.openConversation}
          </button>
        )}
      </div>
      {open && item.payload.command && <pre className="redline-cmd">{item.payload.command}</pre>}
    </Card>
  );
}

export function ActivityPage() {
  const { state, t } = useStore();
  const [filter, setFilter] = useState<Filter>(state.approvals.length ? 'pending' : 'all');
  const [history, setHistory] = useState<ApprovalItem[] | null>(null);

  // Reload the history when it is shown and whenever approvals come or go.
  useEffect(() => {
    if (filter !== 'all') return;
    let alive = true;
    api
      .activity(150)
      .then((r) => alive && setHistory(r.items))
      .catch(() => alive && setHistory([]));
    return () => {
      alive = false;
    };
  }, [filter, state.approvals.length]);

  return (
    <PageScroll>
      <LargeTitle title={t.navActivity} sub={t.activitySub} count={state.approvals.length} />
      <Segmented<Filter>
        label={t.navActivity}
        value={filter}
        onChange={setFilter}
        options={[
          ['pending', `${t.filterPending}${state.approvals.length ? ` · ${state.approvals.length}` : ''}`],
          ['all', t.filterAllActivity],
        ]}
      />
      {filter === 'pending' ? (
        state.approvals.length ? (
          <section className="redline-tray is-page">
            {state.approvals.map((a) => (
              <ApprovalCard key={a.id} item={a} settling={state.settling[a.id]} />
            ))}
          </section>
        ) : (
          <EmptyState icon={ShieldCheck} title={t.noPendingTitle} hint={t.noActivityHint} />
        )
      ) : history === null ? (
        <p className="hint">…</p>
      ) : history.length === 0 ? (
        <EmptyState icon={ShieldHalf} title={t.noActivityTitle} hint={t.noActivityHint} />
      ) : (
        <div className="history-list">
          {history.map((item) => (
            <HistoryCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </PageScroll>
  );
}
