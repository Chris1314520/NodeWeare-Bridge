/**
 * What the agent changed in its workspace: per-file diffs (stacked or split, per Settings → Diffs),
 * expandable file by file, and a one-line commit to the task branch.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, GitCommitHorizontal, RefreshCw } from 'lucide-react';
import { useStore } from '../../state/store';
import { api } from '../../lib/api';
import type { ChangedFile, Conversation } from '../../types';
import { Button, IconButton } from '../primitives';
import { DiffView } from './DiffView';
import { GitBar } from './panels/GitBar';
import { useHostEvent } from '../../lib/host-events';

/** Expanding every file at once would fetch every diff; past this many, files start collapsed. */
const AUTO_EXPAND_LIMIT = 8;

function FileDiff({ conv, file, open, onToggle, layout, version }: { conv: Conversation; file: ChangedFile; open: boolean; onToggle: () => void; layout: 'stacked' | 'split'; version: number }) {
  const [diff, setDiff] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .diff(conv.id, file.path)
      .then((r) => alive && setDiff(r.diff))
      .catch(() => alive && setDiff(''));
    return () => {
      alive = false;
    };
  }, [open, conv.id, file.path, version]);
  return (
    <li className={`file-diff ${open ? 'is-open' : ''}`}>
      <button type="button" className="file-diff-head" aria-expanded={open} onClick={onToggle}>
        <ChevronRight size={13} strokeWidth={2} className="file-caret" />
        <span className={`change-dot ${file.status}`} />
        <span className="change-path mono" title={file.path}>
          {file.path}
        </span>
        <span className="change-count mono">
          <span className="add">+{file.added}</span> <span className="del">−{file.removed}</span>
        </span>
      </button>
      {open && (diff === null ? <p className="hint diff-empty">…</p> : <DiffView diff={diff} layout={layout} />)}
    </li>
  );
}

export function ChangesTab({ conv }: { conv: Conversation }) {
  const { state, t, actions, settings } = useStore();
  const [files, setFiles] = useState<ChangedFile[] | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState('');
  const [committing, setCommitting] = useState(false);
  const busy = Boolean(state.busy[conv.id]);
  const layout = settings['diff.layout'];

  const refresh = useCallback(async () => {
    const res = await api.changes(conv.id).catch(() => null);
    const list = res?.files || [];
    setFiles(list);
    setVersion((v) => v + 1);
    setOpen((prev) => {
      const expand = !settings['diff.collapseFiles'] && list.length <= AUTO_EXPAND_LIMIT;
      return Object.fromEntries(list.map((f) => [f.path, prev[f.path] ?? expand]));
    });
  }, [conv.id, settings]);

  // Refresh when opened, when the agent finishes a turn, and when diff settings change.
  useEffect(() => {
    refresh();
  }, [refresh, busy, settings['diff.ignoreWhitespace']]);

  useHostEvent(['workspace.changed'], (evt) => evt.conversationId === conv.id && refresh());

  const commit = async () => {
    setCommitting(true);
    const res = await actions.commit(conv.id, message.trim());
    setCommitting(false);
    if (res) {
      actions.toast(t.committed.replace('{sha}', res.sha));
      setMessage('');
      refresh();
    }
  };

  const ws = conv.workspace;
  const totals = (files || []).reduce((acc, f) => ({ added: acc.added + f.added, removed: acc.removed + f.removed }), { added: 0, removed: 0 });
  const allOpen = Boolean(files?.length) && files!.every((f) => open[f.path]);

  return (
    <div className="changes-tab">
      {ws?.isGit && <GitBar conv={conv} busy={busy} />}
      <div className="changes-bar">
        <span className="mono changes-where" title={ws?.cwd}>
          {ws?.branch || ws?.cwd}
        </span>
        {files && files.length > 0 && (
          <span className="changes-summary mono">
            {files.length} {files.length === 1 ? t.fileChanged : t.filesChanged} · <span className="add">+{totals.added}</span> <span className="del">−{totals.removed}</span>
          </span>
        )}
        {files && files.length > 0 && (
          <button type="button" className="link link-quiet" onClick={() => setOpen(Object.fromEntries(files.map((f) => [f.path, !allOpen])))}>
            {allOpen ? t.collapseDiff : t.expandDiff}
          </button>
        )}
        <IconButton label={t.rescan} onClick={refresh}>
          <RefreshCw size={14} strokeWidth={1.75} />
        </IconButton>
      </div>

      {files === null ? (
        <p className="hint changes-empty">…</p>
      ) : files.length === 0 ? (
        <p className="hint changes-empty">{ws?.isGit ? t.noChanges : t.notGit}</p>
      ) : (
        <ul className="file-diffs">
          {files.map((f) => (
            <FileDiff key={f.path} conv={conv} file={f} layout={layout} version={version} open={Boolean(open[f.path])} onToggle={() => setOpen((o) => ({ ...o, [f.path]: !o[f.path] }))} />
          ))}
        </ul>
      )}

      {ws?.isGit && files && files.length > 0 && (
        <div className="commit-box">
          <input
            className="input"
            placeholder={t.commitPh}
            value={message}
            maxLength={200}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && message.trim() && !busy && commit()}
          />
          <Button variant="primary" size="sm" busy={committing} disabled={!message.trim() || busy} onClick={commit}>
            <GitCommitHorizontal size={14} strokeWidth={1.75} />
            {t.commit}
          </Button>
        </div>
      )}
    </div>
  );
}
