/**
 * The redline: every pending human approval, pinned above whatever you are doing.
 * A vermilion line draws across each new card; deciding turns it green (approve) or
 * holds it (reject) while the card folds away.
 */
import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useStore } from '../state/store';
import type { ApprovalItem } from '../types';
import { Button } from './primitives';

export function ApprovalCard({ item, settling }: { item: ApprovalItem; settling?: 'approved' | 'rejected' }) {
  const { t, lang, actions } = useStore();
  const [note, setNote] = useState('');
  const [deciding, setDeciding] = useState<null | 'approve' | 'reject'>(null);
  const reasons = item.payload.risk?.reasons || [];

  const decide = async (approved: boolean) => {
    setDeciding(approved ? 'approve' : 'reject');
    await actions.decide(item.id, approved, note.trim());
    setDeciding(null);
  };

  return (
    <article className={`redline-card risk-${item.riskLevel.toLowerCase()} ${settling ? `is-${settling}` : ''}`} aria-live="assertive">
      <span className="redline-line" aria-hidden />
      <header className="redline-head">
        <span className="risk-tag">{item.riskLevel}</span>
        <span className="redline-who">
          {item.payload.agentName}
          {item.payload.host ? ` · ${item.payload.host}` : ''}
        </span>
      </header>
      <h3 className="redline-title">{item.title}</h3>
      {item.payload.command && <pre className="redline-cmd">{item.payload.command}</pre>}
      {reasons.length > 0 && (
        <ul className="redline-reasons">
          {reasons.map((r, i) => (
            <li key={i}>{lang === 'zh' ? r.labelZh || r.label : r.label}</li>
          ))}
        </ul>
      )}
      <div className="redline-actions">
        <input
          className="input input-sm"
          placeholder={t.rejectNote}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && decide(false)}
          disabled={Boolean(settling)}
        />
        <Button variant="danger" size="sm" busy={deciding === 'reject'} disabled={Boolean(settling)} onClick={() => decide(false)}>
          <X size={14} strokeWidth={2} />
          {t.reject}
        </Button>
        <Button variant="ok" size="sm" busy={deciding === 'approve'} disabled={Boolean(settling)} onClick={() => decide(true)}>
          <Check size={14} strokeWidth={2} />
          {t.approve}
        </Button>
      </div>
      {settling && <p className="redline-verdict">{settling === 'approved' ? t.approved : t.rejected}</p>}
    </article>
  );
}

/** Pending approvals; pass `conversationId` to show only the ones raised in that conversation. */
export function RedlineTray({ conversationId }: { conversationId?: string } = {}) {
  const { state } = useStore();
  const items = conversationId ? state.approvals.filter((a) => a.payload.conversationId === conversationId) : state.approvals;
  if (items.length === 0) return null;
  return (
    <section className="redline-tray" aria-label="Redline approvals">
      {items.map((a) => (
        <ApprovalCard key={a.id} item={a} settling={state.settling[a.id]} />
      ))}
    </section>
  );
}
