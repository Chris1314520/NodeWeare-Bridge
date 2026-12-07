/**
 * v3.0 settings: schema validation, persistence, the settings / activity / turns HTTP API,
 * the concurrent-turn limiter, per-task model + effort, and worktree location / branch naming.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NWB_DATA_DIR = mkdtempSync(join(tmpdir(), 'nwb-v30-'));

const { SETTINGS_SCHEMA, coerceSetting, defaultSettings, sanitizeSettings } = await import('../src/settings/schema.mjs');
const { SettingsStore } = await import('../src/settings/store.mjs');
const { createTurnLimiter } = await import('../src/agents/turn-limiter.mjs');
const { modelOptions } = await import('../src/agents/claude-session.mjs');
const { codexArgs } = await import('../src/agents/codex-session.mjs');
const { cleanBranchPrefix, commitAll, createWorktree, fileDiff, removeWorktreeIfClean } = await import('../src/workspace/git-workspace.mjs');
const { commitAuthor } = await import('../src/auth/account.mjs');
const { ChatStore } = await import('../src/orchestrator/chat-store.mjs');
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

test('Schema: every default passes its own rule, bad values are rejected with a reason', () => {
  for (const [key, rule] of Object.entries(SETTINGS_SCHEMA)) {
    assert.equal(coerceSetting(key, rule.default).ok, true, key);
  }
  assert.equal(coerceSetting('appearance.theme', 'purple').ok, false);
  assert.equal(coerceSetting('threads.maxConcurrent', 0).ok, false);
  assert.equal(coerceSetting('threads.maxConcurrent', 9).ok, false);
  assert.deepEqual(coerceSetting('threads.maxConcurrent', '4'), { ok: true, value: 4 });
  assert.equal(coerceSetting('chat.streaming', 'yes').ok, false);
  assert.equal(coerceSetting('agents.claudeModel', 'opus; rm -rf /').ok, false, 'model ids are argv-safe');
  assert.equal(coerceSetting('agents.codexModel', '--yolo').ok, false, 'a model id can never look like a flag');
  assert.equal(coerceSetting('agents.claudeModel', 'claude-opus-5-5').ok, true);
  assert.equal(coerceSetting('no.such.key', 1).ok, false);
  const cleaned = sanitizeSettings({ 'appearance.theme': 'dark', 'diff.layout': 'diagonal', junk: 1 });
  assert.equal(cleaned['appearance.theme'], 'dark');
  assert.equal(cleaned['diff.layout'], 'stacked', 'invalid stored value falls back to the default');
  assert.equal('junk' in cleaned, false);
});

test('SettingsStore: patch is all-or-nothing, persists atomically, reset by group', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nwb-settings-'));
  const path = join(dir, 'settings.json');
  const store = new SettingsStore({ path });
  assert.deepEqual(store.all(), defaultSettings());

  const { changed } = store.patch({ 'diff.layout': 'split', 'threads.maxConcurrent': 5 });
  assert.deepEqual(changed.sort(), ['diff.layout', 'threads.maxConcurrent']);
  assert.throws(() => store.patch({ 'diff.colors': 'blue-orange', 'appearance.theme': 'neon' }), /appearance.theme/);
  assert.equal(store.get('diff.colors'), 'red-green', 'a bad key rejects the whole patch');

  const reloaded = new SettingsStore({ path });
  assert.equal(reloaded.get('diff.layout'), 'split');
  assert.equal(reloaded.get('threads.maxConcurrent'), 5);

  reloaded.patch({ 'appearance.theme': 'dark' });
  const { changed: resetKeys } = reloaded.reset('diff');
  assert.deepEqual(resetKeys, ['diff.layout']);
  assert.equal(reloaded.get('appearance.theme'), 'dark', 'other groups untouched');
  assert.equal(JSON.parse(readFileSync(path, 'utf8'))['diff.layout'], 'stacked');
  assert.equal(existsSync(`${path}.tmp`), false);

  writeFileSync(path, '{ not json');
  assert.deepEqual(new SettingsStore({ path }).all(), defaultSettings(), 'corrupt file -> defaults');
});

test('Turn limiter: caps parallel turns, queues FIFO, honours a raised cap and stop while waiting', async () => {
  let max = 2;
  const seen = [];
  const limiter = createTurnLimiter({ getMax: () => max, onChange: (s) => seen.push(`${s.running}/${s.queued}`) });
  const gates = [];
  const started = [];
  const job = (id) => () => new Promise((resolve) => { started.push(id); gates.push(() => resolve(id)); });

  const a = limiter.run(job('a'));
  const b = limiter.run(job('b'));
  const stopper = new AbortController();
  const c = limiter.run(job('c'), { signal: stopper.signal });
  const d = limiter.run(job('d'));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, ['a', 'b']);
  assert.deepEqual({ running: limiter.status().running, queued: limiter.status().queued }, { running: 2, queued: 2 });

  stopper.abort();
  await assert.rejects(c, /aborted/);
  assert.equal(limiter.status().queued, 1, 'stopped turn leaves the queue without starting');

  max = 3;
  limiter.pump();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, ['a', 'b', 'd'], 'raising the cap starts waiting turns at once');

  gates.forEach((open) => open());
  assert.deepEqual(await Promise.all([a, b, d]), ['a', 'b', 'd']);
  await new Promise((r) => setImmediate(r));
  assert.equal(limiter.status().running, 0);
  assert.ok(seen.length > 0, 'status changes are reported');
});

test('Per-task model and effort reach Claude and Codex in their own syntax', () => {
  assert.deepEqual(modelOptions({}), {});
  assert.deepEqual(modelOptions({ model: 'claude-opus-5-5', effort: 'high', fallbackModel: 'claude-sonnet-5-5' }), {
    model: 'claude-opus-5-5',
    effort: 'high',
    fallbackModel: 'claude-sonnet-5-5',
  });
  assert.deepEqual(modelOptions({ model: 'x', fallbackModel: 'x', effort: 'turbo' }), { model: 'x' }, 'same fallback / unknown effort dropped');

  const args = codexArgs({ cwd: '/w', sandbox: 'workspace-write', resumeId: null, model: 'gpt-5.6', effort: 'max' });
  assert.deepEqual(args.slice(args.indexOf('-m'), args.indexOf('-m') + 4), ['-m', 'gpt-5.6', '-c', 'model_reasoning_effort="xhigh"']);
  const sneaky = codexArgs({ cwd: '/w', sandbox: 'read-only', model: '--dangerously-bypass' });
  assert.equal(sneaky[sneaky.indexOf('-m') + 1], 'dangerously-bypass', 'a model can never become a flag');
  assert.equal(codexArgs({ cwd: '/w', sandbox: 'read-only' }).includes('-m'), false);
});

test('Chat store keeps model + effort per task and sanitizes them', () => {
  const store = new ChatStore(':memory:');
  const conv = store.createTask({
    name: 't',
    member: { ref: 'local:claude', handle: 'claude', name: 'Claude', provider: 'claude' },
    workspace: { cwd: '/tmp/x' },
    model: 'claude-opus-5-5',
    effort: 'xhigh',
  });
  assert.equal(conv.model, 'claude-opus-5-5');
  assert.equal(conv.effort, 'xhigh');
  const next = store.updateConversation(conv.id, { model: '-rf $(evil)', effort: 'ultra' });
  assert.equal(next.model, 'rfevil');
  assert.equal(next.effort, '');
  assert.equal(store.updateConversation(conv.id, { name: 'renamed' }).model, 'rfevil', 'unrelated patch keeps model');
  store.close();
});

test('Branch prefix is cleaned; worktrees go to the chosen folder', { skip: !hasGit && 'git not installed' }, async () => {
  assert.equal(cleanBranchPrefix('nodeweare/'), 'nodeweare/');
  assert.equal(cleanBranchPrefix('me'), 'me/');
  assert.equal(cleanBranchPrefix('--evil..x//'), 'evil.x/');
  assert.equal(cleanBranchPrefix(''), '');
  assert.equal(cleanBranchPrefix('a b~c^'), 'abc/');

  const repo = mkdtempSync(join(tmpdir(), 'nwb-repo30-'));
  const g = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true });
  g('init', '-q');
  g('config', 'user.email', 'test@nodeweare.local');
  g('config', 'user.name', 'NodeWeare Test');
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'init');

  const baseDir = mkdtempSync(join(tmpdir(), 'nwb-wtdir-'));
  const wt = await createWorktree({ repoRoot: repo, label: 'Fix Login', baseDir, branchPrefix: 'chris/' });
  assert.ok(wt.path.startsWith(baseDir), 'worktree lives in the configured folder');
  assert.match(wt.branch, /^chris\/fix-login-/);
  // A new (untracked) file diffs like git's own: hunk header, numbering from 1, no phantom last line.
  writeFileSync(join(wt.path, 'new.js'), 'one\r\ntwo\r\n');
  assert.equal(await fileDiff(wt.path, 'new.js'), '--- /dev/null\n+++ b/new.js\n@@ -0,0 +1,2 @@\n+one\n+two\n');
  rmSync(join(wt.path, 'new.js'));
  assert.equal((await removeWorktreeIfClean({ repoRoot: repo, path: wt.path })).removed, true);
});

test('Commit works on a computer with no git name/email: the app signs it instead', { skip: !hasGit && 'git not installed' }, async () => {
  assert.deepEqual(commitAuthor({ provider: 'github-cli', login: 'octo', name: 'Octo Cat' }), { name: 'Octo Cat', email: 'octo@users.noreply.github.com' });
  assert.deepEqual(commitAuthor({ provider: 'local', login: 'Chris', name: 'Chris' }), { name: 'Chris', email: 'nodeweare@localhost' });
  assert.deepEqual(commitAuthor(null), { name: 'NodeWeare', email: 'nodeweare@localhost' });

  // Hide every git config file so the repo has no identity at all, like a fresh Windows install.
  const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };
  const emptyConfig = join(mkdtempSync(join(tmpdir(), 'nwb-gitcfg-')), 'empty');
  writeFileSync(emptyConfig, '');
  process.env.GIT_CONFIG_GLOBAL = emptyConfig;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  try {
    const repo = mkdtempSync(join(tmpdir(), 'nwb-noid-'));
    const g = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, encoding: 'utf8' });
    g('init', '-q');
    writeFileSync(join(repo, 'a.txt'), 'a');
    await assert.rejects(commitAll(repo, 'first'), /email|identity|name/i, 'plain git refuses without an identity');
    const res = await commitAll(repo, 'first', { fallbackAuthor: { name: 'Octo\nCat', email: '<octo@x.test>' } });
    assert.equal(res.files, 1);
    assert.equal(g('log', '-1', '--format=%an|%ae').trim(), 'OctoCat|octo@x.test');
    // A repo that has its own identity keeps it.
    g('config', 'user.name', 'Repo Owner');
    g('config', 'user.email', 'owner@x.test');
    writeFileSync(join(repo, 'b.txt'), 'b');
    await commitAll(repo, 'second', { fallbackAuthor: { name: 'Octo', email: 'octo@x.test' } });
    assert.equal(g('log', '-1', '--format=%an|%ae').trim(), 'Repo Owner|owner@x.test');
  } finally {
    for (const [key, env] of [['global', 'GIT_CONFIG_GLOBAL'], ['nosystem', 'GIT_CONFIG_NOSYSTEM']]) {
      if (saved[key] === undefined) delete process.env[env];
      else process.env[env] = saved[key];
    }
  }
});

test('Settings API: read, validate, patch, reset; snapshot carries settings, turns and app info', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${host.port}`;
  const call = (method, path, body) =>
    fetch(`${base}${path}`, { method, headers: JSON_HEADERS, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    const boot = await (await call('GET', '/api/bootstrap')).json();
    assert.equal(boot.settings['threads.maxConcurrent'], 3);
    assert.deepEqual({ running: boot.turns.running, queued: boot.turns.queued }, { running: 0, queued: 0 });
    assert.match(boot.app.version, /^\d+\.\d+\.\d+/);
    assert.equal(typeof boot.app.dataDir, 'string');

    const patched = await (await call('PATCH', '/api/settings', { 'diff.layout': 'split', 'chat.followUp': 'steer' })).json();
    assert.equal(patched.settings['diff.layout'], 'split');
    assert.equal(host.settings.get('chat.followUp'), 'steer');

    const bad = await call('PATCH', '/api/settings', { 'threads.maxConcurrent': 99 });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /1 to 8/);

    const reset = await (await call('POST', '/api/settings/reset', { scope: 'diff' })).json();
    assert.equal(reset.settings['diff.layout'], 'stacked');
    assert.equal(reset.settings['chat.followUp'], 'steer');

    const activity = await (await call('GET', '/api/activity?limit=5')).json();
    assert.ok(Array.isArray(activity.items));
    const turns = await (await call('GET', '/api/turns')).json();
    assert.equal(turns.turns.running, 0);
  } finally {
    await host.stop();
  }
});

test('Keep-awake follows busy conversations and the setting', async () => {
  const calls = [];
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:', onKeepAwake: (on) => calls.push(on) });
  try {
    const conv = host.chatStore.createGroup({ name: 'g', members: [{ ref: 'local:sim-coder', handle: 'sim', name: 'Sim', provider: 'simulator' }] });
    // Simulate the router going busy and idle.
    host.groupRouter.runs.set(conv.id, { controller: new AbortController(), done: Promise.resolve() });
    host.groupRouter.onEvent({ type: 'conversation.busy', conversationId: conv.id, busy: true });
    host.groupRouter.runs.delete(conv.id);
    host.groupRouter.onEvent({ type: 'conversation.busy', conversationId: conv.id, busy: false });
    assert.deepEqual(calls, [true, false]);

    host.settings.patch({ 'threads.keepAwake': false });
    host.groupRouter.runs.set(conv.id, { controller: new AbortController(), done: Promise.resolve() });
    host.groupRouter.onEvent({ type: 'conversation.busy', conversationId: conv.id, busy: true });
    host.groupRouter.runs.delete(conv.id);
    assert.deepEqual(calls, [true, false], 'setting off -> never blocks sleep');
  } finally {
    await host.stop();
  }
});
