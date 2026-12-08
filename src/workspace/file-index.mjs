/**
 * @file mentions: find files in a conversation's project folder as the user types "@log",
 * and turn "@src/login.ts" tokens in a sent message into absolute paths for the agent.
 * The walk skips dependency / build folders and is cached briefly per folder.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.venv', 'venv', '__pycache__', 'target',
  '.idea', '.vscode', 'coverage', 'web-dist', '.cache', '.turbo', '.gradle', 'Pods', 'DerivedData', '.pytest_cache',
]);
const MAX_FILES = 20_000;
const CACHE_MS = 20_000;
const cache = new Map(); // root -> { at, files }

/** Every file under `root` as forward-slash relative paths (capped, cached). */
export function listFiles(root) {
  const key = resolve(root);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.files;
  const files = [];
  const queue = [''];
  while (queue.length && files.length < MAX_FILES) {
    const dir = queue.shift();
    let entries;
    try {
      entries = readdirSync(join(key, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.name === '.git') continue; // a worktree's .git is a file, not a folder
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) queue.push(rel);
      } else if (e.isFile()) {
        files.push(rel);
        if (files.length >= MAX_FILES) break;
      }
    }
  }
  cache.set(key, { at: Date.now(), files });
  return files;
}

/** Best matches for what the user typed after "@": name starts > name contains > path contains. */
export function searchFiles(root, query = '', limit = 30) {
  const q = String(query).trim().toLowerCase().replace(/\\/g, '/');
  const files = listFiles(root);
  if (!q) return files.filter((f) => !f.includes('/')).slice(0, limit);
  const scored = [];
  for (const f of files) {
    const lower = f.toLowerCase();
    const name = lower.slice(lower.lastIndexOf('/') + 1);
    let score = -1;
    if (name.startsWith(q)) score = 0;
    else if (name.includes(q)) score = 1;
    else if (lower.includes(q)) score = 2;
    if (score >= 0) scored.push([score, f.length, f]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
  return scored.slice(0, limit).map((s) => s[2]);
}

/**
 * "@path" tokens in a message that name a real file inside `root`.
 * @returns {string[]} absolute paths, de-duplicated, at most 20
 */
export function resolveFileRefs(root, content) {
  if (!root || !existsSync(root)) return [];
  const base = resolve(root);
  const out = new Set();
  // Full-width punctuation ends a path: "看看 @a.ts，然后" names a.ts.
  for (const m of String(content).matchAll(/(?:^|\s)@([^\s@，。；：！？、（）「」]+)/g)) {
    const token = m[1].replace(/[,.;:!?，。；：！？)）]+$/, '');
    if (!token || isAbsolute(token)) continue;
    const abs = resolve(base, token);
    const rel = relative(base, abs);
    if (rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) continue;
    try {
      if (statSync(abs).isFile()) out.add(abs);
    } catch {
      // not a file: an @mention of an agent, or a typo
    }
    if (out.size >= 20) break;
  }
  return [...out];
}
