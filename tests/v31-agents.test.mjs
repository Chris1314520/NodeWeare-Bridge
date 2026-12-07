/**
 * v3.1: agent profiles (roles built on an installed agent), per-agent concurrency caps,
 * and the group-chat upgrades — roundtable, auto pick, quote replies, member management, list previews.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NWB_DATA_DIR = mkdtempSync(join(tmpdir(), 'nwb-v31-'));

const { PersonaStore, personaAgent, personaRef, cleanHandle } = await import('../src/agents/personas.mjs');
const { createTurnLimiter } = await import('../src/agents/turn-limiter.mjs');
const { ChatStore } = await import('../src/orchestrator/chat-store.mjs');
const { GroupRouter } = await import('../src/orchestrator/group-router.mjs');
const { createResponderPicker, keywordPick, parsePick } = await import('../src/orchestrator/auto-pick.mjs');
const { createNodeWeareHost } = await import('../src/host-server.mjs');

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const BASES = ['local:claude', 'local:sim-coder'];
const member = (handle, extra = {}) => ({ ref: `local:${handle}`, handle, name: handle.toUpperCase(), origin: 'local', hostName: 'Local', provider: 'simulator', ...extra });

test('Roles: validated, unique @handles, first emoji only, saved to disk and read back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nwb-personas-'));
  const path = join(dir, 'personas.json');
  const store = new PersonaStore({ path });
  const ctx = { baseRefs: BASES, reservedHandles: ['claude', 'codex', 'sim-coder'] };

  const reviewer = store.save({ name: '代码审查员', baseRef: 'local:claude', instructions: '只挑毛病', avatar: { emoji: '🦊🐱', color: 'orange' }, maxConcurrent: 1 }, ctx);
  assert.equal(reviewer.handle, '代码审查员', 'CJK names make CJK handles');
  assert.equal(reviewer.avatar.emoji, '🦊', 'only the first emoji is kept');
  assert.equal(reviewer.avatar.color, 'orange');
  assert.equal(reviewer.permissionMode, 'edits');
  assert.equal(store.save({ name: 'Claude', baseRef: 'local:claude' }, ctx).handle, 'claude-2', 'built-in handles are reserved');
  assert.equal(store.save({ name: 'Claude', baseRef: 'local:claude' }, ctx).handle, 'claude-3');
  assert.equal(cleanHandle('  Hello World!! '), 'hello-world');

  assert.throws(() => store.save({ name: '', baseRef: 'local:claude' }, ctx), /name/);
  assert.throws(() => store.save({ name: 'x', baseRef: 'local:nope' }, ctx), /installed agent/);
  assert.throws(() => store.save({ name: 'x', baseRef: personaRef(reviewer.id) }, { ...ctx, baseRefs: [...BASES, personaRef(reviewer.id)] }), /installed agent/, 'a role cannot run on another role');
  assert.throws(() => store.save({ name: 'x', baseRef: 'local:claude', model: 'opus; rm -rf /' }, ctx), /model/);
  assert.throws(() => store.save({ name: 'x', baseRef: 'local:claude', maxConcurrent: 9 }, ctx), /at once/);
  assert.throws(() => store.save({ name: 'x', baseRef: 'local:claude', permissionMode: 'yolo' }, ctx), /permission/);
  assert.throws(() => store.save({ id: 'missing', name: 'x', baseRef: 'local:claude' }, ctx), /no longer exists/);

  const renamed = store.save({ id: reviewer.id, name: 'Reviewer', handle: 'reviewer' }, ctx);
  assert.equal(renamed.id, reviewer.id);
  assert.equal(renamed.instructions, '只挑毛病', 'an update keeps fields it was not given');
  assert.equal(renamed.handle, 'reviewer');

  const reloaded = new PersonaStore({ path });
  assert.deepEqual(reloaded.list().map((p) => p.name), ['Reviewer', 'Claude', 'Claude']);
  assert.equal(reloaded.remove(reviewer.id), true);
  assert.equal(reloaded.remove(reviewer.id), false);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).length, 2);
});

test('A role shows up as a contact with its engine status, and is never shared remotely', () => {
  const base = { ref: 'local:claude', id: 'claude', handle: 'claude', name: 'Claude Code', provider: 'claude', installed: true, authStatus: 'ready', capabilities: ['code'], sharedToRemote: true, hostName: 'PC' };
  const persona = { id: 'abc', name: 'Reviewer', handle: 'reviewer', baseRef: 'local:claude', avatar: { emoji: '', color: 'blue' } };
  const agent = personaAgent(persona, base);
  assert.equal(agent.ref, 'local:persona:abc');
  assert.equal(agent.provider, 'claude');
  assert.equal(agent.authStatus, 'ready');
  assert.equal(agent.sharedToRemote, false);
  assert.equal(agent.remoteShareAllowed, false);
  assert.equal(agent.persona.baseName, 'Claude Code');
  assert.equal(personaAgent(persona, null).authStatus, 'not_installed', 'engine uninstalled -> role unavailable');
});

test('Turn limiter: a role capped at 1 queues its own turns without blocking other agents', async () => {
  const limiter = createTurnLimiter({ getMax: () => 3 });
  const gates = [];
  const started = [];
  const job = (name) => () => new Promise((resolve) => { started.push(name); gates.push({ name, resolve }); });
  const a1 = limiter.run(job('a1'), { key: 'A', keyMax: 1 });
  const a2 = limiter.run(job('a2'), { key: 'A', keyMax: 1 });
  const b1 = limiter.run(job('b1'), { key: 'B' });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(started, ['a1', 'b1'], 'a2 waits for a1; b1 starts anyway');
  assert.equal(limiter.status().queued, 1);
  assert.equal(limiter.status().waiting[0].agentCap, 1);
  gates.find((g) => g.name === 'a1').resolve('done-a1');
  assert.equal(await a1, 'done-a1');
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(started, ['a1', 'b1', 'a2']);
  for (const g of gates) g.resolve();
  await Promise.all([a2, b1]);
  assert.equal(limiter.status().running, 0);
});

/** Router harness: a fake agent runner that records every turn. */
function harness({ mode = 'directed', rounds = 2, reply, pickResponder = null, members = [member('a'), member('b')] } = {}) {
  const store = new ChatStore(':memory:');
  const conv = store.createGroup({ name: 'g', members, mode, rounds, leadRef: members[0].ref });
  const calls = [];
  const router = new GroupRouter({
    chatStore: store,
    pickResponder,
    executeAgentTurn: async (args) => {
      calls.push(args);
      return reply ? reply(args) : `reply from ${args.agentRef}`;
    },
  });
  const agentMessages = () => store.listMessages(conv.id).filter((m) => m.senderType === 'agent');
  return { store, conv, router, calls, agentMessages };
}

