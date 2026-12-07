/**
 * Message composer: auto-growing, Enter to send, keyboard-driven @mention picker,
 * and a send button that becomes Stop while agents are working.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { useStore } from '../state/store';
import type { Conversation } from '../types';
import { AgentMark } from './primitives';
import { format } from '../lib/i18n';

const MENTION_TAIL = /(^|\s)@([\w一-龥.-]*)$/;

export function Composer({ conv }: { conv: Conversation }) {
  const { state, t, actions, drafts } = useStore();
  const text = drafts[conv.id] || '';
  const [sending, setSending] = useState(false);
  const setText = (value: string) => actions.setDraft(conv.id, value);
  const [pick, setPick] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const busy = Boolean(state.busy[conv.id]);

  useEffect(() => {
    ref.current?.focus();
  }, [conv.id]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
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
    if (!content || busy || sending || !state.online || content.length > 8000) return;
    setSending(true);
    const accepted = await actions.send(conv.id, content);
    if (accepted) setText('');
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
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const placeholder = conv.kind === 'group' ? t.composerGroup : conv.kind === 'task' ? t.composerTask : format(t.composerDm, { name: conv.name });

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
      <div className={`composer-box ${busy ? 'is-busy' : ''}`}>
        <textarea ref={ref} rows={1} value={text} aria-label={placeholder} placeholder={placeholder} maxLength={8000} readOnly={sending} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
        {busy ? (
          <button type="button" className="send-btn is-stop" onClick={() => actions.stop(conv.id)} aria-label={t.stop} title={t.stop}>
            <Square size={12} strokeWidth={0} fill="currentColor" />
          </button>
        ) : (
          <button type="button" className="send-btn" onClick={submit} disabled={!text.trim() || sending || !state.online} aria-label={t.send} title={t.send}>
            <ArrowUp size={16} strokeWidth={2.25} />
          </button>
        )}
      </div>
      <div className="composer-meta"><span>{state.online ? t.draftHint : t.reconnecting}</span><span>{text.length.toLocaleString()} / 8,000</span></div>
    </div>
  );
}
