/**
 * Composer: auto-growing input, @mention picker in groups, and a T3 Code-style toolbar under it
 * (model, reasoning effort, permissions, workspace for tasks; mode / lead / rounds for groups).
 * A quoted message rides along as reply-to. While the agent works, new messages queue or steer
 * (Settings → Chat), and Esc stops it.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Brain, Cpu, FolderGit2, GitBranch, Quote, ShieldCheck, Square, X } from 'lucide-react';
import { CLAUDE_MODELS } from '../../lib/agents';
import { format } from '../../lib/i18n';
import { useStore } from '../../state/store';
import type { Conversation, Effort, PermissionMode } from '../../types';
import { AgentMark } from '../primitives';
import { ChipMenu, InfoChip, type ChipOption } from './ChipMenu';
import { GroupToolbar } from './GroupToolbar';

const MENTION_TAIL = /(^|\s)@([\w一-龥.-]*)$/;
const MAX_LEN = 8000;

function ModelChip({ conv }: { conv: Conversation }) {
  const { t, actions } = useStore();
  const provider = conv.members[0]?.provider;
  const current = conv.model || '';
  const [custom, setCustom] = useState('');
  const suggestions = provider === 'claude' ? CLAUDE_MODELS : [];
  const values = Array.from(new Set(['', ...suggestions, ...(current ? [current] : [])]));
  const options: ChipOption<string>[] = values.map((v) => ({ value: v, label: v || t.modelDefault }));
  return (
    <ChipMenu
      icon={Cpu}
      title={t.modelLabel}
      label={current || t.modelDefault}
      value={current}
      options={options}
      onPick={(model) => actions.setModel(conv.id, { model })}
      footer={(close) => (
        <form
          className="chip-custom"
          onSubmit={(e) => {
            e.preventDefault();
            const v = custom.trim();
            if (!v) return;
            actions.setModel(conv.id, { model: v });
            setCustom('');
            close();
          }}
        >
          <input className="input input-sm mono" value={custom} placeholder="model-id" maxLength={80} onChange={(e) => setCustom(e.target.value)} />
        </form>
      )}
    />
  );
}

export function useEffortOptions(): ChipOption<Effort | ''>[] {
  const { t } = useStore();
  return [
    { value: '', label: t.effortDefault },
    { value: 'low', label: t.effortLow },
    { value: 'medium', label: t.effortMedium },
    { value: 'high', label: t.effortHigh },
    { value: 'xhigh', label: t.effortXhigh },
    { value: 'max', label: t.effortMax },
  ];
}

export function usePermissionOptions(): ChipOption<PermissionMode>[] {
  const { t } = useStore();
  return [
    { value: 'supervised', label: t.permSupervised, hint: t.permSupervisedHint },
    { value: 'edits', label: t.permEdits, hint: t.permEditsHint },
    { value: 'full', label: t.permFull, hint: t.permFullHint },
  ];
}

function Toolbar({ conv }: { conv: Conversation }) {
  const { t, actions } = useStore();
  const effortOptions = useEffortOptions();
  const permOptions = usePermissionOptions();
  const lead = conv.members[0];
  if (conv.kind === 'group') return <GroupToolbar conv={conv} />;
  if (conv.kind !== 'task' || !conv.workspace) {
    return lead ? (
      <div className="composer-tools">
        <InfoChip icon={Cpu} label={lead.provider} title={lead.hostName} />
      </div>
    ) : null;
  }
  const ws = conv.workspace;
  const effort = (conv.effort || '') as Effort | '';
  const perm = conv.permissionMode || 'edits';
  return (
    <div className="composer-tools">
      <ModelChip conv={conv} />
      <ChipMenu icon={Brain} title={t.effortLabel} label={effortOptions.find((o) => o.value === effort)?.label || t.effortDefault} value={effort} options={effortOptions} onPick={(e) => actions.setModel(conv.id, { effort: e })} />
      <ChipMenu icon={ShieldCheck} title={t.permissionMode} label={permOptions.find((o) => o.value === perm)?.label || perm} value={perm} options={permOptions} onPick={(m) => actions.setPermissionMode(conv.id, m)} />
      <InfoChip
        icon={ws.isolated ? GitBranch : FolderGit2}
        label={ws.isolated ? (ws.branch || '').split('/').pop() || ws.branch || '' : ws.cwd.split(/[\\/]/).filter(Boolean).pop() || ws.cwd}
        title={ws.isolated ? format(t.branchOf, { b: ws.branch || '' }) + `\n${ws.cwd}` : format(t.folderOf, { f: ws.cwd })}
      />
    </div>
  );
}

/** "Replying to …" strip above the input; the quote is sent as reply-to with the next message. */
function QuoteBar({ conv }: { conv: Conversation }) {
  const { state, t, actions, quotes } = useStore();
  const id = quotes[conv.id];
  if (!id) return null;
  const msg = state.messages[conv.id]?.find((m) => m.id === id);
  return (
    <div className="quote-bar">
      <Quote size={13} strokeWidth={2} />
      <span className="quote-bar-text">
        <strong>{format(t.quoting, { name: msg?.senderName || '…' })}</strong>
        <span>{msg ? msg.content.replace(/\s+/g, ' ').slice(0, 140) : t.quotedMissing}</span>
      </span>
      <button type="button" aria-label={t.cancelQuote} title={t.cancelQuote} onClick={() => actions.setQuote(conv.id, null)}>
        <X size={13} strokeWidth={2.2} />
      </button>
    </div>
  );
}

