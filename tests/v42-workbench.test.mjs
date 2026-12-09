/**
 * v4.2: "this computer" as the default place, the right-hand panels (files, terminal), undo one edit,
 * checkpoints, and the phone's live view of agent work.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NWB_DATA_DIR = mkdtempSync(join(tmpdir(), 'nwb-v42-'));
process.env.CLAUDE_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'nwb-v42-claude-'));
process.env.CODEX_HOME = mkdtempSync(join(tmpdir(), 'nwb-v42-codex-'));

const { createCheckpoint, checkpointChanges, restoreCheckpoint } = await import('../src/workspace/checkpoints.mjs');
const { EditJournal, editTarget } = await import('../src/workspace/edit-journal.mjs');
const { listDir, readFileForPanel, safeJoin } = await import('../src/workspace/file-browser.mjs');
const { createLiveFeed, compactConversation } = await import('../src/host/live-feed.mjs');
const { createLocalRelayServer } = await import('../src/local-relay.mjs');
const { BridgeClient } = await import('../src/bridge-client.mjs');
const { RemotePeerManager } = await import('../src/orchestrator/remote-manager.mjs');
const { createMobileBridge } = await import('../src/host/mobile-bridge.mjs');
const { generateRoomId, generateSecretKey } = await import('../src/crypto.mjs');
const { createNodeWeareHost } = await import('../src/host-server.mjs');

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function gitRepo() {
  const root = mkdtempSync(join(tmpdir(), 'nwb-v42-repo-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.txt'), 'one\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  return root;
}

test('Checkpoints put the folder back, including files added and deleted since', async () => {
  const root = gitRepo();
  writeFileSync(join(root, 'draft.txt'), 'not committed yet\n');
  writeFileSync(join(root, 'keep.txt'), 'lf\nonly\n');
  const cp = await createCheckpoint(root, 'turn');
  assert.match(cp.sha, /^[0-9a-f]{40}$/);
  writeFileSync(join(root, 'a.txt'), 'two\n');
  writeFileSync(join(root, 'new.txt'), 'added later\n');
  rmSync(join(root, 'draft.txt'));
  writeFileSync(join(root, 'crlf.txt'), 'windows\r\nline\r\n');
  const changes = await checkpointChanges(root, cp.sha);
  assert.deepEqual(changes.map((c) => `${c.status}:${c.path}`).sort(), ['added:crlf.txt', 'added:new.txt', 'deleted:draft.txt', 'modified:a.txt']);
  const res = await restoreCheckpoint(root, cp.sha);
  assert.equal(res.removed, 2);
  assert.equal(readFileSync(join(root, 'keep.txt'), 'utf8'), 'lf\nonly\n', 'line endings are kept byte for byte');
  assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'one\n');
  assert.equal(readFileSync(join(root, 'draft.txt'), 'utf8'), 'not committed yet\n');
  assert.equal(existsSync(join(root, 'new.txt')), false);
  // The user's branch and history are untouched.
  assert.equal(execFileSync('git', ['log', '--oneline'], { cwd: root }).toString().trim().split('\n').length, 1);
  await assert.rejects(checkpointChanges(root, 'nope'));
});

test('Edit journal undoes one edit, refuses when the file moved on, and can be forced', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nwb-v42-journal-'));
  const file = join(dir, 'x.txt');
  writeFileSync(file, 'before');
  const j = new EditJournal(join(dir, '.journal'));
  assert.equal(editTarget('Edit', { file_path: file }), file);
  assert.equal(editTarget('Bash', { command: 'rm x' }), null);
  assert.ok(j.before('c1', 't1', file));
  writeFileSync(file, 'after');
  j.after('c1', 't1');
  writeFileSync(file, 'someone else changed it');
  assert.throws(() => j.undo('c1', 't1'), (e) => e.code === 'conflict');
  assert.equal(j.undo('c1', 't1', { force: true }).action, 'restored');
  assert.equal(readFileSync(file, 'utf8'), 'before');
  assert.throws(() => j.undo('c1', 't1', { force: true }), (e) => e.code === 'done');

  const created = join(dir, 'made.txt');
  assert.ok(j.before('c1', 't2', created));
  writeFileSync(created, 'new');
  j.after('c1', 't2');
  assert.equal(j.undo('c1', 't2').action, 'deleted');
  assert.equal(existsSync(created), false);
  assert.equal(j.before('../x', 't3', file), false, 'ids are checked');
});

test('File panel lists one level, hides tool folders and refuses paths outside', () => {
  const root = mkdtempSync(join(tmpdir(), 'nwb-v42-files-'));
  mkdirSync(join(root, 'src'));
  mkdirSync(join(root, 'node_modules'));
  writeFileSync(join(root, 'src', 'main.js'), 'console.log("hi")');
  writeFileSync(join(root, 'logo.png'), Buffer.from('89504e47', 'hex'));
  writeFileSync(join(root, 'blob.bin'), Buffer.from([1, 0, 2]));
  assert.deepEqual(listDir(root).entries.map((e) => e.name), ['src', 'blob.bin', 'logo.png']);
  assert.deepEqual(listDir(root, 'src').entries.map((e) => e.path), ['src/main.js']);
  assert.equal(readFileForPanel(root, 'src/main.js').text, 'console.log("hi")');
  assert.equal(readFileForPanel(root, 'logo.png').kind, 'image');
  assert.equal(readFileForPanel(root, 'blob.bin').kind, 'binary');
  assert.throws(() => safeJoin(root, '../outside'));
  assert.throws(() => listDir(root, '../../'));
});

/** A host-like store with one conversation and one streaming reply. */
function fakeHost() {
  const conv = { id: 'conv-1', name: 'Tidy', kind: 'task', members: [{ name: 'Sim' }], workspace: { computer: true, cwd: homedir() }, updatedAt: 5, preview: { content: 'hi' } };
  const messages = [
    { id: 'm1', conversationId: 'conv-1', senderName: 'You', senderType: 'human', status: 'done', createdAt: 1, content: 'go' },
    { id: 'm2', conversationId: 'conv-1', senderName: 'Sim', senderType: 'agent', status: 'streaming', createdAt: 2, content: 'working', meta: { todos: [{ content: 'A', status: 'in_progress', activeForm: 'Doing A' }], tools: [{ id: 't', name: 'Bash', summary: 'ls', status: 'running' }], rateLimit: { status: 'rejected', resetsAt: 9 } } },
  ];
  let busy = true;
  const stops = [];
  return {
    messages,
    stops,
    chatStore: {
      listLiveConversations: () => {
        const older = { id: 'conv-2', name: 'Old', kind: 'dm', members: [], updatedAt: 9 };
        return busy ? [conv, older] : [older, conv];
      },
      getConversation: (id) => (id === conv.id ? conv : null),
      listMessages: () => messages,
      getMessage: (id) => messages.find((m) => m.id === id) || null,
    },
    groupRouter: {
      listBusy: () => (busy ? ['conv-1'] : []),
      stop: (id) => {
        stops.push(id);
        busy = false;
        return true;
      },
    },
  };
}

