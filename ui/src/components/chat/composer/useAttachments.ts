/**
 * Files waiting to go with the next message: added with the + button, pasted (screenshots) or dropped.
 * Each uploads right away so sending is instant; images keep a local preview until removed.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api';
import { format } from '../../../lib/i18n';
import { useStore } from '../../../state/store';
import type { Attachment } from '../../../types';

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_FILES = 10;

export interface PendingAttachment {
  key: string;
  name: string;
  size: number;
  mime: string;
  kind: Attachment['kind'];
  previewUrl: string | null;
  status: 'uploading' | 'ready' | 'error';
  id?: string;
}

const IMAGE_MIME = /^image\/(png|jpeg|gif|webp)$/;

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

/** A pasted screenshot arrives as "image.png"; give it a name worth reading. */
function nameOf(file: File) {
  if (file.name && file.name !== 'image.png') return file.name;
  const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  return `screenshot-${stamp}.${ext}`;
}

export function useAttachments(conversationId: string) {
  const { t, actions } = useStore();
  const [items, setItems] = useState<PendingAttachment[]>([]);
  const itemsRef = useRef(items);
  // Keep event handlers and upload callbacks in sync even before React renders.
  const updateItems = useCallback((update: (list: PendingAttachment[]) => PendingAttachment[]) => {
    const next = update(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
  }, []);

  // Previews are object URLs: free them when the composer goes away.
  useEffect(
    () => () => {
      for (const it of itemsRef.current) if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
    },
    [],
  );

  const patch = (key: string, next: Partial<PendingAttachment>) => updateItems((list) => list.map((it) => (it.key === key ? { ...it, ...next } : it)));

  const add = useCallback(
    (files: Iterable<File>) => {
      const room = MAX_FILES - itemsRef.current.length;
      const list = Array.from(files);
      if (list.length > room) actions.toast(t.attachTooMany, 'error');
      for (const file of list.slice(0, Math.max(0, room))) {
        if (file.size > MAX_FILE_BYTES) {
          actions.toast(format(t.attachTooBig, { name: file.name }), 'error');
          continue;
        }
        const name = nameOf(file);
        const image = IMAGE_MIME.test(file.type);
        const item: PendingAttachment = {
          key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name,
          size: file.size,
          mime: file.type || 'application/octet-stream',
          kind: image ? 'image' : 'file',
          previewUrl: image ? URL.createObjectURL(file) : null,
          status: 'uploading',
        };
        updateItems((cur) => [...cur, item]);
        const stillAttached = () => itemsRef.current.some((it) => it.key === item.key);
        readBase64(file)
          .then(async (data) => {
            if (!stillAttached()) return;
            const { attachment } = await api.uploadAttachment(conversationId, { name, mime: item.mime, data });
            if (!stillAttached()) {
              // The chip was removed while the request was on the wire. It never belonged to a message.
              await api.deleteAttachment(attachment.id).catch(() => {});
              return;
            }
            patch(item.key, { status: 'ready', id: attachment.id, kind: attachment.kind });
          })
          .catch((err) => {
            if (!stillAttached()) return;
            patch(item.key, { status: 'error' });
            actions.toast(format(t.attachFailed, { name, error: err?.message || String(err) }), 'error');
          });
      }
    },
    [conversationId, actions, t, updateItems],
  );

  const remove = useCallback((key: string) => {
    const it = itemsRef.current.find((x) => x.key === key);
    if (!it) return;
    if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
    if (it.id) api.deleteAttachment(it.id).catch(() => {});
    updateItems((list) => list.filter((x) => x.key !== key));
  }, [updateItems]);

  /** After sending: the files now belong to the message, so only the previews are dropped. */
  const clear = useCallback(() => {
    for (const it of itemsRef.current) if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
    updateItems(() => []);
  }, [updateItems]);

  return {
    items,
    add,
    remove,
    clear,
    uploading: items.some((it) => it.status === 'uploading'),
    readyIds: items.filter((it) => it.status === 'ready' && it.id).map((it) => it.id!),
  };
}
