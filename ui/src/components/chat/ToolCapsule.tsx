/**
 * The agent's tool steps folded into one line ("5 steps · latest: Edit math.js"), like Codync / T3:
 * the chat shows the outcome, the process is one click away. Settings → Chat → tool steps picks the default.
 */
import React, { useState } from 'react';
import { Check, ChevronDown, ShieldAlert, X } from 'lucide-react';
import { format } from '../../lib/i18n';
import { useStore } from '../../state/store';
import type { ToolCall } from '../../types';
import { ToolTimeline } from '../ToolTimeline';

function overall(tools: ToolCall[]): ToolCall['status'] {
  if (tools.some((t) => t.status === 'approval')) return 'approval';
  if (tools.some((t) => t.status === 'running')) return 'running';
  if (tools.some((t) => t.status === 'error' || t.status === 'blocked')) return 'error';
  return 'done';
}

export function ToolCapsule({ tools, conversationId }: { tools: ToolCall[]; conversationId?: string }) {
  const { t, settings } = useStore();
  const [open, setOpen] = useState(settings['chat.toolDisplay'] === 'expanded');
  if (!tools.length) return null;
  const status = overall(tools);
  const last = tools[tools.length - 1];
  return (
    <div className={`tool-capsule status-${status} ${open ? 'is-open' : ''}`}>
      <button type="button" className="capsule-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="capsule-mark">
          {status === 'running' ? <span className="tool-spin" /> : status === 'approval' ? <ShieldAlert size={13} strokeWidth={2.2} /> : status === 'error' ? <X size={13} strokeWidth={2.4} /> : <Check size={13} strokeWidth={2.4} />}
        </span>
        <span className="capsule-count">{format(t.stepsCount, { n: tools.length })}</span>
        <span className="capsule-last">
          {status === 'approval' ? t.waitingYou : `${last.name}${last.summary ? ` · ${last.summary}` : ''}`}
        </span>
        <ChevronDown size={14} strokeWidth={2} className="capsule-caret" />
      </button>
      {open && <ToolTimeline tools={tools} conversationId={conversationId} />}
    </div>
  );
}
