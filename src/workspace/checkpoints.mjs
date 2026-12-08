/**
 * Checkpoints: "go back to how the code was before this turn".
 *
 * Before an agent turn in a git workspace, the whole working tree (tracked + untracked, minus ignored
 * files) is snapshotted into a commit object through a private index file — the user's own index,
 * branch and stash are never touched. The commit is kept alive by a ref under refs/nodeweare/.
 *
 * Restoring writes every file of the snapshot back and deletes files that were created after it.
 * Ignored files (node_modules, build output, .env …) are left alone either way.
 */
import { randomBytes } from 'node:crypto';
import { rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isInside } from '../agents/policy.mjs';
import { inspectFolder, runGit } from './git-workspace.mjs';

const REF_PREFIX = 'refs/nodeweare/checkpoints/';
const KEEP = 200;
const SHA_RE = /^[0-9a-f]{40}$/;
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/**
 * Snapshots must be byte-exact: no CRLF conversion (Git for Windows turns core.autocrlf on), no
 * .gitattributes eol/filters. Otherwise restoring would rewrite the user's line endings.
 * --attr-source needs git 2.42+; older git falls back to just switching autocrlf off.
 */
const RAW = ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'core.eol=lf'];
let attrSource = true;
async function rawGit(args, dir, opts) {
  if (attrSource) {
    try {
      return await runGit([...RAW, `--attr-source=${EMPTY_TREE}`, ...args], dir, opts);
    } catch (err) {
      if (!/attr-source|unknown option/i.test(String(err?.message))) throw err;
      attrSource = false;
    }
  }
  return runGit([...RAW, ...args], dir, opts);
}

/** Snapshot of the working tree as a tree object, built in a throwaway index. */
async function snapshotTree(dir) {
  const index = join(tmpdir(), `nw-index-${randomBytes(6).toString('hex')}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await rawGit(['read-tree', 'HEAD'], dir, { env }).catch(() => rawGit(['read-tree', '--empty'], dir, { env }));
    await rawGit(['add', '-A', '--', '.'], dir, { env, timeout: 60_000 });
    return (await rawGit(['write-tree'], dir, { env })).trim();
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
}

async function prune(dir) {
  const refs = (await runGit(['for-each-ref', '--sort=-creatordate', '--format=%(refname)', REF_PREFIX], dir).catch(() => ''))
    .split('\n')
    .filter(Boolean);
  for (const ref of refs.slice(KEEP)) await runGit(['update-ref', '-d', ref], dir).catch(() => {});
}

/**
 * @returns {Promise<{ sha: string, at: number } | null>} null when the folder is not a git repository
 */
export async function createCheckpoint(dir, label = 'turn') {
  const info = await inspectFolder(dir);
  if (!info.isGit) return null;
  const tree = await snapshotTree(dir);
  const parent = info.hasCommits ? ['-p', 'HEAD'] : [];
  const msg = `NodeWeare checkpoint: ${String(label).slice(0, 80)}`;
  const sha = (await runGit(['commit-tree', tree, ...parent, '-m', msg], dir, { env: identityEnv() })).trim();
  const at = Date.now();
  await runGit(['update-ref', `${REF_PREFIX}${at}-${sha.slice(0, 8)}`, sha], dir);
  prune(dir).catch(() => {});
  return { sha, at };
}

/** commit-tree needs an identity even when the user never configured one. */
function identityEnv() {
  return {
    GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || 'NodeWeare',
    GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || 'checkpoint@nodeweare.local',
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || 'NodeWeare',
    GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || 'checkpoint@nodeweare.local',
  };
}

/** Files that differ between the checkpoint and now (what restoring would change). */
export async function checkpointChanges(dir, sha) {
  if (!SHA_RE.test(String(sha))) throw new Error('Unknown checkpoint.');
  const now = await snapshotTree(dir);
  const out = await rawGit(['diff', '--name-status', '--no-renames', sha, now], dir);
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [code, ...rest] = line.split('\t');
      return { path: rest.join('\t'), status: code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified' };
    });
}

/**
 * Puts the working tree back to the checkpoint. Files added since are deleted; files changed or
 * deleted since are written back. Returns what happened.
 */
export async function restoreCheckpoint(dir, sha) {
  if (!SHA_RE.test(String(sha))) throw new Error('Unknown checkpoint.');
  await runGit(['cat-file', '-e', `${sha}^{commit}`], dir).catch(() => {
    throw new Error('That checkpoint is gone (the repository was cleaned).');
  });
  const changes = await checkpointChanges(dir, sha);
  // "added" relative to the checkpoint = created after it: remove them.
  let removed = 0;
  for (const c of changes.filter((x) => x.status === 'added')) {
    const target = join(dir, c.path);
    if (!isInside(dir, target)) continue;
    try {
      unlinkSync(target);
      removed += 1;
    } catch {
      // already gone
    }
  }
  const index = join(tmpdir(), `nw-index-${randomBytes(6).toString('hex')}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await rawGit(['read-tree', sha], dir, { env });
    await rawGit(['checkout-index', '-a', '-f'], dir, { env, timeout: 60_000 });
  } finally {
    rmSync(index, { force: true });
  }
  return { restored: changes.length - removed, removed, files: changes.length };
}
