/**
 * Browser panel: preview a page served on this computer (a dev server started in the terminal).
 * Only local addresses load here; anything else opens in the system browser.
 */
import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe, RotateCw } from 'lucide-react';
import { api } from '../../../lib/api';
import { useHostEvent } from '../../../lib/host-events';
import { useStore } from '../../../state/store';
import type { Conversation } from '../../../types';
import { IconButton } from '../../primitives';

const LOCAL_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{2,5})?(\/.*)?$/i;

export const isLocalUrl = (url: string) => LOCAL_RE.test(url.trim());

function normalise(input: string) {
  const s = input.trim();
  if (!s) return '';
  if (/^\d{2,5}$/.test(s)) return `http://localhost:${s}/`;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?/i.test(s)) return `http://${s}`;
  // The page may only frame localhost / 127.0.0.1 (CSP cannot name [::1]); same machine either way.
  return s.replace(/^(https?:\/\/)\[::1\]/i, '$1localhost');
}

export function BrowserTab({ conv, url, onUrl }: { conv: Conversation; url: string; onUrl: (url: string) => void }) {
  const { t, actions } = useStore();
  const [typed, setTyped] = useState(url);
  const [found, setFound] = useState<string[]>([]);
  const [reloads, setReloads] = useState(0);

  useEffect(() => setTyped(url), [url]);
  useEffect(() => {
    let alive = true;
    api.terminal(conv.id).then((r) => alive && setFound(r.terminal.urls)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [conv.id]);
  useHostEvent(['terminal.url'], (evt) => {
    if (evt.conversationId === conv.id) setFound((f) => (f.includes(String(evt.url)) ? f : [...f, String(evt.url)].slice(-8)));
  });

  const go = (raw: string) => {
    const next = normalise(raw);
    if (!next) return;
    if (!isLocalUrl(next)) {
      actions.toast(t.browserLocalOnly, 'error');
      return;
    }
    onUrl(next);
    setReloads((n) => n + 1);
  };

  return (
    <div className="browser-tab">
      <form
        className="browser-bar"
        onSubmit={(e) => {
          e.preventDefault();
          go(typed);
        }}
      >
        <IconButton label={t.browserReload} disabled={!url} onClick={() => setReloads((n) => n + 1)}>
          <RotateCw size={13} strokeWidth={1.9} />
        </IconButton>
        <input className="input input-sm mono" value={typed} placeholder={t.browserPh} aria-label={t.browserPh} onChange={(e) => setTyped(e.target.value)} />
        <IconButton label={t.browserExternal} disabled={!url} onClick={() => url && window.open(url, '_blank', 'noopener')}>
          <ExternalLink size={13} strokeWidth={1.9} />
        </IconButton>
      </form>
      {url ? (
        <iframe key={`${url}#${reloads}`} className="browser-frame" src={url} title={url} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals" />
      ) : (
        <div className="browser-empty">
          <Globe size={22} strokeWidth={1.5} />
          <p className="hint">{t.browserEmpty}</p>
          {found.length > 0 && (
            <>
              <span className="browser-found-title">{t.browserFound}</span>
              <div className="term-urls">
                {found.map((u) => (
                  <button key={u} type="button" className="term-url mono" onClick={() => go(u)}>
                    <Globe size={12} strokeWidth={1.9} />
                    {u.replace(/^https?:\/\//, '')}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
