/**
 * Terminal panel: this conversation's own shell, running in its folder. A line terminal — type a
 * command, press Enter; output streams in. Up / Down walk through earlier commands.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Globe, Power, Square } from 'lucide-react';
import { api } from '../../../lib/api';
import { format } from '../../../lib/i18n';
import { useHostEvent } from '../../../lib/host-events';
import { useStore } from '../../../state/store';
import type { Conversation, TerminalView } from '../../../types';
import { IconButton } from '../../primitives';

const MAX_SHOWN = 200_000;

export function TerminalTab({ conv, onOpenUrl }: { conv: Conversation; onOpenUrl: (url: string) => void }) {
  const { t, actions } = useStore();
  const [view, setView] = useState<TerminalView | null>(null);
  const [line, setLine] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [cursor, setCursor] = useState(-1);
  const outRef = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  const folder = conv.workspace?.computer ? t.homeComputer : (conv.workspace?.cwd || '').split(/[\\/]/).filter(Boolean).pop() || '';

  useEffect(() => {
    let alive = true;
    api.terminal(conv.id).then((r) => alive && setView(r.terminal)).catch(() => alive && setView({ running: false, output: '', shell: '', urls: [] }));
    return () => {
      alive = false;
    };
  }, [conv.id]);

  useHostEvent(['terminal.output', 'terminal.exit', 'terminal.url'], (evt) => {
    if (evt.conversationId !== conv.id) return;
    setView((v) => {
      const cur = v || { running: true, output: '', shell: '', urls: [] };
      if (evt.type === 'terminal.output') return { ...cur, running: true, output: (cur.output + String(evt.data || '')).slice(-MAX_SHOWN) };
      if (evt.type === 'terminal.exit') return { ...cur, running: false };
      const url = String(evt.url || '');
      return cur.urls.includes(url) ? cur : { ...cur, urls: [...cur.urls, url].slice(-8) };
    });
  });

  useEffect(() => {
    const el = outRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [view?.output]);

  const run = async () => {
    const text = line.trim();
    if (!text) return;
    setLine('');
    setHistory((h) => [...h.filter((x) => x !== text), text].slice(-50));
    setCursor(-1);
    stick.current = true;
    try {
      const r = await api.terminalInput(conv.id, text);
      setView((v) => ({ ...r.terminal, output: v && v.output.length > r.terminal.output.length ? v.output : r.terminal.output }));
    } catch (err) {
      actions.toast((err as Error).message, 'error');
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      run();
    } else if (e.key === 'ArrowUp' && history.length) {
      e.preventDefault();
      const next = cursor === -1 ? history.length - 1 : Math.max(0, cursor - 1);
      setCursor(next);
      setLine(history[next]);
    } else if (e.key === 'ArrowDown' && cursor !== -1) {
      e.preventDefault();
      const next = cursor + 1;
      setCursor(next >= history.length ? -1 : next);
      setLine(next >= history.length ? '' : history[next]);
    } else if (e.key === 'c' && e.ctrlKey && !line) {
      e.preventDefault();
      api.terminalInterrupt(conv.id).catch(() => {});
    }
  };

  return (
    <div className="term-tab">
      <div className="term-bar">
        <span className="term-shell mono">{view?.shell || 'shell'}</span>
        <span className="term-where mono" title={conv.workspace?.cwd}>
          {folder}
        </span>
        <span className={`term-dot ${view?.running ? 'is-on' : ''}`} aria-hidden />
        <IconButton label={t.termStopHint} onClick={() => api.terminalInterrupt(conv.id).then((r) => setView(r.terminal)).catch(() => {})}>
          <Square size={13} strokeWidth={2} />
        </IconButton>
        <IconButton label={t.termClear} onClick={() => api.terminalClear(conv.id).then((r) => setView(r.terminal)).catch(() => {})}>
          <Eraser size={14} strokeWidth={1.8} />
        </IconButton>
        <IconButton label={t.termClose} onClick={() => api.terminalKill(conv.id).then(() => setView({ running: false, output: '', shell: view?.shell || '', urls: [] })).catch(() => {})}>
          <Power size={14} strokeWidth={1.8} />
        </IconButton>
      </div>
      {view && view.urls.length > 0 && (
        <div className="term-urls">
          {view.urls.map((u) => (
            <button key={u} type="button" className="term-url mono" title={t.termOpenUrl} onClick={() => onOpenUrl(u)}>
              <Globe size={12} strokeWidth={1.9} />
              {u.replace(/^https?:\/\//, '')}
            </button>
          ))}
        </div>
      )}
      <pre
        className="term-out mono"
        ref={outRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {view?.output ? view.output : <span className="term-empty">{t.termEmpty}{'\n'}{t.termNote}</span>}
      </pre>
      <div className="term-input">
        <span className="term-prompt mono" aria-hidden>
          ›
        </span>
        <input
          className="mono"
          value={line}
          spellCheck={false}
          autoComplete="off"
          placeholder={format(t.termPlaceholder, { folder })}
          aria-label={format(t.termPlaceholder, { folder })}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={onKey}
        />
      </div>
    </div>
  );
}
