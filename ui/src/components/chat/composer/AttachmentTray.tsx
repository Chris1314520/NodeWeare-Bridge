/** The files waiting to go with the next message, as chips above the input. */
import React from 'react';
import { AlertCircle, FileText, X } from 'lucide-react';
import { format } from '../../../lib/i18n';
import { useStore } from '../../../state/store';
import type { PendingAttachment } from './useAttachments';

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function AttachmentTray({ items, onRemove }: { items: PendingAttachment[]; onRemove: (key: string) => void }) {
  const { t } = useStore();
  if (!items.length) return null;
  return (
    <ul className="att-tray" aria-label={t.attachAdd}>
      {items.map((it) => (
        <li key={it.key} className={`att-chip status-${it.status}`} title={it.status === 'uploading' ? t.attachUploading : it.name}>
          {it.previewUrl ? (
            <img className="att-thumb" src={it.previewUrl} alt="" />
          ) : (
            <span className="att-icon">{it.status === 'error' ? <AlertCircle size={15} strokeWidth={2} /> : <FileText size={15} strokeWidth={1.9} />}</span>
          )}
          <span className="att-text">
            <span className="att-name">{it.name}</span>
            <span className="att-size">{it.status === 'uploading' ? t.attachUploading : formatBytes(it.size)}</span>
          </span>
          {it.status === 'uploading' && <span className="tool-spin att-spin" aria-hidden />}
          <button type="button" className="att-remove" aria-label={format(t.attachRemove, { name: it.name })} onClick={() => onRemove(it.key)}>
            <X size={12} strokeWidth={2.4} />
          </button>
        </li>
      ))}
    </ul>
  );
}
