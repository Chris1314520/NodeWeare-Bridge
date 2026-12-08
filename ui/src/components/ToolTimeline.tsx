/** What a coding agent actually did: one compact row per tool call, expandable to its output. */
import React, { useState } from 'react';
import { Check, ChevronRight, FilePen, FileSearch, Globe, ShieldAlert, Terminal, Undo2, X } from 'lucide-react';
import { useStore } from '../state/store';
import type { ToolCall } from '../types';
import { undoEdit } from './chat/message/EditActions';

const KIND_ICON = { read: FileSearch, edit: FilePen, exec: Terminal, network: Globe } as const;

function StatusMark({ status }: { status: ToolCall['status'] }) {
  if (status === 'running') return <span className="tool-spin" aria-hidden />;
  if (status === 'done') return <Check size={13} strokeWidth={2.25} className="tool-ok" />;
  if (status === 'approval') return <ShieldAlert size={13} strokeWidth={2} className="tool-redline" />;
  return <X size={13} strokeWidth={2.25} className="tool-bad" />;
}

function ToolRow({ tool, conversationId }: { tool: ToolCall; conversationId?: string }) {
  const { t, actions } = useStore();
  const [open, setOpen] = useState(false);
  const Icon = KIND_ICON[tool.kind || 'exec'] || Terminal;
  const label = { running: t.toolRunning, approval: t.toolApproval, blocked: t.toolBlocked, done: '', error: t.toolError }[tool.status];
  const expandable = Boolean(tool.output);
  return (
    <li className={`tool-row status-${tool.status}`}>
      <button type="button" className="tool-head" onClick={() => expandable && setOpen(!open)} aria-expanded={expandable ? open : undefined} disabled={!expandable}>
        <StatusMark status={tool.status} />
        <Icon size={13} strokeWidth={1.75} className="tool-icon" />
        <span className="tool-name">{tool.name}</span>
        <span className="tool-summary">{tool.summary}</span>
        {label && <span className="tool-label">{label}</span>}
        {expandable && <ChevronRight size={13} strokeWidth={1.75} className={`tool-caret ${open ? 'is-open' : ''}`} />}
      </button>
      {conversationId && tool.undone && <span className="tag tag-muted tool-undo">{t.editUndone}</span>}
      {conversationId && tool.undoable && !tool.undone && (
        <button type="button" className="link link-quiet tool-undo" title={t.editUndoHint} onClick={() => undoEdit(conversationId, tool, t, actions.toast)}>
          <Undo2 size={12} strokeWidth={2} />
          {t.editUndo}
        </button>
      )}
      {open && tool.output && <pre className="tool-output">{tool.output}</pre>}
    </li>
  );
}

export function ToolTimeline({ tools, conversationId }: { tools: ToolCall[]; conversationId?: string }) {
  const { t } = useStore();
  const [expanded, setExpanded] = useState(false);
  if (!tools.length) return null;
  const LIMIT = 6;
  const hidden = tools.length - LIMIT;
  const visible = expanded || hidden <= 0 ? tools : tools.slice(-LIMIT);
  return (
    <div className="tool-timeline">
      {hidden > 0 && !expanded && (
        <button type="button" className="tool-more" onClick={() => setExpanded(true)}>
          {t.toolShowAll.replace('{n}', String(tools.length))}
        </button>
      )}
      <ul>
        {visible.map((tool) => (
          <ToolRow key={tool.id} tool={tool} conversationId={conversationId} />
        ))}
      </ul>
    </div>
  );
}
