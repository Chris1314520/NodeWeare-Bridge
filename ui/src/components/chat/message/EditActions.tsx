/**
 * Under an agent reply: one card per edited file with Undo (Codex's edit cards), and
 * "Go back to before this turn" (a checkpoint taken right before the turn started).
 */
import React, { useState } from 'react';
import { FilePen, History, RotateCcw, Undo2 } from 'lucide-react';
import { api, ApiError } from '../../../lib/api';
import { format } from '../../../lib/i18n';
import { useStore } from '../../../state/store';
import type { ChatMessage, ToolCall } from '../../../types';
import { Button, Dialog } from '../../primitives';

const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p;

/** Undo one edit; asks before throwing away later changes to the same file. */
export async function undoEdit(conversationId: string, tool: ToolCall, t: Record<string, string>, toast: (m: string, kind?: 'error') => void) {
  const name = baseName(tool.file || tool.summary);
  try {
    const r = await api.undoEdit(conversationId, tool.id);
    toast(format(r.action === 'deleted' ? t.editUndoDeleted : t.editUndoDone, { file: name }));
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && window.confirm(t.editUndoConflict)) {
      try {
        const r = await api.undoEdit(conversationId, tool.id, true);
        toast(format(r.action === 'deleted' ? t.editUndoDeleted : t.editUndoDone, { file: name }));
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    } else if (!(err instanceof ApiError && err.status === 409)) {
      toast((err as Error).message, 'error');
    }
  }
}

export function EditCards({ msg }: { msg: ChatMessage }) {
  const { t, actions, state } = useStore();
  const busy = Boolean(state.busy[msg.conversationId]);
  const edits = (msg.meta?.tools || []).filter((x) => x.undoable || x.undone);
  if (!edits.length) return null;
  return (
    <div className="edit-cards" aria-label={format(t.editsTitle, { n: edits.length })}>
      {edits.map((tool) => (
        <div key={tool.id} className={`edit-card ${tool.undone ? 'is-undone' : ''}`}>
          <FilePen size={13} strokeWidth={1.8} />
          <span className="edit-file mono" title={tool.file || tool.summary}>
            {baseName(tool.file || tool.summary)}
          </span>
          {tool.undone ? (
            <span className="tag tag-muted">{t.editUndone}</span>
          ) : (
            <button type="button" className="link link-quiet edit-undo" title={t.editUndoHint} disabled={busy} onClick={() => undoEdit(msg.conversationId, tool, t, actions.toast)}>
              <Undo2 size={12} strokeWidth={2} />
              {t.editUndo}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

type Preview = { path: string; status: 'added' | 'deleted' | 'modified' }[];

export function CheckpointAction({ msg }: { msg: ChatMessage }) {
  const { t, actions, state } = useStore();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [working, setWorking] = useState(false);
  const cp = msg.meta?.checkpoint;
  const busy = Boolean(state.busy[msg.conversationId]);
  if (!cp || msg.status === 'streaming') return null;

  const open = async () => {
    try {
      setPreview((await api.checkpointPreview(msg.conversationId, msg.id)).files);
    } catch (err) {
      actions.toast((err as Error).message, 'error');
    }
  };
  const restore = async () => {
    setWorking(true);
    try {
      const r = await api.restoreCheckpoint(msg.conversationId, msg.id);
      actions.toast(format(t.cpDone, { n: r.files }));
      setPreview(null);
    } catch (err) {
      actions.toast((err as Error).message, 'error');
    }
    setWorking(false);
  };
  const label = { added: t.cpAdded, deleted: t.cpDeleted, modified: t.cpModified };

  return (
    <>
      <div className="cp-row">
        {cp.restoredAt ? (
          <span className="tag tag-muted">
            <History size={11} strokeWidth={2} /> {t.cpRestoredTag}
          </span>
        ) : null}
        <button type="button" className="link link-quiet cp-btn" disabled={busy} onClick={open}>
          <RotateCcw size={12} strokeWidth={2} />
          {t.cpRestore}
        </button>
      </div>
      <Dialog
        open={preview !== null}
        title={t.cpRestoreTitle}
        width={520}
        onClose={() => setPreview(null)}
        footer={
          <>
            <Button onClick={() => setPreview(null)}>{t.cancel}</Button>
            {preview && preview.length > 0 && (
              <Button variant="danger" busy={working} disabled={busy} onClick={restore}>
                {t.cpConfirm}
              </Button>
            )}
          </>
        }
      >
        {preview && preview.length === 0 ? (
          <p className="hint">{t.cpNothing}</p>
        ) : (
          <>
            <p className="hint">{t.cpRestoreBody}</p>
            <ul className="cp-files">
              {(preview || []).slice(0, 60).map((f) => (
                <li key={f.path}>
                  <span className={`change-dot ${f.status === 'added' ? 'deleted' : f.status === 'deleted' ? 'added' : 'modified'}`} />
                  <span className="mono cp-path">{f.path}</span>
                  <span className="cp-what">{label[f.status]}</span>
                </li>
              ))}
              {preview && preview.length > 60 && <li className="hint">… +{preview.length - 60}</li>}
            </ul>
          </>
        )}
      </Dialog>
    </>
  );
}