test('Live feed: list and thread for a phone, live updates while watched, stop, and the off switch', async () => {
  const h = fakeHost();
  const sent = [];
  let enabled = true;
  const feed = createLiveFeed({ chatStore: h.chatStore, groupRouter: h.groupRouter, enabled: () => enabled, send: (p) => sent.push(p) });
  const phone = { senderRole: 'mobile' };

  assert.equal(compactConversation({ id: 'x', kind: 'group', members: [] }).where, 'group');
  assert.equal(await feed.handle({ kind: 'live.request', requestId: 'r' }, { senderRole: 'agent' }), true);
  assert.equal(sent.length, 0, 'only a phone gets the feed');
  assert.equal(await feed.handle({ kind: 'sync.request' }, phone), false);

  await feed.handle({ kind: 'live.request', requestId: 'r1' }, phone);
  const list = sent.pop();
  assert.equal(list.kind, 'live.list');
  assert.equal(list.requestId, 'r1');
  assert.deepEqual(list.conversations.map((c) => [c.id, c.busy, c.where]), [['conv-1', true, 'computer'], ['conv-2', false, 'chat']]);

  await feed.handle({ kind: 'live.open', conversationId: 'conv-1', requestId: 'r2' }, phone);
  const thread = sent.pop();
  assert.equal(thread.kind, 'live.thread');
  const agent = thread.messages[1];
  assert.equal(agent.todos[0].text, 'Doing A');
  assert.equal(agent.tools[0].name, 'Bash');
  assert.deepEqual(agent.quota, { resetsAt: 9, autoResumeAt: null });

  feed.onEvent({ type: 'message.delta', conversationId: 'conv-1', messageId: 'm2' });
  feed.onEvent({ type: 'message.delta', conversationId: 'conv-1', messageId: 'm2' });
  await sleep(800);
  const updates = sent.filter((p) => p.kind === 'live.message');
  assert.equal(updates.length, 1, 'deltas are throttled into one snapshot');
  assert.equal(updates[0].message.id, 'm2');

  await feed.handle({ kind: 'live.stop', conversationId: 'conv-1' }, phone);
  assert.deepEqual(h.stops, ['conv-1']);
  assert.equal(sent.find((p) => p.kind === 'live.ack')?.stopped, true);
  await feed.handle({ kind: 'live.stop', conversationId: '../bad' }, phone);
  assert.deepEqual(h.stops, ['conv-1'], 'bad ids are ignored');

  await feed.handle({ kind: 'live.close', conversationId: 'conv-1' }, phone);
  sent.length = 0;
  feed.onEvent({ type: 'message.delta', conversationId: 'conv-1', messageId: 'm2' });
  await sleep(800);
  assert.equal(sent.filter((p) => p.kind === 'live.message').length, 0, 'closed conversations are not streamed');

  enabled = false;
  await feed.handle({ kind: 'live.request', requestId: 'r3' }, phone);
  assert.equal(sent.pop().disabled, true);
  await feed.handle({ kind: 'live.stop', conversationId: 'conv-1' }, phone);
  assert.deepEqual(h.stops, ['conv-1'], 'switched off: the phone cannot stop either');
  feed.clear();
});

