/**
 * Files panel: walk the conversation's folder and read a file (read-only), with one click to
 * mention it in the message being written.
 */
import React, { useEffect, useState } from 'react';
import { ArrowLeft, AtSign, ChevronRight, File, Folder, RefreshCw } from 'lucide-react';
import { api } from '../../../lib/api';
import { format } from '../../../lib/i18n';
import { useHostEvent } from '../../../lib/host-events';
import { useStore } from '../../../state/store';
import type { Conversation, DirEntry, PanelFile } from '../../../types';
import { IconButton } from '../../primitives';
import { formatBytes } from '../composer/AttachmentTray';

/** Asks the open composer to insert text (it listens for this event). */
export function insertIntoComposer(text: string) {
  window.dispatchEvent(new CustomEvent('nw:insert-composer', { detail: text }));
}

function FileView({ conv, file, onBack }: { conv: Conversation; file: PanelFile; onBack: () => void }) {
  const { t } = useStore();
  const lines = file.text ? file.text.replace(/\n$/, '').split('\n') : [];
  return (
    <div className="files-view">
      <div className="files-bar">
        <IconButton label={t.filesBack} onClick={onBack}>
          <ArrowLeft size={14} strokeWidth={1.9} />
        </IconButton>
        <span className="files-path mono" title={file.path}>
          {file.path}
        </span>
        <span className="files-meta">{file.kind === 'text' ? format(t.filesLines, { n: lines.length }) : formatBytes(file.size)}</span>
        <IconButton label={t.filesMention} onClick={() => insertIntoComposer(`@${file.path} `)}>
          <AtSign size={14} strokeWidth={1.9} />
        </IconButton>
      </div>
      {file.kind === 'image' ? (
        <div className="files-image">
          <img src={api.rawFileUrl(conv.id, file.path)} alt={file.path} />
        </div>
      ) : file.kind === 'binary' ? (
        <p className="hint changes-empty">{t.filesBinary}</p>
      ) : (
        <>
          {file.truncated && <p className="hint files-note">{t.filesTooBig}</p>}
          <div className="code-view mono">
            {lines.map((l, i) => (
              <div key={i} className="code-line">
                <span className="code-no">{i + 1}</span>
                <span className="code-text">{l || ' '}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function FilesTab({ conv }: { conv: Conversation }) {
  const { t, actions } = useStore();
  const [path, setPath] = useState('');
  const [entries, setEntries] = useState<DirEntry[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [file, setFile] = useState<PanelFile | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    setEntries(null);
    api
      .tree(conv.id, path)
      .then((r) => {
        if (!alive) return;
        setEntries(r.entries);
        setTruncated(r.truncated);
      })
      .catch((err) => {
        if (!alive) return;
        setEntries([]);
        actions.toast((err as Error).message, 'error');
      });
    return () => {
      alive = false;
    };
  }, [conv.id, path, version]);

  useHostEvent(['workspace.changed'], (evt) => evt.conversationId === conv.id && setVersion((v) => v + 1));

  const open = async (entry: DirEntry) => {
    if (entry.type === 'dir') {
      setPath(entry.path);
      return;
    }
    try {
      setFile((await api.readFile(conv.id, entry.path)).file);
    } catch (err) {
      actions.toast((err as Error).message, 'error');
    }
  };

  if (file) return <FileView conv={conv} file={file} onBack={() => setFile(null)} />;

  const crumbs = path ? path.split('/') : [];
  const root = conv.workspace?.computer ? t.homeComputer : (conv.workspace?.cwd || '').split(/[\\/]/).filter(Boolean).pop() || t.filesRoot;
  return (
    <div className="files-tab">
      <div className="files-bar">
        <nav className="files-crumbs" aria-label={t.panelFiles}>
          <button type="button" className="link link-quiet" onClick={() => setPath('')}>
            {root}
          </button>
          {crumbs.map((c, i) => (
            <React.Fragment key={i}>
              <ChevronRight size={12} strokeWidth={1.9} />
              <button type="button" className="link link-quiet" onClick={() => setPath(crumbs.slice(0, i + 1).join('/'))}>
                {c}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <IconButton label={t.rescan} onClick={() => setVersion((v) => v + 1)}>
          <RefreshCw size={13} strokeWidth={1.8} />
        </IconButton>
      </div>
      {entries === null ? (
        <p className="hint changes-empty">…</p>
      ) : entries.length === 0 ? (
        <p className="hint changes-empty">{t.filesEmpty}</p>
      ) : (
        <ul className="files-list">
          {entries.map((e) => (
            <li key={e.path}>
              <button type="button" className="files-row" onClick={() => open(e)}>
                {e.type === 'dir' ? <Folder size={14} strokeWidth={1.8} className="files-dir" /> : <File size={14} strokeWidth={1.7} />}
                <span className="files-name">{e.name}</span>
                {e.type === 'file' && e.size !== undefined && <span className="files-size">{formatBytes(e.size)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {truncated && <p className="hint files-note">{t.filesTruncated}</p>}
    </div>
  );
}
