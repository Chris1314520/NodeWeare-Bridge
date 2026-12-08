/**
 * Under the newest plan: approve it (plan mode turns off and the agent starts the work) or keep
 * planning (the cursor goes back to the composer, still in plan mode).
 */
import React from 'react';
import { ClipboardCheck, PencilLine } from 'lucide-react';
import { useStore } from '../../../state/store';
import { Button } from '../../primitives';

export function PlanActions({ conversationId }: { conversationId: string }) {
  const { t, actions, state } = useStore();
  const busy = Boolean(state.busy[conversationId]);
  return (
    <div className="plan-actions">
      <Button
        size="sm"
        variant="primary"
        disabled={busy}
        onClick={async () => {
          actions.setPlanMode(conversationId, false);
          await actions.send(conversationId, t.planApproveText);
        }}
      >
        <ClipboardCheck size={14} />
        {t.planApprove}
      </Button>
      <Button
        size="sm"
        disabled={busy}
        onClick={() => {
          actions.setPlanMode(conversationId, true);
          window.dispatchEvent(new CustomEvent('nw:focus-composer', { detail: { id: conversationId } }));
        }}
      >
        <PencilLine size={14} />
        {t.planRevise}
      </Button>
    </div>
  );
}