export function Composer({ conv }: { conv: Conversation }) {
  const { state, t, actions, drafts, queues, quotes, settings } = useStore();
  const text = drafts[conv.id] || '';
  const [sending, setSending] = useState(false);
  const setText = (value: string) => actions.setDraft(conv.id, value);
  const [pick, setPick] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const busy = Boolean(state.busy[conv.id]);
  const queued = queues[conv.id] || [];
  const modEnter = settings['chat.sendShortcut'] === 'mod-enter';

  useEffect(() => {
    ref.current?.focus();
  }, [conv.id, quotes[conv.id]]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const query = conv.kind === 'group' ? text.match(MENTION_TAIL)?.[2] : undefined;
  const options = useMemo(() => {
    if (query === undefined) return [];
    const q = query.toLowerCase();
    return conv.members.filter((m) => m.handle.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
  }, [query, conv.members]);
  useEffect(() => setPick(0), [query]);

  const insertMention = (handle: string) => {
    setText(text.replace(MENTION_TAIL, (_m, lead) => `${lead}@${handle} `));
    ref.current?.focus();
  };

  const submit = async () => {
    const content = text.trim();
    if (!content || sending || !state.online || content.length > MAX_LEN) return;
    setSending(true);
    const accepted = await actions.send(conv.id, content, quotes[conv.id] || null);
    if (accepted) {
      setText('');
      actions.setQuote(conv.id, null);
    }
    setSending(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (options.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(options[pick].handle);
        return;
      }
    }
    if (e.key === 'Escape' && busy) {
      e.preventDefault();
      actions.stop(conv.id);
      return;
    }
    if (e.key === 'Escape' && quotes[conv.id]) {
      e.preventDefault();
      actions.setQuote(conv.id, null);
      return;
    }
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (modEnter ? mod : !e.shiftKey && !mod) {
      e.preventDefault();
      submit();
    }
  };

  const placeholder = busy
    ? settings['chat.followUp'] === 'steer'
      ? t.composerBusySteer
      : t.composerBusyQueue
    : conv.kind === 'group'
      ? t.composerGroup
      : conv.kind === 'task'
        ? t.composerTask
        : format(t.composerDm, { name: conv.name });

  return (
    <div className="composer">
      {options.length > 0 && (
        <ul className="mention-pop" role="listbox">
          {options.map((m, i) => (
            <li key={m.ref} role="option" aria-selected={i === pick}>
              <button type="button" className={i === pick ? 'is-picked' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => insertMention(m.handle)}>
                <AgentMark agent={m} size={20} />
                <span className="mention-handle">@{m.handle}</span>
                <span className="mention-host">{m.origin === 'remote' ? m.hostName : t.local}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {queued.length > 0 && (
        <div className="queued">
          <span className="queued-title">{format(t.queuedN, { n: queued.length })}</span>
          {queued.map((q, i) => (
            <span key={i} className="queued-item" title={q.content}>
              <span>{q.content}</span>
              <button type="button" aria-label={t.removeQueued} onClick={() => actions.removeQueued(conv.id, i)}>
                <X size={12} strokeWidth={2.2} />
              </button>
            </span>
          ))}
        </div>
      )}
      <QuoteBar conv={conv} />
      <div className={`composer-box ${busy ? 'is-busy' : ''}`}>
        <textarea ref={ref} rows={1} value={text} aria-label={placeholder} placeholder={placeholder} maxLength={MAX_LEN} readOnly={sending} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
        <div className="composer-foot">
          <Toolbar conv={conv} />
          <div className="composer-actions">
            {busy && (
              <button type="button" className="send-btn is-stop" onClick={() => actions.stop(conv.id)} aria-label={t.stop} title={`${t.stop} (Esc)`}>
                <Square size={11} strokeWidth={0} fill="currentColor" />
              </button>
            )}
            {(!busy || text.trim()) && (
              <button type="button" className="send-btn" onClick={submit} disabled={!text.trim() || sending || !state.online} aria-label={t.send} title={t.send}>
                <ArrowUp size={16} strokeWidth={2.25} />
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="composer-meta">
        <span>{state.online ? (modEnter ? t.hintModEnter : t.hintEnter) : t.reconnecting}</span>
        <span>
          {text.length.toLocaleString()} / {MAX_LEN.toLocaleString()}
        </span>
      </div>
    </div>
  );
}
