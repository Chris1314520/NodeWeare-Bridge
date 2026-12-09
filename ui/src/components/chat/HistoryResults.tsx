import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../../lib/api';
import { findHistoryPage, type HistoryPage } from '../../lib/history';
import type { Dict } from '../../lib/i18n';
import type { ChatMessage } from '../../types';
import { Button } from '../primitives';

// The parent keys this component by conversation + query. Live feed updates do not reset the
// search, and changing the query aborts the old scan. Render at most one page of matches.
export function HistoryResults({ id, query, t, renderRow }: {
  id: string; query: string; t: Dict; renderRow: (msg: ChatMessage) => ReactNode;
}) {
  const [pages, setPages] = useState<HistoryPage[]>([]);
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const current = pages[index];

  useEffect(() => {
    if (current) return;
    const abort = new AbortController();
    const prev = pages[index - 1];
    const timer = setTimeout(async () => {
      try {
        const page = await findHistoryPage((before, signal) => api.history(id, before, query, signal),
          prev?.nextBefore ?? null, abort.signal, pages.flatMap((p) => p.nextBefore ? [p.nextBefore] : []));
        if (abort.signal.aborted) return;
        if (prev && !page.messages.length) {
          // Older rows existed but contained no matches: stay on the last real results page.
          setPages([...pages.slice(0, -1), { ...prev, nextBefore: null }]);
          setIndex(index - 1);
        } else {
          setPages([...pages, page]);
        }
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      }
    }, index === 0 && attempt === 0 ? 220 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [id, query, pages, current, index, attempt]);

  const move = (i: number) => { setFailed(false); setIndex(i); };
  return <>
    <nav className="history-nav" aria-label={t.searchMessages}>
      {index > 0 && <Button size="sm" onClick={() => move(index - 1)}>{t.newerMatches}</Button>}
      {current?.nextBefore && <Button size="sm" onClick={() => move(index + 1)}>{t.olderMatches}</Button>}
      {current && current.messages.length > 0 && <small>{t.pageMatches}: {current.messages.length}</small>}
    </nav>
    {!current ? (failed
      ? <p className="history-failed" role="alert">{t.historyFailed} <Button size="sm" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>{t.historyRetry}</Button></p>
      : <p className="feed-empty" role="status">{t.historyLoading}</p>)
      : current.messages.length ? current.messages.map(renderRow) : <p className="feed-empty">{t.noMatches}</p>}
  </>;
}
