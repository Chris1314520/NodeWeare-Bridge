import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createMobileBridge } from '../src/host/mobile-bridge.mjs';
import { createLocalRelayServer } from '../src/local-relay.mjs';
import { BridgeClient } from '../src/bridge-client.mjs';
import { RemotePeerManager } from '../src/orchestrator/remote-manager.mjs';
import { generateRoomId, generateSecretKey } from '../src/crypto.mjs';

test('Phone sync delivers ordinary multi-item history in bounded batches', async () => {
  const items = Array.from({ length: 24 }, (_, i) => ({
    id: `record-${i}`,
    kind: 'task',
    state: 'completed',
    title: `Summary ${i}`,
    payload: { agentName: 'Simulator' },
    result: { output: 'A long project summary. '.repeat(1200) },
  }));
  const client = new EventEmitter();
  const frames = [];
  client.sendEncrypted = async (payload) => { frames.push(payload); };
  const bridge = createMobileBridge({
    approvalStore: { list: (options) => options.state === 'pending' ? [] : items },
    approvalGate: {},
    broadcast: () => {},
    getProfile: () => ({ awayMode: true }),
    getLocalAgents: () => [],
  });
  bridge.attach(client);
  await Promise.all(client.listeners('message').map((listener) => listener({ kind: 'sync.request', requestId: 'fixture-request' }, { senderRole: 'mobile' })));
  assert.ok(frames.length > 1);
  assert.ok(frames.every((frame) => Buffer.byteLength(JSON.stringify(frame), 'utf8') <= 25_000));
  assert.deepEqual(frames.flatMap((frame) => frame.items.map((item) => item.id)), items.map((item) => item.id));
  assert.ok(frames.every((frame) => frame.awayMode));
  assert.ok(frames.every((frame) => frame.requestId === 'fixture-request'));
  assert.equal(frames.at(-1).snapshotComplete, true);
  assert.ok(frames.slice(0, -1).every((frame) => frame.snapshotComplete === false));
  await bridge.clear();
});

test('Native companion receives a matching catalog and complete snapshot through the local relay', async () => {
  const relay = createLocalRelayServer({ host: '127.0.0.1', port: 0 });
  const { port } = await relay.start();
  const relayWsUrl = `ws://127.0.0.1:${port}`;
  const profile = { deviceId: '111-222-333', hostName: 'Fixture desktop', roomId: generateRoomId(), keyB64: generateSecretKey() };
  const agent = { id: 'fixture-sim', name: 'Fixture simulator', handle: 'sim', provider: 'simulator', authStatus: 'ready', sharedToRemote: true };
  const manager = new RemotePeerManager({ profile, getLocalAgents: () => [agent] });
  const bridge = createMobileBridge({
    approvalStore: { list: () => [] }, approvalGate: {}, broadcast: () => {},
    getLocalAgents: () => [agent], getProfile: () => profile,
  });
  const mobile = new BridgeClient({ relayWsUrl, roomId: profile.roomId, keyB64: profile.keyB64, agentId: 'mobile-fixture', role: 'mobile', tool: 'iOS fixture', autoReconnect: false, notifyUrl: '' });
  const replies = [];
  mobile.on('message', (payload) => { if (payload.requestId === 'current-sync') replies.push(payload); });
  try {
    await manager.startHostRoom(relayWsUrl);
    bridge.attach(manager.hostClient);
    await mobile.connect();
    await mobile.sendEncrypted({ kind: 'sync.request', requestId: 'current-sync' });
    for (let i = 0; i < 40 && replies.length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 25));
    const catalog = replies.find((message) => message.kind === 'agent.catalog');
    const snapshot = replies.find((message) => message.kind === 'sync.snapshot');
    assert.equal(catalog?.agents[0]?.id, agent.id);
    assert.equal(snapshot?.snapshotComplete, true);
  } finally {
    await mobile.close();
    await bridge.clear();
    await manager.stopHostRoom();
    manager.turnStore.close();
    await relay.stop();
  }
});