test('Phone watches over the encrypted relay; a stale stop is refused', async () => {
  const relay = createLocalRelayServer({ host: '127.0.0.1', port: 0 });
  const { port } = await relay.start();
  const relayWsUrl = `ws://127.0.0.1:${port}`;
  const profile = { deviceId: '111-222-333', hostName: 'Fixture', roomId: generateRoomId(), keyB64: generateSecretKey() };
  const manager = new RemotePeerManager({ profile, getLocalAgents: () => [] });
  const h = fakeHost();
  const liveFeed = createLiveFeed({
    chatStore: h.chatStore, groupRouter: h.groupRouter, enabled: () => true,
    send: (p) => manager.hostClient?.sendEncrypted(p, { ephemeral: true }),
  });
  const bridge = createMobileBridge({
    approvalStore: { list: () => [] }, approvalGate: {}, broadcast: () => {},
    getLocalAgents: () => [], getProfile: () => profile, liveFeed,
  });
  const mobile = new BridgeClient({ relayWsUrl, roomId: profile.roomId, keyB64: profile.keyB64, agentId: 'mobile-fixture', role: 'mobile', tool: 'iOS fixture', autoReconnect: false, notifyUrl: '' });
  const got = [];
  mobile.on('message', (p) => { if (String(p.kind).startsWith('live.')) got.push(p); });
  const waitFor = async (pred) => {
    for (let i = 0; i < 80; i++) {
      const hit = got.find(pred);
      if (hit) return hit;
      await sleep(25);
    }
    return null;
  };
  try {
    await manager.startHostRoom(relayWsUrl);
    bridge.attach(manager.hostClient);
    await mobile.connect();
    await mobile.sendEncrypted({ kind: 'live.request', requestId: 'list-1' });
    assert.equal((await waitFor((p) => p.kind === 'live.list'))?.conversations[0].id, 'conv-1');
    await mobile.sendEncrypted({ kind: 'live.open', conversationId: 'conv-1', requestId: 'open-1' });
    assert.equal((await waitFor((p) => p.kind === 'live.thread'))?.messages.length, 2);

    await mobile.sendEncrypted({ kind: 'live.stop', conversationId: 'conv-1', sentAt: Date.now() - 10 * 60_000 });
    await sleep(300);
    assert.deepEqual(h.stops, [], 'an old replayed stop does nothing');
    await mobile.sendEncrypted({ kind: 'live.stop', conversationId: 'conv-1' });
    assert.equal((await waitFor((p) => p.kind === 'live.ack'))?.stopped, true);
    assert.deepEqual(h.stops, ['conv-1']);
  } finally {
    await mobile.close();
    await bridge.clear();
    await manager.stopHostRoom();
    manager.turnStore.close();
    await relay.stop();
  }
});