test('Roundtable: everyone speaks in turn (lead first); PASS replies are folded; all passing ends early', async () => {
  const round = (args) => Number(args.systemPrompt.match(/round (\d) of/)[1]);
  const h = harness({
    mode: 'roundtable',
    rounds: 3,
    reply: (args) => (round(args) === 1 ? `R1 ${args.agentRef}` : round(args) === 2 && args.agentRef === 'local:b' ? 'more from b' : 'PASS'),
  });
  await h.router.handleUserMessage({ conversationId: h.conv.id, content: 'discuss' });
  assert.deepEqual(h.calls.map((c) => [c.agentRef, round(c)]), [
    ['local:a', 1], ['local:b', 1],
    ['local:a', 2], ['local:b', 2],
    ['local:a', 3], ['local:b', 3],
  ]);
  const msgs = h.agentMessages();
  assert.deepEqual(msgs.map((m) => m.meta?.round), [1, 1, 2, 2, 3, 3]);
  assert.deepEqual(msgs.filter((m) => m.meta?.passed).map((m) => `${m.senderRef}@${m.meta.round}`), ['local:a@2', 'local:a@3', 'local:b@3']);
  assert.ok(msgs.filter((m) => m.meta?.passed).every((m) => m.content === ''), 'a PASS shows as "nothing to add", not as text');
  assert.match(h.store.listMessages(h.conv.id).at(-1).content, /讨论结束/);
  // Later speakers see earlier replies of the same round.
  assert.ok(h.calls[1].messages.some((m) => m.content === 'R1 local:a'));
  // A pass never reaches the next speaker's transcript.
  assert.ok(!h.calls[5].messages.some((m) => m.content === 'PASS'));
});

test('Auto pick: the dispatcher picks one member; an @mention or a quoted agent skips the pick', async () => {
  const picks = [];
  const h = harness({
    mode: 'auto',
    pickResponder: async (args) => {
      picks.push(args.lead.ref);
      return { ref: 'local:b', reason: 'knows tests', how: 'lead' };
    },
  });
  await h.router.handleUserMessage({ conversationId: h.conv.id, content: 'who can fix the tests?' });
  assert.deepEqual(picks, ['local:a'], 'the lead dispatches');
  assert.deepEqual(h.calls.map((c) => c.agentRef), ['local:b']);
  assert.match(h.calls[0].systemPrompt, /picked you/);
  const note = h.store.listMessages(h.conv.id).find((m) => m.senderType === 'system');
  assert.match(note.content, /请 @b 来回答：knows tests/);
  assert.equal(note.meta.pick.ref, 'local:b');

  await h.router.handleUserMessage({ conversationId: h.conv.id, content: '@a your turn' });
  assert.equal(picks.length, 1, 'an @mention needs no dispatcher');
  assert.equal(h.calls.at(-1).agentRef, 'local:a');

  const bReply = h.agentMessages().find((m) => m.senderRef === 'local:b');
  await h.router.handleUserMessage({ conversationId: h.conv.id, content: 'more please', replyToId: bReply.id });
  assert.equal(picks.length, 1, 'quoting an agent addresses it directly');
  assert.equal(h.calls.at(-1).agentRef, 'local:b');
});

