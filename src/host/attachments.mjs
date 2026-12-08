/**
 * Files the user attaches in the composer (pasted screenshots, dropped files, the + button).
 * Uploaded before sending, kept under <data dir>/attachments/<id>/, and handed to agents as paths
 * (coding sessions) or pasted text (chat-only agents) — see agents/message-parts.mjs.
 * Local only: nothing here is reachable from the phone or other computers.
 */
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;

const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const TEXT_EXT = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.csv', '.tsv', '.log', '.xml', '.yaml', '.yml', '.toml', '.ini', '.cfg',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp',
  '.cs', '.php', '.sh', '.ps1', '.bat', '.sql', '.html', '.css', '.scss', '.vue', '.svelte', '.tex', '.r', '.lua',
]);
const ID_RE = /^att_[a-f0-9]{16}$/;

/** What kind of file this is for agents: images can be looked at, text can be pasted in. */
export function attachmentKind(name, mime) {
  if (IMAGE_MIME.has(mime)) return 'image';
  if (String(mime).startsWith('text/') || TEXT_EXT.has(extname(name).toLowerCase())) return 'text';
  return 'file';
}

/** A file name that is safe on every OS and still recognisable. */
export function safeFileName(name) {
  const base = String(name || 'file').split(/[\\/]/).pop() || 'file';
  const cleaned = base.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').trim().slice(0, 120);
  return cleaned || 'file';
}

export class AttachmentStore {
  /** @param {string} dir  <data dir>/attachments */
  constructor(dir) {
    this.dir = dir;
  }

  /**
   * @param {{ conversationId: string, name: string, mime?: string, data: string }} input  data = base64
   * @returns {{ id: string, name: string, mime: string, size: number, kind: string, path: string, conversationId: string, createdAt: number }}
   */
  save({ conversationId, name, mime = 'application/octet-stream', data }) {
    if (!conversationId) throw new Error('conversationId is required.');
    const buf = Buffer.from(String(data || ''), 'base64');
    if (!buf.length) throw new Error('The file is empty.');
    if (buf.length > MAX_ATTACHMENT_BYTES) throw new Error(`Files must be under ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`);
    const id = `att_${crypto.randomBytes(8).toString('hex')}`;
    const fileName = safeFileName(name);
    const folder = join(this.dir, id);
    mkdirSync(folder, { recursive: true });
    const path = join(folder, fileName);
    writeFileSync(path, buf);
    const cleanMime = String(mime || '').slice(0, 100) || 'application/octet-stream';
    const meta = { id, name: fileName, mime: cleanMime, size: buf.length, kind: attachmentKind(fileName, cleanMime), path, conversationId: String(conversationId), createdAt: Date.now() };
    writeFileSync(join(folder, 'meta.json'), JSON.stringify(meta));
    return meta;
  }

  get(id) {
    if (!ID_RE.test(String(id))) return null;
    try {
      const meta = JSON.parse(readFileSync(join(this.dir, id, 'meta.json'), 'utf8'));
      return existsSync(meta.path) ? meta : null;
    } catch {
      return null;
    }
  }

  /** Attachments for one message: each must exist and belong to this conversation. */
  resolve(conversationId, ids = []) {
    if (!Array.isArray(ids) || !ids.length) return [];
    if (ids.length > MAX_ATTACHMENTS_PER_MESSAGE) throw new Error(`At most ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`);
    return ids.map((id) => {
      const meta = this.get(id);
      if (!meta || meta.conversationId !== conversationId) throw new Error('An attachment is missing. Attach it again.');
      const { conversationId: _c, createdAt: _t, ...pub } = meta;
      return pub;
    });
  }

  remove(id) {
    if (ID_RE.test(String(id))) rmSync(join(this.dir, id), { recursive: true, force: true });
  }

  /** Drops every file attached in a deleted conversation. */
  removeForConversation(conversationId) {
    if (!existsSync(this.dir)) return 0;
    let removed = 0;
    for (const id of readdirSync(this.dir)) {
      const meta = this.get(id);
      if (meta?.conversationId === conversationId) {
        this.remove(id);
        removed += 1;
      }
    }
    return removed;
  }

  /** Size on disk, for the about page. */
  usage() {
    if (!existsSync(this.dir)) return { files: 0, bytes: 0 };
    let files = 0;
    let bytes = 0;
    for (const id of readdirSync(this.dir)) {
      const meta = this.get(id);
      if (!meta) continue;
      files += 1;
      bytes += statSync(meta.path).size;
    }
    return { files, bytes };
  }
}