test('Over HTTP with Sim-Coder: this computer by default, panels, undo one edit, go back to before a turn', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${host.port}`;
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: JSON_HEADERS, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const root = gitRepo();
  try {
    // No folder picked: the agent works on this computer (the home folder), never isolated.
    const pc = await call('POST', '/api/conversations/task', { agentRef: 'local:sim-coder', computer: true });
    assert.equal(pc.status, 200, JSON.stringify(pc.data));
    assert.equal(pc.data.conversation.workspace.computer, true);
    assert.equal(pc.data.conversation.workspace.cwd, homedir());
    assert.ok(!pc.data.conversation.workspace.isolated);

    const task = await call('POST', '/api/conversations/task', { agentRef: 'local:sim-coder', cwd: root, isolate: false });
    const id = task.data.conversation.id;

    // Files panel.
    assert.deepEqual((await call('GET', `/api/conversations/${id}/tree`)).data.entries.map((e) => e.name), ['a.txt']);
    assert.equal((await call('GET', `/api/conversations/${id}/file?path=a.txt`)).data.file.text, 'one\n');
    assert.equal((await call('GET', `/api/conversations/${id}/file?path=../x`)).status >= 400, true);

    // A turn that edits a file: it gets a checkpoint, and the edit can be undone on its own.
    const turn = await call('POST', `/api/conversations/${id}/messages`, { content: '改文件', wait: true });
    assert.equal(turn.status, 200, JSON.stringify(turn.data));
    const agent = turn.data.messages.at(-1);
    assert.match(agent.meta.checkpoint?.sha || '', /^[0-9a-f]{40}$/);
    const edit = agent.meta.tools.find((t) => t.undoable);
    assert.ok(edit, 'the edit is undoable');
    const demo = join(root, 'nodeweare-demo.txt');
    assert.ok(existsSync(demo));

    const preview = await call('GET', `/api/conversations/${id}/checkpoints/${agent.id}`);
    assert.deepEqual(preview.data.files.map((f) => `${f.status}:${f.path}`), ['added:nodeweare-demo.txt']);

    const undo = await call('POST', `/api/conversations/${id}/edits/${edit.id}/undo`, {});
    assert.equal(undo.status, 200, JSON.stringify(undo.data));
    assert.equal(existsSync(demo), false);
    const after = (await call('GET', `/api/conversations/${id}/messages`)).data.messages.at(-1);
    assert.equal(after.meta.tools.find((t) => t.id === edit.id).undone, true);
    assert.equal((await call('POST', `/api/conversations/${id}/edits/${edit.id}/undo`, {})).status >= 400, true);

    // Second turn, then go back to before it.
    writeFileSync(join(root, 'a.txt'), 'changed by me\n');
    const turn2 = await call('POST', `/api/conversations/${id}/messages`, { content: '再改文件', wait: true });
    const agent2 = turn2.data.messages.at(-1);
    writeFileSync(join(root, 'later.txt'), 'x');
    const back = await call('POST', `/api/conversations/${id}/checkpoints/${agent2.id}/restore`, {});
    assert.equal(back.status, 200, JSON.stringify(back.data));
    assert.equal(existsSync(demo), false);
    assert.equal(existsSync(join(root, 'later.txt')), false);
    assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'changed by me\n', 'my own change from before the turn stays');

    // Branch bar data.
    const git = await call('GET', `/api/conversations/${id}/branches`);
    assert.equal(git.data.git.current, 'main');
    assert.equal((await call('POST', `/api/conversations/${id}/branches`, { name: 'bad name..', create: true })).status >= 400, true);
    const sw = await call('POST', `/api/conversations/${id}/branches`, { name: 'try-1', create: true });
    assert.equal(sw.data.git.current, 'try-1');

    // The "this computer" conversation has no checkpoint (not a project folder).
    const pcTurn = await call('POST', `/api/conversations/${pc.data.conversation.id}/messages`, { content: '你好', wait: true });
    assert.equal(pcTurn.data.messages.at(-1).meta?.checkpoint, undefined);

    await call('DELETE', `/api/conversations/${id}`);
  } finally {
    await host.stop();
  }
});
