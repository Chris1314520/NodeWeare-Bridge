/**
 * v2.3 agent sessions: permission policy + redline, Codex event mapping, resumable prompts,
 * git worktree workspaces, remote read-only sharing rules, and the task / workspace HTTP API.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NWB_DATA_DIR = mkdtempSync(join(tmpdir(), 'nwb-v23-'));

const { decideToolCall, isInside } = await import('../src/agents/policy.mjs');
const { mapCodexEvent, codexArgs, codexSandbox } = await import('../src/agents/codex-session.mjs');
const { sessionPrompt, supportsSessions } = await import('../src/agents/engine.mjs');
const { inspectFolder, createWorktree, listChanges, fileDiff, commitAll, removeWorktreeIfClean } = await import('../src/workspace/git-workspace.mjs');
const { canShareRemoteAgent, isRemoteCatalogProvider } = await import('../src/orchestrator/remote-manager.mjs');
const { createNodeWeareHost } = await import('../src/host-server.mjs');

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { windowsHide: true });
    return true;
  } catch {
    return false;
  }
})();

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'nwb-repo-'));
  const g = (...args) => execFileSync('git', args, { cwd: dir, windowsHide: true });
  g('init', '-q');
  g('config', 'user.email', 'test@nodeweare.local');
  g('config', 'user.name', 'NodeWeare Test');
  writeFileSync(join(dir, 'README.md'), '# demo\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'init');
  return dir;
}

test('Permission modes: supervised asks for edits+commands, edits auto-accepts edits, full only stops at the redline', () => {
  const edit = { toolName: 'Edit', input: { file_path: 'src/a.js' } };
  const lsCmd = { toolName: 'Bash', input: { command: 'ls -la' } };
  const install = { toolName: 'Bash', input: { command: 'npm install left-pad' } };
  const nuke = { toolName: 'Bash', input: { command: 'rm -rf ./dist' } };
  const read = { toolName: 'Read', input: { file_path: 'src/a.js' } };

  assert.equal(decideToolCall({ ...read, mode: 'supervised' }).action, 'allow');
  assert.equal(decideToolCall({ ...edit, mode: 'supervised' }).action, 'approve');
  assert.equal(decideToolCall({ ...lsCmd, mode: 'supervised' }).action, 'approve');

  assert.equal(decideToolCall({ ...edit, mode: 'edits' }).action, 'allow');
  assert.equal(decideToolCall({ ...lsCmd, mode: 'edits' }).action, 'allow');
  assert.equal(decideToolCall({ ...install, mode: 'edits' }).action, 'approve', 'MEDIUM commands wait in edits mode');

  assert.equal(decideToolCall({ ...install, mode: 'full' }).action, 'allow');
  for (const mode of ['supervised', 'edits', 'full']) {
    const d = decideToolCall({ ...nuke, mode });
    assert.equal(d.action, 'approve', `redline must hold in ${mode}`);
    assert.equal(d.risk.level, 'CRITICAL');
  }
});

test('Remote read-only sessions: reads inside the shared folder only, never shell, edits or secrets', () => {
  const cwd = join(tmpdir(), 'shared-project');
  const ro = (toolName, input) => decideToolCall({ toolName, input, readOnly: true, cwd }).action;
  assert.equal(ro('Read', { file_path: join(cwd, 'src', 'a.js') }), 'allow');
  assert.equal(ro('Grep', { pattern: 'TODO', path: cwd }), 'allow');
  assert.equal(ro('Read', { file_path: join(cwd, '..', 'secrets.txt') }), 'deny');
  assert.equal(ro('Read', { file_path: join(cwd, '.env') }), 'deny');
  assert.equal(ro('Bash', { command: 'ls' }), 'deny');
  assert.equal(ro('Edit', { file_path: join(cwd, 'a.js') }), 'deny');
  assert.equal(ro('WebFetch', { url: 'https://example.com' }), 'deny');
  assert.equal(isInside(cwd, join(cwd, 'x')), true);
  assert.equal(isInside(cwd, `${cwd}-evil${'/'}x`), false, 'sibling folder with shared prefix is outside');
});

test('Remote sharing: Claude/Codex only with an explicit shared folder; catalogs accept them as read-only', () => {
  assert.equal(canShareRemoteAgent({ provider: 'ollama' }), true);
  assert.equal(canShareRemoteAgent({ provider: 'claude' }), false);
  assert.equal(canShareRemoteAgent({ provider: 'claude', sharedFolder: 'D:/proj' }), true);
  assert.equal(canShareRemoteAgent({ provider: 'gemini', sharedFolder: 'D:/proj' }), false);
  assert.equal(isRemoteCatalogProvider('codex'), true);
  assert.equal(isRemoteCatalogProvider('cursor'), false);
});

test('Codex JSONL events map to session id, text, tool timeline and usage', () => {
  assert.deepEqual(mapCodexEvent({ type: 'thread.started', thread_id: 't-1' }), { sessionId: 't-1' });
  assert.deepEqual(mapCodexEvent({ type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: 'DONE' } }), { text: 'DONE' });
  const started = mapCodexEvent({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'echo hi', exit_code: null, status: 'in_progress' } });
  assert.equal(started.tool.status, 'running');
  const done = mapCodexEvent({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'echo hi', aggregated_output: 'hi\n', exit_code: 0, status: 'completed' } });
  assert.equal(done.tool.status, 'done');
  assert.equal(done.tool.output, 'hi\n');
  const fail = mapCodexEvent({ type: 'item.completed', item: { id: 'i2', type: 'command_execution', command: 'false', exit_code: 1, status: 'failed' } });
  assert.equal(fail.tool.status, 'error');
  assert.match(mapCodexEvent({ type: 'item.completed', item: { id: 'i3', type: 'file_change', changes: [{ path: 'a.js', kind: 'update' }] } }).tool.summary, /a\.js/);
  assert.ok(mapCodexEvent({ type: 'turn.completed', usage: { output_tokens: 3 } }).usage);
  assert.deepEqual(codexArgs({ cwd: 'C:/p', sandbox: 'read-only', resumeId: 'abc' }).slice(-3), ['resume', 'abc', '-']);
  assert.equal(codexSandbox('supervised', false), 'read-only');
  assert.equal(codexSandbox('full', false), 'workspace-write');
  assert.equal(codexSandbox('full', true), 'read-only');
});

test('Resumed session turns only send what the agent has not seen yet', () => {
  const transcript = [
    { role: 'user', name: 'Chris', content: 'build it' },
    { role: 'assistant', name: 'Claude', content: 'done v1' },
    { role: 'user', name: 'Chris', content: 'now add tests' },
  ];
  assert.equal(sessionPrompt(transcript, { resumed: true }), 'now add tests');
  const fresh = sessionPrompt(transcript, { resumed: false });
  assert.match(fresh, /build it/);
  assert.match(fresh, /now add tests/);
  assert.equal(supportsSessions({ provider: 'claude' }), true);
  assert.equal(supportsSessions({ provider: 'ollama' }), false);
});

test('Git workspaces: isolated worktree on its own branch, change list, diff, commit, safe cleanup', { skip: !hasGit && 'git not installed' }, async () => {
  const repo = makeRepo();
  const info = await inspectFolder(repo);
  assert.equal(info.isGit, true);
  assert.equal(info.hasCommits, true);

  const wt = await createWorktree({ repoRoot: repo, label: 'Fix login bug' });
  assert.match(wt.branch, /^nodeweare\/fix-login-bug-/);
  assert.ok(existsSync(join(wt.path, 'README.md')));

  writeFileSync(join(wt.path, 'README.md'), '# demo\nchanged\n');
  writeFileSync(join(wt.path, 'new.txt'), 'hello\n');
  const changes = await listChanges(wt.path);
  const byPath = Object.fromEntries(changes.files.map((f) => [f.path, f]));
  assert.equal(byPath['README.md'].status, 'modified');
  assert.equal(byPath['README.md'].added, 1);
  assert.equal(byPath['new.txt'].status, 'added');
  assert.match(await fileDiff(wt.path, 'new.txt'), /\+hello/);
  await assert.rejects(fileDiff(wt.path, '../outside.txt'), /escapes/);

  assert.deepEqual(await removeWorktreeIfClean({ repoRoot: repo, path: wt.path }), { removed: false, reason: 'uncommitted changes kept on disk' });
  const commit = await commitAll(wt.path, 'agent work');
  assert.equal(commit.files, 2);
  assert.equal((await listChanges(wt.path)).files.length, 0);
  assert.equal((await inspectFolder(repo)).branch !== wt.branch, true, "user's own checkout is untouched");
  assert.equal((await removeWorktreeIfClean({ repoRoot: repo, path: wt.path })).removed, true);
});

test('Task API: inspect folders, refuse unknown agents and missing folders, expose permission modes', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${host.port}`;
  const post = (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  try {
    const boot = await (await fetch(`${base}/api/bootstrap`)).json();
    assert.deepEqual(boot.permissionModes, ['supervised', 'edits', 'full']);
    assert.ok(Array.isArray(boot.recentFolders));

    const folder = mkdtempSync(join(tmpdir(), 'nwb-ws-'));
    const inspected = await (await post('/api/workspace/inspect', { path: folder })).json();
    assert.equal(inspected.folder.exists, true);
    assert.equal(inspected.folder.isGit, false);
    assert.equal((await (await post('/api/workspace/inspect', { path: join(folder, 'missing') })).json()).folder.exists, false);

    // v4.1: Sim-Coder runs a demo session in a folder (touches nothing), so it may own a task now.
    const sim = await post('/api/conversations/task', { name: 'x', agentRef: 'local:sim-coder', cwd: folder });
    assert.equal(sim.status, 200, 'Sim-Coder can own a demo task');
    const missing = await post('/api/conversations/task', { name: 'x', agentRef: 'local:nobody', cwd: folder });
    assert.equal(missing.status, 404, 'unknown agents cannot own a task');

    const shareClaudeNoFolder = await post('/api/providers/share', { ref: 'local:claude', shared: true });
    assert.equal(shareClaudeNoFolder.status, 400, 'sharing Claude requires a folder');
  } finally {
    await host.stop();
  }
});
