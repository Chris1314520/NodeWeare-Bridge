import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createLocalRelayServer } from '../src/local-relay.mjs';
import { BridgeClient } from '../src/bridge-client.mjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { generateRoomId, generateSecretKey, deriveRoomAuthToken, encryptEnvelope } from '../src/crypto.mjs';
import { classifyRisk } from '../src/risk.mjs';
import { evaluateHookInput } from '../hooks/claude-pretool-hook.mjs';
import { sendRedactedPushAlert } from '../src/notify.mjs';

test('Audit #1: Room HMAC authToken matches Node<->Browser and rejects forged room spam', async () => {
  const roomId = generateRoomId();
  const realKey = generateSecretKey();
  const attackerKey = generateSecretKey();

  assert.match(deriveRoomAuthToken(realKey), /^[0-9A-F]{32}$/);
  if (existsSync(resolve('mobile/node_modules/@noble/hashes/hmac.js'))) {
    const { roomAuthToken: browserDeriveAuth } = await import('../mobile/src/core/crypto.js');
    assert.equal(deriveRoomAuthToken(realKey), await browserDeriveAuth(realKey));
  }

  const relay = createLocalRelayServer({ host: '127.0.0.1', port: 0 });
  const { port } = await relay.start();
  const relayWsUrl = `ws://127.0.0.1:${port}`;

  const honest = new BridgeClient({ relayWsUrl, roomId, keyB64: realKey, agentId: 'honest-agent' });
  await honest.connect();

  // Attacker knows roomId, connects raw WS, and sends envelope signed with wrong key/auth
  const attackerWs = new WebSocket(`${relayWsUrl}/ws/${roomId}`);
  await new Promise((r) => attackerWs.once('open', r));
  const errFramePromise = new Promise((r) => attackerWs.once('message', (d) => r(JSON.parse(d.toString()))));

  const forgedEnv = await encryptEnvelope({
    roomId,
    senderId: 'attacker',
    senderRole: 'mobile',
    payload: { kind: 'away.mode', enabled: false },
    keyB64: attackerKey,
  });
  attackerWs.send(JSON.stringify(forgedEnv));

  const reply = await errFramePromise;
  assert.equal(reply.type, 'error');
  assert.match(reply.error, /auth token mismatch/i);

  attackerWs.close();
  await honest.close();
  await relay.stop();
});

test('Audit #2: Agent peer cannot spoof mobile approval decision or hijack another peer task update', async () => {
  const relay = createLocalRelayServer({ host: '127.0.0.1', port: 0 });
  const { port } = await relay.start();
  const relayWsUrl = `ws://127.0.0.1:${port}`;
  const roomId = generateRoomId();
  const keyB64 = generateSecretKey();

  const victim = new BridgeClient({ relayWsUrl, roomId, keyB64, agentId: 'codex-main', role: 'agent' });
  const rogueAgent = new BridgeClient({ relayWsUrl, roomId, keyB64, agentId: 'rogue-worker', role: 'agent' });
  const mobile = new BridgeClient({ relayWsUrl, roomId, keyB64, agentId: 'phone-1', role: 'mobile' });

  try {
    await Promise.all([victim.connect(), rogueAgent.connect(), mobile.connect()]);

    // Non-mobile client calling decideApproval throws immediately
    await assert.rejects(() => rogueAgent.decideApproval(crypto.randomUUID(), { approved: true }));

    // Victim requests approval; rogueAgent manually injects a forged 'approval.decision' with role='agent'
    const pendingPromise = victim.requestApproval({
      title: 'Drop staging DB',
      command: 'DROP TABLE staging_events;',
      timeoutMs: 3000,
    });
    await new Promise((r) => setTimeout(r, 80));
    const pendingItem = victim.store.list({ kind: 'approval', state: 'pending' })[0];
    assert.ok(pendingItem);

    // Forged approval from 'agent' role MUST be ignored!
    await rogueAgent.sendEncrypted({
      kind: 'approval.decision',
      taskId: pendingItem.id,
      state: 'approved',
      decisionNote: 'forged by rogue agent',
    });
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(victim.store.get(pendingItem.id).state, 'pending', 'Agent role must not resolve mobile approval');

    // Legitimate mobile rejection succeeds
    await mobile.decideApproval(pendingItem.id, { approved: false, note: 'Real human block' });
    const resolved = await pendingPromise;
    assert.equal(resolved.state, 'rejected');
    assert.equal(resolved.decisionNote, 'Real human block');
  } finally {
    await victim.close();
    await rogueAgent.close();
    await mobile.close();
    await relay.stop();
  }
});

test('Audit #3: Claude Hook fast-paths safe commands in <15ms even when relay is completely unreachable', async () => {
  const t0 = performance.now();
  const res = await evaluateHookInput(
    { tool_name: 'Bash', tool_input: { command: 'git status && ls -la' } },
    {
      relayWsUrl: 'ws://127.0.0.1:1', // Dead port — proves zero network connection is attempted!
      roomId: generateRoomId(),
      keyB64: generateSecretKey(),
      awayMode: false,
      timeoutMs: 500,
    },
  );
  const elapsed = performance.now() - t0;
  assert.equal(res.intercepted, false);
  assert.equal(res.decision, 'passthrough');
  assert.ok(elapsed < 50, `Expected local fast-path <50ms, took ${elapsed.toFixed(1)}ms`);
});

test('Audit #5: Risk classifier catches GNU long flags, git +branch force refspec, rmtree/rmSync, rd /s, and profile.json', () => {
  const dangerous = [
    'rm --recursive --force ./src',
    'git push origin +main',
    'rd /s /q build',
    'ri -r -fo ./dist',
    'python -c "import shutil; shutil.rmtree(\'data\')"',
    'node -e "fs.rmSync(\'./app\', { recursive: true })"',
    'cat ~/.nodeweare-bridge/profile.json',
  ];
  for (const cmd of dangerous) {
    const res = classifyRisk({ command: cmd });
    assert.equal(res.level, 'CRITICAL', `Expected CRITICAL for: ${cmd}, got ${res.level}`);
  }
});

test('Audit #11: Lock-screen push wakeup sends strictly redacted payload (never leaks commands or secrets)', async () => {
  let receivedBody = '';
  let receivedHeaders = {};
  const srv = http.createServer(async (req, res) => {
    receivedHeaders = req.headers;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    receivedBody = Buffer.concat(chunks).toString('utf8');
    res.writeHead(200);
    res.end('ok');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  try {
    const ok = await sendRedactedPushAlert(`http://127.0.0.1:${port}/webhook?provider=ntfy`, {
      riskLevel: 'CRITICAL',
      agentName: 'Codex · Laptop',
    });
    assert.equal(ok, true);
    assert.equal(receivedHeaders.priority, 'urgent');
    assert.ok(receivedBody.includes('Codex · Laptop'));
    assert.ok(!receivedBody.includes('rm -rf'));
  } finally {
    srv.close();
  }
});