test('Dispatcher: parses "@handle - reason", falls back to role keywords, then to the lead', async () => {
  const members = [member('lead'), member('writer'), member('tester')];
  const roles = { 'local:lead': '负责统筹', 'local:writer': '写文档和说明', 'local:tester': '写测试、跑测试、找漏洞' };
  const describe = (m) => roles[m.ref];
  assert.equal(parsePick('@tester - good at QA', members).member.handle, 'tester');
  assert.equal(parsePick('@tester - good at QA', members).reason, 'good at QA');
  assert.equal(parsePick('no idea', members), null);
  assert.equal(keywordPick('帮我跑一下测试', members, describe)?.handle, 'tester');
  assert.equal(keywordPick('完全无关的话', members, describe), null);

  const ok = createResponderPicker({ describe, ask: async ({ systemPrompt }) => (systemPrompt.includes('NODEWEARE DISPATCHER') ? '@writer - docs' : '') });
  assert.deepEqual(await ok({ lead: members[0], members, message: { content: 'x' } }), { ref: 'local:writer', reason: 'docs', how: 'lead' });
  const offline = createResponderPicker({ describe, ask: async () => { throw new Error('offline'); } });
  assert.equal((await offline({ lead: members[0], members, message: { content: '跑测试' } })).ref, 'local:tester');
  assert.deepEqual(await offline({ lead: members[0], members, message: { content: '???' } }), { ref: 'local:lead', reason: '', how: 'fallback' });
});

test('Quote reply: quoting an agent addresses it in @-only groups, and every agent sees the quoted text', async () => {
  const h = harness({ mode: 'directed' });
  await h.router.handleUserMessage({ conversationId: h.conv.id, content: '@b explain the plan' });
  const bReply = h.agentMessages()[0];
  await h.router.handleUserMessage({ conversationId: h.conv.id, content: 'why step 2?', replyToId: bReply.id });
  const last = h.calls.at(-1);
  assert.equal(last.agentRef, 'local:b');
  const asked = last.messages.at(-1).content;
  assert.match(asked, /^> B: reply from local:b\n\nwhy step 2\?$/);

  // A quote must belong to the same conversation.
  const other = h.store.createGroup({ name: 'other', members: [member('a')] });
  const foreign = h.store.addMessage({ conversationId: other.id, senderType: 'agent', senderRef: 'local:a', senderName: 'A', content: 'secret' });
  const { humanMsg } = await h.router.handleUserMessage({ conversationId: h.conv.id, content: '@a hi', replyToId: foreign.id });
  assert.equal(humanMsg.replyToId, null);
});

test('Chat store: list previews, rounds bounds, lead stays a member, roles renamed everywhere', () => {
  const store = new ChatStore(':memory:');
  const g = store.createGroup({ name: 'g', members: [member('a'), member('b')], mode: 'roundtable', rounds: 9, leadRef: 'local:zzz' });
  assert.equal(g.rounds, 3);
  assert.equal(g.leadRef, 'local:a', 'an unknown lead falls back to the first member');
  assert.equal(g.preview, null);
  store.addMessage({ conversationId: g.id, senderType: 'human', senderRef: 'human', senderName: 'Me', content: 'first' });
  store.addMessage({ conversationId: g.id, senderType: 'agent', senderRef: 'local:b', senderName: 'B', content: 'latest words' });
  store.addMessage({ conversationId: g.id, senderType: 'system', senderRef: 'system', senderName: 'Router', content: 'system noise' });
  const listed = store.listConversations().find((c) => c.id === g.id);
  assert.deepEqual({ ...listed.preview, createdAt: 0 }, { senderType: 'agent', senderName: 'B', content: 'latest words', createdAt: 0 });

  const updated = store.updateConversation(g.id, { members: [member('b')], rounds: 0 });
  assert.equal(updated.leadRef, 'local:b', 'removing the lead hands the lead to a remaining member');
  assert.equal(updated.rounds, 3, 'rounds 0 keeps the current value');
  assert.equal(store.updateConversation(g.id, { mode: 'auto' }).mode, 'auto');
  assert.equal(store.updateConversation(g.id, { mode: 'chaos' }).mode, 'auto');

  const dm = store.getOrCreateDm({ ref: 'local:persona:x', handle: 'old', name: 'Old', provider: 'claude' });
  const changed = store.renameMember('local:persona:x', { name: 'New', handle: 'new' });
  assert.deepEqual(changed.map((c) => c.id), [dm.id]);
  assert.equal(store.getConversation(dm.id).name, 'New');
  assert.equal(store.getConversation(dm.id).members[0].handle, 'new');
});

