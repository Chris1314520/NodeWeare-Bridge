/**
 * Branches, push and pull requests for a workspace (Codex / Claude Code "source control").
 * Push uses the user's own git credentials; pull requests use the user's own signed-in GitHub CLI (`gh`).
 * Nothing here ever force-pushes or deletes a branch.
 */
import { execFile } from 'node:child_process';
import { inspectFolder, runGit } from './git-workspace.mjs';

const BRANCH_RE = /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)[A-Za-z0-9._\-/]{1,120}(?<![./])$/;

function gh(args, cwd, { timeout = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile('gh', args, { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }, (err, stdout, stderr) => {
      if (err) {
        const missing = err.code === 'ENOENT';
        return reject(new Error(missing ? 'GitHub CLI (gh) is not installed.' : (stderr || err.message).trim().split('\n').slice(-3).join(' ')));
      }
      resolve(stdout);
    });
  });
}

export const validBranchName = (name) => BRANCH_RE.test(String(name || ''));

/** Current branch, local branches, the remote and how far ahead / behind the upstream is. */
export async function branchInfo(dir) {
  const info = await inspectFolder(dir);
  if (!info.isGit) return { isGit: false };
  const [list, remotes, upstream] = await Promise.all([
    runGit(['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads/'], dir).catch(() => ''),
    runGit(['remote'], dir).catch(() => ''),
    runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], dir).then((s) => s.trim(), () => ''),
  ]);
  let ahead = 0;
  let behind = 0;
  if (upstream) {
    const counts = (await runGit(['rev-list', '--left-right', '--count', `${upstream}...HEAD`], dir).catch(() => '0\t0')).trim().split(/\s+/);
    behind = Number(counts[0]) || 0;
    ahead = Number(counts[1]) || 0;
  }
  const remoteNames = remotes.split('\n').map((r) => r.trim()).filter(Boolean);
  return {
    isGit: true,
    current: info.branch || null,
    hasCommits: Boolean(info.hasCommits),
    branches: list.split('\n').map((b) => b.trim()).filter(Boolean).slice(0, 100),
    remote: remoteNames.includes('origin') ? 'origin' : remoteNames[0] || null,
    upstream: upstream || null,
    ahead,
    behind,
  };
}

/** Switches to a branch, or creates it from the current HEAD. Refuses when git would lose changes. */
export async function switchBranch(dir, name, { create = false } = {}) {
  if (!validBranchName(name)) throw new Error('That is not a valid branch name.');
  await runGit(['switch', ...(create ? ['-c'] : []), name], dir);
  return branchInfo(dir);
}

/** Pushes the current branch, setting its upstream the first time. */
export async function pushBranch(dir) {
  const info = await branchInfo(dir);
  if (!info.isGit) throw new Error('This folder is not a git repository.');
  if (!info.current || info.current === 'HEAD') throw new Error('Not on a branch.');
  if (!info.remote) throw new Error('This repository has no remote to push to.');
  const args = info.upstream ? ['push'] : ['push', '-u', info.remote, info.current];
  await runGit(args, dir, { timeout: 120_000 });
  return branchInfo(dir);
}

/** The pull request of the current branch, if there is one (null when gh is missing or not signed in). */
export async function currentPr(dir) {
  try {
    const out = await gh(['pr', 'view', '--json', 'number,url,state,title,isDraft'], dir, { timeout: 20_000 });
    const pr = JSON.parse(out);
    return { number: pr.number, url: pr.url, state: pr.state, title: pr.title, draft: Boolean(pr.isDraft) };
  } catch {
    return null;
  }
}

/** Is the GitHub CLI installed and signed in? */
export async function ghStatus() {
  try {
    await gh(['auth', 'status'], process.cwd(), { timeout: 15_000 });
    return { installed: true, signedIn: true };
  } catch (err) {
    return { installed: !/not installed/.test(err.message), signedIn: false };
  }
}

/** Opens a pull request for the current branch (pushing it first if needed). */
export async function createPr(dir, { title = '', body = '', draft = false } = {}) {
  let info = await branchInfo(dir);
  if (!info.upstream || info.ahead > 0) info = await pushBranch(dir);
  const existing = await currentPr(dir);
  if (existing && existing.state === 'OPEN') return existing;
  const args = ['pr', 'create'];
  if (String(title).trim()) args.push('--title', String(title).trim().slice(0, 200), '--body', String(body || '').slice(0, 20_000));
  else args.push('--fill');
  if (draft) args.push('--draft');
  await gh(args, dir, { timeout: 120_000 });
  const pr = await currentPr(dir);
  if (!pr) throw new Error('The pull request was created but could not be read back.');
  return pr;
}
