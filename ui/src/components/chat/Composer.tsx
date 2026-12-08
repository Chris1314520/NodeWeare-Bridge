/**
 * Composer (Claude Code / Codex style): auto-growing input with attachments (+ button, paste, drop),
 * an "@" menu (members, project files) and a "/" menu (built-ins, the agent's commands and skills),
 * plan mode, and a T3 Code-style toolbar (model, effort, permissions, workspace; group controls).
 * A quoted message rides along as reply-to. While the agent works, new messages queue or steer
 * (Settings → Chat), and Esc stops it.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Brain, ClipboardList, Cpu, FolderGit2, GitBranch, Monitor, Plus, Quote, ShieldCheck, Square, X } from 'lucide-react';
import { CLAUDE_MODELS, providerLabel } from '../../lib/agents';
import { format } from '../../lib/i18n';
import { useStore } from '../../state/store';
import { useShell } from '../../shell/shell-context';
import type { Conversation, Effort, PermissionMode } from '../../types';
import { ChipMenu, InfoChip, type ChipOption } from './ChipMenu';
import { GroupToolbar } from './GroupToolbar';
import { QuotaBanner } from './QuotaBanner';
import { AttachmentTray } from './composer/AttachmentTray';
import { SuggestMenu } from './composer/SuggestMenu';
import { useAttachments } from './composer/useAttachments';
import { detectTrigger, useSuggestions, type BuiltinCommand, type SuggestItem } from './composer/useSuggestions';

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
        <InfoChip icon={Cpu} label={providerLabel(lead.provider)} title={lead.hostName} />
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
        icon={ws.computer ? Monitor : ws.isolated ? GitBranch : FolderGit2}
        label={ws.computer ? t.homeComputer : ws.isolated ? (ws.branch || '').split('/').pop() || ws.branch || '' : ws.cwd.split(/[\\/]/).filter(Boolean).pop() || ws.cwd}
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

/** Plan mode toggle: the agent plans first and changes nothing until you approve (Shift+Tab). */
function PlanChip({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const { t } = useStore();
  return (
    <button type="button" className={`chip plan-chip ${on ? 'is-on' : ''}`} aria-pressed={on} title={t.planModeHint} onClick={onToggle}>
      <ClipboardList size={13} strokeWidth={1.9} />
      <span className="chip-label">{t.planMode}</span>
    </button>
  );
}

export function Composer({ conv }: { conv: Conversation }) {
  const { state, t, actions, drafts, planModes, queues, quotes, settings } = useStore();
  const { openHome } = useShell();
  const text = drafts[conv.id] || '';
  const [sending, setSending] = useState(false);
  const setText = (value: string) => actions.setDraft(conv.id, value);
  const textRef = useRef(text);
  textRef.current = text;
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = Boolean(state.busy[conv.id]);
  const queued = queues[conv.id] || [];
  const modEnter = settings['chat.sendShortcut'] === 'mod-enter';
  const plan = Boolean(planModes[conv.id]);
  const files = useAttachments(conv.id);
  const [dragging, setDragging] = useState(false);
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const hasSession = Object.keys(conv.sessions || {}).length > 0;

  const togglePlan = () => {
    actions.setPlanMode(conv.id, !plan);
    actions.toast(plan ? t.planOff : t.planOn);
  };

  useEffect(() => {
    ref.current?.focus();
  }, [conv.id, quotes[conv.id]]);
  // "Revise" on a plan card, or anything else that wants the cursor here.
  useEffect(() => {
    const focus = (e: Event) => {
      if ((e as CustomEvent).detail?.id === conv.id) ref.current?.focus();
    };
    window.addEventListener('nw:focus-composer', focus);
    return () => window.removeEventListener('nw:focus-composer', focus);
  }, [conv.id]);
  // Files panel "mention in the message": append the @path at the end and focus.
  useEffect(() => {
    const insert = (e: Event) => {
      const piece = String((e as CustomEvent).detail || '');
      if (!piece) return;
      const cur = textRef.current;
      actions.setDraft(conv.id, cur && !/\s$/.test(cur) ? `${cur} ${piece}` : `${cur}${piece}`);
      ref.current?.focus();
    };
    window.addEventListener('nw:insert-composer', insert);
    return () => window.removeEventListener('nw:insert-composer', insert);
  }, [conv.id, actions]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  // ---------- "@" and "/" menus ----------
  const rawTrigger = detectTrigger(text, caret);
  const triggerKey = rawTrigger ? `${rawTrigger.kind}:${rawTrigger.start}:${rawTrigger.query}` : null;
  const trigger = rawTrigger && triggerKey !== dismissed ? rawTrigger : null;
  const builtins = useMemo<BuiltinCommand[]>(
    () => [
      { name: 'new', description: t.cmdNew, run: () => openHome() },
      { name: 'plan', description: t.cmdPlan, run: () => togglePlan() },
      { name: 'clear', description: t.cmdClear, run: () => actions.resetSession(conv.id), when: Boolean(conv.workspace || hasSession) && !busy },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, conv.id, conv.workspace, hasSession, busy, plan],
  );
  const { items, noFolder, agentCommands } = useSuggestions(conv, trigger, builtins);
  // Claude coding sessions understand /compact themselves.
  const allItems = useMemo<SuggestItem[]>(() => {
    if (trigger?.kind !== 'slash' || !agentCommands?.session || agentCommands.provider !== 'claude' || !'compact'.includes(trigger.query.toLowerCase())) return items;
    const compact: SuggestItem = { key: 'b:compact', group: t.slashBuiltin, label: '/compact', detail: t.cmdCompact, icon: 'builtin', insert: '/compact' };
    const at = items.findIndex((i) => i.group !== t.slashBuiltin);
    return at === -1 ? [...items, compact] : [...items.slice(0, at), compact, ...items.slice(at)];
  }, [items, trigger, agentCommands, t]);
  const menuOpen = Boolean(trigger) && (allItems.length > 0 || noFolder || trigger?.kind === 'slash');
  useEffect(() => setPicked(0), [triggerKey]);

  const syncCaret = () => setCaret(ref.current?.selectionStart ?? text.length);

  const pick = (item: SuggestItem) => {
    if (!trigger) return;
    if (item.run) {
      setText(text.slice(0, trigger.start) + text.slice(trigger.end));
      item.run();
      return;
    }
    const insert = item.insert || '';
    const next = text.slice(0, trigger.start) + insert + text.slice(trigger.end);
    setText(next);
    const pos = trigger.start + insert.length;
    setCaret(pos);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  // ---------- Sending ----------
  const submit = async () => {
    const content = text.trim();
    if (!content || sending || !state.online || content.length > MAX_LEN) return;
    if (files.uploading) {
      actions.toast(t.attachWait, 'error');
      return;
    }
    setSending(true);
    const accepted = await actions.send(conv.id, content, quotes[conv.id] || null, { attachments: files.readyIds, plan });
    if (accepted) {
      setText('');
      files.clear();
      actions.setQuote(conv.id, null);
    }
    setSending(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (menuOpen && allItems.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setPicked((p) => (p + (e.key === 'ArrowDown' ? 1 : allItems.length - 1)) % allItems.length);
        return;
      }
      if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'Tab') {
        e.preventDefault();
        pick(allItems[Math.min(picked, allItems.length - 1)]);
        return;
      }
    }
    if (menuOpen && e.key === 'Escape') {
      e.preventDefault();
      setDismissed(triggerKey);
      return;
    }
    if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      togglePlan();
      return;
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

  // ---------- Attachments: paste and drop ----------
  const onPaste = (e: React.ClipboardEvent) => {
    const pasted = Array.from(e.clipboardData.files || []);
    // A screenshot comes as a file with no text; copied text with an icon keeps pasting as text.
    if (pasted.length && !e.clipboardData.getData('text/plain')) {
      e.preventDefault();
      files.add(pasted);
    }
  };
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types || []).includes('Files');
  const onDragOver = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(true);
  };
  const onDrop = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(false);
    files.add(Array.from(e.dataTransfer.files));
    ref.current?.focus();
  };

  const placeholder = busy
    ? settings['chat.followUp'] === 'steer'
      ? t.composerBusySteer
      : t.composerBusyQueue
    : plan
      ? t.planPlaceholder
      : conv.kind === 'group'
        ? t.composerGroup
        : conv.kind === 'task'
          ? t.composerTask
          : format(t.composerDm, { name: conv.members[0]?.name || conv.name });

  return (
    <div className="composer">
      {menuOpen && trigger && (
        <SuggestMenu
          items={allItems}
          picked={Math.min(picked, Math.max(allItems.length - 1, 0))}
          onPick={pick}
          onHover={setPicked}
          emptyText={noFolder ? t.suggestNoFolder : t.suggestNone}
        />
      )}
      <QuotaBanner conv={conv} />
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
      <div
        className={`composer-box ${busy ? 'is-busy' : ''} ${plan ? 'is-plan' : ''} ${dragging ? 'is-dragging' : ''}`}
        onDragOver={onDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
      >
        {dragging && <div className="composer-drop">{t.attachDrop}</div>}
        <AttachmentTray items={files.items} onRemove={files.remove} />
        <textarea
          ref={ref}
          rows={1}
          value={text}
          aria-label={placeholder}
          placeholder={placeholder}
          maxLength={MAX_LEN}
          readOnly={sending}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
          }}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => {
            if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') syncCaret();
          }}
          onClick={syncCaret}
          onPaste={onPaste}
        />
        <div className="composer-foot">
          <div className="composer-left">
            <button type="button" className="composer-attach" aria-label={t.attachAdd} title={t.attachAdd} onClick={() => fileRef.current?.click()}>
              <Plus size={16} strokeWidth={2} />
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) files.add(Array.from(e.target.files));
                e.target.value = '';
              }}
            />
            <Toolbar conv={conv} />
            <PlanChip on={plan} onToggle={togglePlan} />
          </div>
          <div className="composer-actions">
            {busy && (
              <button type="button" className="send-btn is-stop" onClick={() => actions.stop(conv.id)} aria-label={t.stop} title={`${t.stop} (Esc)`}>
                <Square size={11} strokeWidth={0} fill="currentColor" />
              </button>
            )}
            {(!busy || text.trim()) && (
              <button type="button" className="send-btn" onClick={submit} disabled={!text.trim() || sending || !state.online || files.uploading} aria-label={t.send} title={t.send}>
                <ArrowUp size={16} strokeWidth={2.25} />
              </button>
            )}
          </div>
        </div>
      </div>
      {(text.length > MAX_LEN * 0.8 || !state.online) && (
        <div className="composer-meta">
          <span>{state.online ? '' : t.reconnecting}</span>
          <span>
            {text.length.toLocaleString()} / {MAX_LEN.toLocaleString()}
          </span>
        </div>
      )}
    </div>
  );
}
