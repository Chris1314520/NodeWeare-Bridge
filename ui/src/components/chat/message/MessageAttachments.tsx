/** What a sent message carried: image thumbnails, file chips and the @files it referenced. */
import React from 'react';
import { AtSign, FileText } from 'lucide-react';
import { api } from '../../../lib/api';
import { format } from '../../../lib/i18n';
import { useStore } from '../../../state/store';
import type { Attachment } from '../../../types';
import { formatBytes } from '../composer/AttachmentTray';

export function MessageAttachments({ items }: { items: Attachment[] }) {
  const { t } = useStore();
  if (!items.length) return null;
  const images = items.filter((a) => a.kind === 'image');
  const others = items.filter((a) => a.kind !== 'image');
  return (
    <div className="msg-atts">
      {images.length > 0 && (
        <div className="msg-images">
          {images.map((a) => (
            <a key={a.id} className="msg-image" href={api.attachmentUrl(a.id)} target="_blank" rel="noreferrer" title={format(t.attachOpen, { name: a.name })}>
              <img src={api.attachmentUrl(a.id)} alt={a.name} loading="lazy" />
            </a>
          ))}
        </div>
      )}
      {others.map((a) => (
        <a key={a.id} className="msg-file" href={api.attachmentUrl(a.id)} download={a.name} title={format(t.attachOpen, { name: a.name })}>
          <FileText size={14} strokeWidth={1.9} />
          <span className="msg-file-name">{a.name}</span>
          <span className="msg-file-size">{formatBytes(a.size)}</span>
        </a>
      ))}
    </div>
  );
}

/** The @files a message referenced (absolute paths, shown by name). */
export function MessageRefs({ refs }: { refs: string[] }) {
  if (!refs.length) return null;
  return (
    <div className="msg-refs">
      {refs.map((p) => (
        <span key={p} className="msg-ref" title={p}>
          <AtSign size={11} strokeWidth={2.2} />
          {p.split(/[\\/]/).pop()}
        </span>
      ))}
    </div>
  );
}