test('Roles over HTTP: create, chat, auto-pick and roundtable groups, member edits, rename, delete', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${host.port}`;
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: JSON_HEADERS, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json() };
  };
  try {
    const created = await call('POST', '/api/personas', {
      name: '审稿人',
      baseRef: 'local:sim-coder',
      instructions: '你是严格的审稿人',
      avatar: { emoji: '🦉', color: 'purple' },
      maxConcurrent: 1,
    });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const persona = created.data.persona;
    const ref = `local:persona:${persona.id}`;
    const contact = created.data.localAgents.find((a) => a.ref === ref);
    assert.equal(contact.authStatus, 'ready');
    assert.equal(contact.installed, true);
    assert.equal(contact.persona.instructions, '你是严格的审稿人');

    assert.equal((await call('POST', '/api/personas', { name: 'x', baseRef: 'local:nope' })).status, 400);
    assert.equal((await call('POST', '/api/personas', { name: 'x', baseRef: 'local:sim-coder', folder: join(tmpdir(), 'no-such-folder-v31') })).status, 400);
    assert.equal((await call('POST', '/api/providers/share', { ref, shared: true })).status, 400, 'roles cannot be shared');

    // One-to-one chat runs on the engine under the role's name.
    const dm = (await call('POST', '/api/conversations/dm', { agentRef: ref })).data.conversation;
    const chat = await call('POST', `/api/conversations/${dm.id}/messages`, { content: '看看这段', wait: true });
    assert.match(chat.data.messages.at(-1).content, /\[Simulated · 审稿人\]/);

    // Rename: the DM title follows.
    await call('POST', '/api/personas', { id: persona.id, name: '严格审稿人' });
    const convs = (await call('GET', '/api/conversations')).data.conversations;
    assert.equal(convs.find((c) => c.id === dm.id).name, '严格审稿人');
    assert.equal(convs.find((c) => c.id === dm.id).preview.senderType, 'agent', 'list rows get a preview without loading messages');

    // Auto pick: the simulated dispatcher hands the question to the other member.
    const group = (await call('POST', '/api/conversations/group', { name: 'team', memberRefs: ['local:sim-coder', ref], mode: 'auto', leadRef: 'local:sim-coder' })).data.conversation;
    const auto = await call('POST', `/api/conversations/${group.id}/messages`, { content: '随便问问', wait: true });
    const autoAgents = auto.data.messages.filter((m) => m.senderType === 'agent');
    assert.equal(autoAgents.length, 1, 'exactly one member answers');
    assert.equal(autoAgents[0].senderRef, ref);
    assert.ok(auto.data.messages.some((m) => m.senderType === 'system' && m.meta?.pick?.ref === ref));

    // Roundtable for 3 rounds: two speak, two add a point, then both pass and the talk ends.
    await call('PATCH', `/api/conversations/${group.id}`, { mode: 'roundtable', rounds: 3 });
    const before = auto.data.messages.length;
    const rt = await call('POST', `/api/conversations/${group.id}/messages`, { content: '一起讨论', wait: true });
    const fresh = rt.data.messages.slice(before);
    assert.deepEqual(fresh.filter((m) => m.senderType === 'agent').map((m) => m.meta?.round), [1, 1, 2, 2, 3, 3]);
    assert.equal(fresh.filter((m) => m.meta?.passed).length, 2);
    assert.match(fresh.at(-1).content, /讨论结束/);

    // Members are edited by ref; dropping the lead hands the lead over.
    const edited = (await call('PATCH', `/api/conversations/${group.id}`, { memberRefs: [ref] })).data.conversation;
    assert.deepEqual(edited.members.map((m) => m.ref), [ref]);
    assert.equal(edited.leadRef, ref);
    assert.equal((await call('PATCH', `/api/conversations/${group.id}`, { memberRefs: [] })).status, 400);
    assert.equal((await call('PATCH', `/api/conversations/${dm.id}`, { memberRefs: ['local:sim-coder'] })).status, 400, 'DMs keep their one member');

    // Delete: the role and its DM go; the group keeps its history.
    const removed = await call('DELETE', `/api/personas/${persona.id}`);
    assert.equal(removed.status, 200);
    assert.ok(!removed.data.localAgents.some((a) => a.ref === ref));
    const after = (await call('GET', '/api/conversations')).data.conversations;
    assert.ok(!after.some((c) => c.id === dm.id));
    assert.ok(after.some((c) => c.id === group.id));
    assert.equal(existsSync(join(process.env.NWB_DATA_DIR, 'personas.json')), false, 'in-memory hosts never write roles to disk');
  } finally {
    await host.stop();
  }
});
