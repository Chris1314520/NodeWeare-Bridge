/**
 * Workspaces for agent conversations (the Orca / T3 Code model):
 *   - a conversation runs in a folder on this computer;
 *   - if that folder is a git repo, it can instead get its own worktree on a fresh branch, so several
 *     agents can change code in parallel without stepping on each other or on the user's checkout;
 *   - changes are reviewed as a file list + diff and committed to that branch with one action.
 * Worktrees live under the NodeWeare data dir, never inside the user's repository.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { getDataDir } from '../config.mjs';
import { isInside } from '../agents/policy.mjs';

const GIT_TIMEOUT_MS = 20_000;
const MAX_DIFF_BYTES = 200_000;

function git(args, cwd, { timeout = GIT_TIMEOUT_MS } = {}) {
  return new Promise((resolveGit, rejectGit) => {
    execFile('git', args, { cwd, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return rejectGit(new Error((stderr || err.message).trim().split('\n').slice(-2).join(' ')));
      resolveGit(stdout);
    });
  });
}

/** What is this folder? Used to validate a chosen workspace and offer isolation. */
export async function inspectFolder(dir) {
  const path = resolve(String(dir || ''));
  if (!dir || !existsSync(path) || !statSync(path).isDirectory()) return { path, exists: false, isGit: false };
  try {
    const root = (await git(['rev-parse', '--show-toplevel'], path)).trim();
    const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], path).catch(() => '')).trim();
    const hasCommits = await git(['rev-parse', '--verify', 'HEAD'], path).then(() => true, () => false);
    return { path, exists: true, isGit: true, repoRoot: resolve(root), branch, hasCommits };
  } catch {
    return { path, exists: true, isGit: false };
  }
}

/** Creates an isolated worktree on a new branch from the repo's current HEAD. */
export async function createWorktree({ repoRoot, label }) {
  const info = await inspectFolder(repoRoot);
  if (!info.isGit) throw new Error('This folder is not a git repository.');
  if (!info.hasCommits) throw new Error('The repository has no commits yet; make one commit before isolating tasks.');
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const slug = String(label || 'task').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'task';
  const branch = `nodeweare/${slug}-${id}`;
  const parent = join(getDataDir(), 'worktrees');
  mkdirSync(parent, { recursive: true });
  const path = join(parent, `${basename(info.repoRoot)}-${id}`);
  await git(['worktree', 'add', '-b', branch, path, 'HEAD'], info.repoRoot);
  return { path, branch, repoRoot: info.repoRoot, baseBranch: info.branch };
}

/** Removes a worktree only when it has no uncommitted work; the branch is always kept. */
export async function removeWorktreeIfClean({ repoRoot, path }) {
  if (!path || !existsSync(path)) return { removed: true };
  const dirty = (await git(['status', '--porcelain'], path).catch(() => 'unknown')).trim();
  if (dirty) return { removed: false, reason: 'uncommitted changes kept on disk' };
  await git(['worktree', 'remove', path], repoRoot).catch(() => {});
  return { removed: !existsSync(path) };
}

function parsePorcelain(text) {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const code = line.slice(0, 2);
      let file = line.slice(3);
      if (file.includes(' -> ')) file = file.split(' -> ').pop();
      file = file.replace(/^"|"$/g, '');
      const status = code === '??' ? 'added' : code.includes('D') ? 'deleted' : code.includes('A') ? 'added' : code.includes('R') ? 'renamed' : 'modified';
      return { path: file, status };
    });
}

/** Changed files in a workspace relative to HEAD (including untracked files), with line counts. */
export async function listChanges(dir) {
  const info = await inspectFolder(dir);
  if (!info.isGit) return { isGit: false, files: [] };
  const [porcelain, numstat] = await Promise.all([
    git(['status', '--porcelain=v1', '-uall'], dir),
    info.hasCommits ? git(['diff', '--numstat', 'HEAD'], dir).catch(() => '') : Promise.resolve(''),
  ]);
  const counts = new Map();
  for (const line of numstat.split('\n').filter(Boolean)) {
    const [added, removed, file] = line.split('\t');
    counts.set(file, { added: Number(added) || 0, removed: Number(removed) || 0 });
  }
  const files = parsePorcelain(porcelain).map((f) => {
    if (counts.has(f.path)) return { ...f, ...counts.get(f.path) };
    if (f.status === 'added') {
      try {
        const lines = readFileSync(join(dir, f.path), 'utf8').split('\n').length;
        return { ...f, added: lines, removed: 0 };
      } catch {
        return { ...f, added: 0, removed: 0 };
      }
    }
    return { ...f, added: 0, removed: 0 };
  });
  return { isGit: true, branch: info.branch, files };
}

/** Unified diff for one file (untracked files are shown as fully added). */
export async function fileDiff(dir, file) {
  const target = resolve(dir, file);
  if (!isInside(dir, target)) throw new Error('Path escapes the workspace.');
  let diff = await git(['diff', 'HEAD', '--', file], dir).catch(() => '');
  if (!diff && existsSync(target)) {
    const body = readFileSync(target, 'utf8');
    diff = `--- /dev/null\n+++ b/${file}\n${body.split('\n').map((l) => `+${l}`).join('\n')}`;
  }
  return diff.length > MAX_DIFF_BYTES ? `${diff.slice(0, MAX_DIFF_BYTES)}\n… diff truncated` : diff;
}

/** Commits everything in the workspace to its current branch. */
export async function commitAll(dir, message) {
  const msg = String(message || '').trim();
  if (!msg) throw new Error('Commit message is required.');
  await git(['add', '-A'], dir);
  const staged = (await git(['diff', '--cached', '--name-only'], dir)).trim();
  if (!staged) throw new Error('Nothing to commit.');
  await git(['commit', '-m', msg.slice(0, 2000)], dir);
  const sha = (await git(['rev-parse', '--short', 'HEAD'], dir)).trim();
  return { sha, files: staged.split('\n').length };
}
