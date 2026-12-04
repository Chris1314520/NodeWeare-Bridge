import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDeviceId, generatePairingPin } from '../src/crypto.mjs';
import { scanLocalAgents } from '../src/providers/scanner.mjs';
import { ChatStore } from '../src/orchestrator/chat-store.mjs';
import { GroupRouter, parseMentions } from '../src/orchestrator/group-router.mjs';
import { createNodeWeareHost } from '../src/host-server.mjs';

test('v2 Device ID & 6-digit Pairing PIN formats are ToDesk-style clean', () => {
  const devId = generateDeviceId('test-seed');
  assert.match(devId, /^\d{3}-\d{3}-\d{3}$/);
  assert.equal(generateDeviceId('test-seed'), devId, 'Deterministic from seed');
  assert.match(generatePairingPin(), /^\d{6}$/);
});

test('v2 Local Agent Scanner detects installed CLIs safely without leaking raw secrets', async () => {
  const agents = await scanLocalAgents();
  assert.ok(agents.length >= 6);
  const sim = agents.find((a) => a.ref === 'local:sim-coder');
  assert.equal(sim.authStatus, 'ready');
  for (const a of agents) {
    assert.equal('apiKey' in a, false, 'Raw API key must never be returned to UI');
  }
});

test('v2 GroupRouter enforces @directed anti-token-burn, coordinator delegation, handoff hop-cap, and redline gate', async () => {
  const store = new ChatStore(':memory:');
  const members = [
    { ref: 'local:codex', handle: 'codex', name: 'Codex Local', origin: 'local', hostName: 'PC-A', provider: 'codex' },
    { ref: 'remote:pc2:gpu', handle: 'gpu-4090', name: 'GPU Remote', origin: 'remote', hostName: 'PC-B', provider: 'ollama' },
  ];

  // Mention parsing
  assert.deepEqual(
    parseMentions('Hey @gpu-4090 check this after @codex', members).map((m) => m.handle),
    ['gpu-4090', 'codex'],
  );

  // 1) Directed mode without @mention -> zero agent calls, polite hint
  let called = [];
  const gDirected = store.createGroup({ name: 'Dev Room', members, mode: 'directed' });
  const router = new GroupRouter({
    chatStore: store,
    executeAgentTurn: async ({ agentRef }) => {
      called.push(agentRef);
      if (agentRef === 'local:codex') return 'Delegated to @gpu-4090 for testing.';
      return 'Tests passed, handing back to @codex.';
    },
    requestApprovalGate: async ({ risk }) => ({ approved: false, note: `Blocked ${risk.level}` }),
  });

  await router.handleUserMessage({ conversationId: gDirected.id, content: 'hello everyone' });
  assert.equal(called.length, 0, 'Directed mode without @ must not wake agents');

  await router.handleUserMessage({ conversationId: gDirected.id, content: '@gpu-4090 run bench' });
  assert.deepEqual(called, ['remote:pc2:gpu']);

  // 2) Coordinator mode -> Lead delegates to @gpu-4090 -> Lead synthesizes
  called = [];
  const gCoord = store.createGroup({ name: 'Coord Room', members, mode: 'coordinator', leadRef: 'local:codex' });
  await router.handleUserMessage({ conversationId: gCoord.id, content: 'Ship feature X' });
  assert.deepEqual(called, ['local:codex', 'remote:pc2:gpu', 'local:codex']);

  // 3) Handoff mode with ping-pong bots MUST halt at maxAutoHops = 2
  called = [];
  const gHandoff = store.createGroup({ name: 'Pipe Room', members, mode: 'handoff', leadRef: 'local:codex', maxAutoHops: 2 });
  await router.handleUserMessage({ conversationId: gHandoff.id, content: '@codex start pipeline' });
  assert.equal(called.length, 2, 'Handoff must enforce strict maxAutoHops cap');
  const msgs = store.listMessages(gHandoff.id);
  assert.ok(msgs.some((m) => m.senderType === 'system' && m.content.includes('上限')));

  // 4) Redline approval gate blocks CRITICAL commands before calling agent
  called = [];
  await router.handleUserMessage({ conversationId: gDirected.id, content: '@codex git push --force origin main' });
  assert.equal(called.length, 0, 'CRITICAL command must be blocked when approval gate rejects');
  store.close();
});

test('v2 Full Host Server: Local + Remote E2EE Agent Pulling, 1-on-1 DM, Mixed Group Chat & Account Login', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${host.port}`;

  try {
    // 1) Bootstrap shows Device ID, 6-digit PIN, and Local Agents
    const boot = await (await fetch(`${base}/api/bootstrap`)).json();
    assert.equal(boot.ok, true);
    assert.match(boot.device.deviceId, /^\d{3}-\d{3}-\d{3}$/);
    assert.match(boot.device.pairingPin, /^\d{6}$/);
    assert.ok(boot.localAgents.some((a) => a.ref === 'local:sim-coder'));

    // 2) Pull real loopback E2EE Remote PC (`Remote-GPU-4090`)
    const pull = await (await fetch(`${base}/api/remote/demo-peer`, { method: 'POST' })).json();
    assert.equal(pull.ok, true);
    assert.equal(pull.remoteAgents.length, 1);
    const remoteAgent = pull.remoteAgents[0];
    assert.equal(remoteAgent.origin, 'remote');

    // 3) 1-on-1 DM with Remote Agent over real AES-256-GCM E2EE!
    const dmRes = await (
      await fetch(`${base}/api/conversations/dm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentRef: remoteAgent.ref }),
      })
    ).json();
    assert.equal(dmRes.conversation.kind, 'dm');

    const dmChat = await (
      await fetch(`${base}/api/conversations/${encodeURIComponent(dmRes.conversation.id)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'Ping remote GPU agent!', wait: true }),
      })
    ).json();
    assert.ok(dmChat.messages.some((m) => m.senderType === 'agent' && m.content.includes('Remote-GPU-4090')));

    // 4) Mixed Local + Remote Group Chat in Coordinator mode!
    const grpRes = await (
      await fetch(`${base}/api/conversations/group`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Local + Remote Squad',
          memberRefs: ['local:sim-coder', remoteAgent.ref],
          mode: 'coordinator',
          leadRef: 'local:sim-coder',
        }),
      })
    ).json();

    const grpChat = await (
      await fetch(`${base}/api/conversations/${encodeURIComponent(grpRes.conversation.id)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'Review auth module and run GPU bench', wait: true }),
      })
    ).json();
    const agentSenders = new Set(grpChat.messages.filter((m) => m.senderType === 'agent').map((m) => m.senderRef));
    assert.ok(agentSenders.has('local:sim-coder'), 'Local coordinator should respond');
    assert.ok(agentSenders.has(remoteAgent.ref), 'Remote GPU agent should execute delegated subtask over E2EE');

    // 5) Local Account Sign-in & Sign-out
    const login = await (
      await fetch(`${base}/api/auth/login-local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Chris' }),
      })
    ).json();
    assert.equal(login.account.name, 'Chris');
    await fetch(`${base}/api/auth/logout`, { method: 'POST' });
  } finally {
    await host.stop();
  }
});
