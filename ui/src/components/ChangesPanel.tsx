/** Review what the agent changed in its workspace, read the diff, and commit to the task branch. */
import React, { useCallback, useEffect, useState } from 'react';
import { GitCommitHorizontal, RefreshCw, X } from 'lucide-react';
import { useStore } from '../state/store';
import { api } from '../lib/api';
import type { ChangedFile, Conversation } from '../types';
import { Button, IconButton } from './primitives';

function DiffView({ text }: { text: string }) {
  return (
    <pre className="diff-view">
      {text.split('\n').map((line, i) => {
        const cls = line.startsWith('+++') || line.startsWith('---') ? 'meta' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : line.startsWith('@@') ? 'hunk' : '';
        return (
          <span key={i} className={cls}>
            {line || ' '}
            {'\n'}
          </span>
        );
      })}
    </pre>
  );
}

export function ChangesPanel({ conv, onClose }: { conv: Conversation; onClose: () => void }) {
  const { state, t, actions } = useStore();
  const [files, setFiles] = useState<ChangedFile[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [diff, setDiff] = useState('');
  const [message, setMessage] = useState('');
  const [committing, setCommitting] = useState(false);
  const busy = Boolean(state.busy[conv.id]);

  const refresh = useCallback(async () => {
    const res = await api.changes(conv.id).catch(() => null);
    setFiles(res?.files || []);
  }, [conv.id]);

  // Refresh when opened and whenever the agent finishes a turn.
  useEffect(() => {
    refresh();
  }, [refresh, busy]);

  useEffect(() => {
    if (!selected) return setDiff('');
    api.diff(conv.id, selected).then((r) => setDiff(r.diff)).catch(() => setDiff(''));
  }, [conv.id, selected, files]);

  const commit = async () => {
    setCommitting(true);
    const res = await actions.commit(conv.id, message.trim());
    setCommitting(false);
    if (res) {
      actions.toast(t.committed.replace('{sha}', res.sha));
      setMessage('');
      setSelected(null);
      refresh();
    }
  };

  const ws = conv.workspace;
  const totals = (files || []).reduce((acc, f) => ({ added: acc.added + f.added, removed: acc.removed + f.removed }), { added: 0, removed: 0 });

  return (
    <aside className="changes-panel" aria-label={t.changes}>
      <header className="changes-head">
        <div>
          <h2>{t.changes}</h2>
          <p className="hint mono">{ws?.branch || ws?.cwd}</p>
        </div>
        <div className="changes-tools">
          <IconButton label={t.rescan} onClick={refresh}>
            <RefreshCw size={14} strokeWidth={1.75} />
          </IconButton>
          <IconButton label={t.cancel} onClick={onClose}>
            <X size={15} strokeWidth={1.75} />
          </IconButton>
        </div>
      </header>

      {files === null ? (
        <p className="hint changes-empty">…</p>
      ) : files.length === 0 ? (
        <p className="hint changes-empty">{ws?.isGit ? t.noChanges : t.notGit}</p>
      ) : (
        <>
          <div className="changes-summary mono">
            {files.length} {t.filesChanged} · <span className="add">+{totals.added}</span> <span className="del">−{totals.removed}</span>
          </div>
          <ul className="changes-list">
            {files.map((f) => (
              <li key={f.path}>
                <button type="button" className={selected === f.path ? 'is-on' : ''} onClick={() => setSelected(selected === f.path ? null : f.path)}>
                  <span className={`change-dot ${f.status}`} />
                  <span className="change-path mono">{f.path}</span>
                  <span className="change-count mono">
                    <span className="add">+{f.added}</span> <span className="del">−{f.removed}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {selected && <DiffView text={diff} />}
          {ws?.isGit && (
            <div className="commit-box">
              <input className="input" placeholder={t.commitPh} value={message} maxLength={200} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && message.trim() && commit()} />
              <Button variant="primary" size="sm" busy={committing} disabled={!message.trim() || busy} onClick={commit}>
                <GitCommitHorizontal size={14} strokeWidth={1.75} />
                {t.commit}
              </Button>
            </div>
          )}
        </>
      )}
    </aside>
  );
}
