import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Isolate from the developer's real ~/.nodeweare-bridge profile.json
process.env.NWB_DATA_DIR = mkdtempSync(join(tmpdir(), 'nwb-v2-test-'));

const { generateDeviceId, generatePairingPin } = await import('../src/crypto.mjs');
const { scanLocalAgents } = await import('../src/providers/scanner.mjs');
const { ChatStore } = await import('../src/orchestrator/chat-store.mjs');
const { GroupRouter, parseMentions } = await import('../src/orchestrator/group-router.mjs');
const { createNodeWeareHost } = await import('../src/host-server.mjs');
const { BridgeClient } = await import('../src/bridge-client.mjs');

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
    // 1) Bootstrap shows Device ID, pairing link into the mobile app, and Local Agents
    const boot = await (await fetch(`${base}/api/bootstrap`)).json();
    assert.equal(boot.ok, true);
    assert.match(boot.device.deviceId, /^\d{3}-\d{3}-\d{3}$/);
    assert.match(boot.device.pairUrl, /\/m\/#room=nw_[^&]+&key=/);
    assert.ok(boot.localAgents.some((a) => a.ref === 'local:sim-coder'));

    // 2) Pull real loopback E2EE Remote PC (`Remote-GPU-4090`)
    const pull = await (await fetch(`${base}/api/remote/demo-peer`, { method: 'POST', headers: { 'Content-Type': 'application/json' } })).json();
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
    const logout = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    assert.equal(logout.status, 200);
  } finally {
    await host.stop();
  }
});

test('v2 Security & Mobile E2EE: Admin API isolated from public relay, receiver approves remote tasks, mobile syncs & dispatches', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const adminBase = `http://127.0.0.1:${host.port}`;
  const relayBase = `http://127.0.0.1:${host.relayPort}`;
  const relayWs = `ws://127.0.0.1:${host.relayPort}`;

  const mobile = new BridgeClient({
    relayWsUrl: relayWs,
    roomId: host.profile.roomId,
    keyB64: host.profile.keyB64,
    agentId: 'mobile-qa-1',
    agentName: 'Phone QA',
    role: 'mobile',
    tool: 'pwa',
  });
  const remoteCaller = new BridgeClient({
    relayWsUrl: relayWs,
    roomId: host.profile.roomId,
    keyB64: host.profile.keyB64,
    agentId: 'remote-pc-caller',
    agentName: 'Remote PC',
    role: 'agent',
    tool: 'remote-puller',
  });

  try {
    // 1) Public relay MUST isolate Desktop Admin APIs (404) while serving Mobile PWA & offline demo
    assert.notEqual(host.port, host.relayPort, 'Admin port and public relay port must be separated');
    assert.equal((await fetch(`${relayBase}/api/bootstrap`)).status, 404);
    assert.equal((await fetch(`${relayBase}/api/providers/scan`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${relayBase}/api/health`)).status, 200);
    const legacyPwa = await fetch(`${relayBase}/app.html`, { redirect: 'manual' });
    assert.equal(legacyPwa.status, 302, 'v2.0 pairing links still land in the mobile app');
    assert.equal(legacyPwa.headers.get('location'), '/m/');
    const rootRedir = await fetch(`${relayBase}/`, { redirect: 'manual' });
    assert.equal(rootRedir.status, 302);
    assert.equal(rootRedir.headers.get('location'), '/m/');
    assert.equal((await fetch(`${relayBase}/index.html`)).status, 404, 'Desktop UI is never served on the public port');

    // Share local:sim-coder so mobile & remote caller can see it
    await fetch(`${adminBase}/api/providers/share`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'local:sim-coder', shared: true }),
    });

    // 2) Mobile connects over E2EE and receives agent.catalog + sync.snapshot
    let gotCatalog = null;
    let gotSnapshot = null;
    const incomingApprovals = [];
    const taskUpdates = [];
    mobile.on('message', (p) => {
      if (p.kind === 'agent.catalog') gotCatalog = p;
      else if (p.kind === 'sync.snapshot') gotSnapshot = p;
      else if (p.kind === 'approval.request' && p.item) incomingApprovals.push(p.item);
      else if (p.kind === 'task.update') taskUpdates.push(p);
    });

    await mobile.connect();
    await mobile.sendEncrypted({ kind: 'sync.request' });
    await new Promise((r) => setTimeout(r, 150));

    assert.ok(gotCatalog?.agents?.some((a) => a.id === 'sim-coder'), 'Mobile should receive shared agent catalog');
    assert.ok(gotSnapshot && Array.isArray(gotSnapshot.items), 'Mobile should receive sync.snapshot');

    // 3) Receiver-side approval gate intercepts CRITICAL remote turn until mobile rejects/approves
    const turnResults = new Map();
    remoteCaller.on('message', (p) => {
      if (p.kind === 'chat.turn.done') turnResults.set(p.turnId, p);
    });
    await remoteCaller.connect();

    const turnRejectId = crypto.randomUUID();
    await remoteCaller.sendEncrypted({
      kind: 'chat.turn.request',
      turnId: turnRejectId,
      agentId: 'sim-coder',
      messages: [{ role: 'user', content: 'git push --force origin main' }],
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(incomingApprovals.length, 1, 'CRITICAL remote turn must trigger receiver approval on mobile');
    assert.equal(turnResults.has(turnRejectId), false, 'Remote turn must stay blocked before decision');

    await mobile.sendEncrypted({
      kind: 'approval.decision',
      taskId: incomingApprovals[0].id,
      state: 'rejected',
      decisionNote: '禁止强推主干',
      decidedBy: 'mobile-qa-1',
      ts: Date.now(),
    });
    await new Promise((r) => setTimeout(r, 150));
    const rejectedTurn = turnResults.get(turnRejectId);
    assert.ok(rejectedTurn, 'Remote caller should receive turn.done after rejection');
    assert.equal(rejectedTurn.ok, false);
    assert.match(rejectedTurn.error, /禁止强推主干|approval gate/);

    // 4) Mobile direct task dispatch to shared local agent completes over E2EE
    const taskId = crypto.randomUUID();
    await mobile.sendEncrypted({
      kind: 'task.submit',
      item: {
        id: taskId,
        kind: 'task',
        senderId: 'mobile-qa-1',
        targetPeer: 'sim-coder',
        title: 'Inspect unit tests',
        riskLevel: 'LOW',
        state: 'pending',
        payload: { instructions: 'Summarize auth test status' },
      },
    });
    const deadline = Date.now() + 4_000;
    while (
      Date.now() < deadline &&
      !taskUpdates.some((u) => u.taskId === taskId && u.state === 'completed' && u.result?.output)
    ) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.ok(
      taskUpdates.some((u) => u.taskId === taskId && u.state === 'completed' && u.result?.output),
      'Mobile dispatched task should run on shared agent and return completed update',
    );
  } finally {
    await mobile.close();
    await remoteCaller.close();
    await host.stop();
  }
});
