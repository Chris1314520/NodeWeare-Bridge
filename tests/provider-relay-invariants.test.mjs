import test from 'node:test';
import assert from 'node:assert/strict';
import { applySharing } from '../src/providers/scanner.mjs';
import { resolveSpawnTarget } from '../src/providers/runner.mjs';
import { createLocalRelayServer } from '../src/local-relay.mjs';
import { BridgeClient } from '../src/bridge-client.mjs';
import { generateRoomId, generateSecretKey } from '../src/crypto.mjs';

test('Detected but unsupported providers cannot be shared from a stored selection', () => {
  const agents = [
    { ref: 'local:cursor', provider: 'cursor', authStatus: 'unsupported' },
    { ref: 'local:sim-coder', provider: 'simulator', authStatus: 'ready' },
  ];
  assert.deepEqual(applySharing(agents, agents.map((a) => a.ref)).map((a) => a.sharedToRemote), [false, true]);
});

test('Windows script target respects existing PowerShell execution policy', { skip: process.platform !== 'win32' }, () => {
  assert.deepEqual(resolveSpawnTarget('fixture.ps1'), {
    command: 'powershell.exe',
    prefixArgs: ['-NoProfile', '-File', 'fixture.ps1'],
  });
});

test('Relay preserves ordinary catalog delivery to a later connected peer', async () => {
  const relay = createLocalRelayServer({ host: '127.0.0.1', port: 0 });
  const { port } = await relay.start();
  const options = { relayWsUrl: `ws://127.0.0.1:${port}`, roomId: generateRoomId(), keyB64: generateSecretKey(), autoReconnect: false, notifyUrl: '' };
  const sender = new BridgeClient({ ...options, agentId: 'fixture-a' });
  const receiver = new BridgeClient({ ...options, agentId: 'fixture-b' });
  const received = [];
  receiver.on('message', (message) => received.push(message.kind));
  try {
    await sender.connect();
    await sender.sendEncrypted({ kind: 'agent.catalog', agents: [] });
    await new Promise((r) => setTimeout(r, 50));
    await receiver.connect();
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(received.includes('agent.catalog'));
  } finally {
    await receiver.close();
    await sender.close();
    await relay.stop();
  }
});
