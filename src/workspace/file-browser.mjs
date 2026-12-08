/**
 * Files panel: browse a conversation's folder one level at a time and read a file (read-only).
 * Every path is checked to stay inside the folder; binary and very large files are not sent.
 */
import { openSync, readSync, closeSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { isInside } from '../agents/policy.mjs';

const HIDDEN = new Set(['.git', 'node_modules', '__pycache__', '.venv', '.next', '.cache', '.turbo', 'DerivedData']);
const MAX_ENTRIES = 500;
const MAX_READ = 512 * 1024;
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.ico']);

/** Resolves a forward-slash relative path inside `root`, or throws. */
export function safeJoin(root, rel = '') {
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const abs = resolve(root, clean);
  if (!isInside(root, abs)) throw new Error('That path is outside the folder.');
  return abs;
}

/**
 * One directory level: folders first, then files, alphabetical.
 * @returns {{ path: string, entries: Array<{ name: string, path: string, type: 'dir'|'file', size?: number }>, truncated: boolean }}
 */
export function listDir(root, rel = '') {
  const abs = safeJoin(root, rel);
  const base = String(rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  let dirents;
  try {
    dirents = readdirSync(abs, { withFileTypes: true });
  } catch {
    throw new Error('That folder cannot be opened.');
  }
  const entries = [];
  for (const d of dirents) {
    if (HIDDEN.has(d.name)) continue;
    const path = base ? `${base}/${d.name}` : d.name;
    if (d.isDirectory()) entries.push({ name: d.name, path, type: 'dir' });
    else if (d.isFile()) {
      let size = 0;
      try {
        size = statSync(join(abs, d.name)).size;
      } catch {
        // unreadable: still list it
      }
      entries.push({ name: d.name, path, type: 'file', size });
    }
  }
  entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.type === 'dir' ? -1 : 1));
  return { path: base, entries: entries.slice(0, MAX_ENTRIES), truncated: entries.length > MAX_ENTRIES };
}

const looksBinary = (buf) => {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i += 1) if (buf[i] === 0) return true;
  return false;
};

/**
 * @returns {{ path: string, size: number, kind: 'text'|'image'|'binary', text?: string, truncated?: boolean }}
 */
export function readFileForPanel(root, rel) {
  const abs = safeJoin(root, rel);
  let st;
  try {
    st = statSync(abs);
  } catch {
    throw new Error('That file does not exist.');
  }
  if (!st.isFile()) throw new Error('That is not a file.');
  const path = String(rel).replace(/\\/g, '/');
  if (IMAGE_EXT.has(extname(abs).toLowerCase())) return { path, size: st.size, kind: 'image' };
  const fd = openSync(abs, 'r');
  try {
    const buf = Buffer.alloc(Math.min(st.size, MAX_READ));
    readSync(fd, buf, 0, buf.length, 0);
    if (looksBinary(buf)) return { path, size: st.size, kind: 'binary' };
    return { path, size: st.size, kind: 'text', text: buf.toString('utf8'), truncated: st.size > MAX_READ };
  } finally {
    closeSync(fd);
  }
}
