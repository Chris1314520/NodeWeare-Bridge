/**
 * Edit journal: lets the user undo one agent edit (Codex / Claude Code "undo this edit").
 *
 * Right before an edit tool runs, the file's current bytes are saved; right after it finishes, a hash
 * of the result is saved. Undo puts the old bytes back (or deletes a file the edit created) — but only
 * while the file still is exactly what that edit left, so a later edit is never silently thrown away.
 * Journals live in <dataDir>/edits/<conversation>/ and go when the conversation is deleted.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const MAX_FILE = 2 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const hashOf = (buf) => createHash('sha256').update(buf).digest('hex');

function current(path) {
  try {
    if (!statSync(path).isFile()) return { exists: false };
    return { exists: true, bytes: readFileSync(path) };
  } catch {
    return { exists: false };
  }
}

export class EditJournal {
  constructor(dir) {
    this.dir = dir;
  }

  _file(conversationId, toolId) {
    if (!ID_RE.test(conversationId) || !ID_RE.test(toolId)) return null;
    return join(this.dir, conversationId, `${toolId}.json`);
  }

  /** Records a file as it is right before an edit. Too-large files are simply not undoable. */
  before(conversationId, toolId, path) {
    const file = this._file(conversationId, toolId);
    if (!file || !path) return false;
    const now = current(path);
    if (now.exists && now.bytes.length > MAX_FILE) return false;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ path, existed: now.exists, before: now.exists ? now.bytes.toString('base64') : null, afterHash: null, undone: false }));
    return true;
  }

  /** Records what the edit left behind. Returns whether the edit can be undone. */
  after(conversationId, toolId) {
    const entry = this.get(conversationId, toolId);
    if (!entry) return false;
    const now = current(entry.path);
    entry.afterHash = now.exists ? hashOf(now.bytes) : 'missing';
    writeFileSync(this._file(conversationId, toolId), JSON.stringify(entry));
    return true;
  }

  get(conversationId, toolId) {
    const file = this._file(conversationId, toolId);
    if (!file || !existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  }

  /**
   * Puts the file back. Throws a `conflict` error when the file changed after this edit (unless forced).
   * @returns {{ path: string, action: 'restored'|'deleted' }}
   */
  undo(conversationId, toolId, { force = false } = {}) {
    const entry = this.get(conversationId, toolId);
    if (!entry || !entry.afterHash) throw Object.assign(new Error('This edit cannot be undone.'), { code: 'missing' });
    if (entry.undone) throw Object.assign(new Error('This edit was already undone.'), { code: 'done' });
    const now = current(entry.path);
    const nowHash = now.exists ? hashOf(now.bytes) : 'missing';
    if (nowHash !== entry.afterHash && !force) {
      throw Object.assign(new Error('The file changed after this edit; undoing would throw that away.'), { code: 'conflict' });
    }
    let action;
    if (entry.existed) {
      mkdirSync(dirname(entry.path), { recursive: true });
      writeFileSync(entry.path, Buffer.from(entry.before, 'base64'));
      action = 'restored';
    } else {
      if (now.exists) unlinkSync(entry.path);
      action = 'deleted';
    }
    entry.undone = true;
    writeFileSync(this._file(conversationId, toolId), JSON.stringify(entry));
    return { path: entry.path, action };
  }

  removeForConversation(conversationId) {
    if (!ID_RE.test(conversationId)) return;
    rmSync(join(this.dir, conversationId), { recursive: true, force: true });
  }
}

/** The file an edit tool is about to change (Claude Edit / Write / MultiEdit / NotebookEdit). */
export function editTarget(toolName, input = {}) {
  if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(toolName)) return null;
  return input.file_path || input.notebook_path || null;
}
