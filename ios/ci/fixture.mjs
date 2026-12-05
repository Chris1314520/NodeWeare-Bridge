// A disposable, local-only host for native UI tests. No real models, secrets or files.
import { createLocalRelayServer } from '../../src/local-relay.mjs';
import { RemotePeerManager } from '../../src/orchestrator/remote-manager.mjs';
import { createMobileBridge } from '../../src/host/mobile-bridge.mjs';

const profile = {
  deviceId: '111-222-333', hostName: 'NodeWeare Demo PC',
  roomId: 'nw_fixture2026', keyB64: 'KioqKioqKioqKioqKioqKioqKioqKioqKioqKioqKio',
  awayMode: false,
};
const agents = [{
  id: 'fixture-sim', handle: 'demo', name: 'Demo Agent', provider: 'simulator',
  model: 'Fixture', authStatus: 'ready', sharedToRemote: true,
}];
const activity = [{
  id: 'd0c4064c-257b-4eee-988a-fd965cb125b4', kind: 'task', title: 'Sample workspace review',
  state: 'completed', riskLevel: 'LOW', createdAt: Date.now(), payload: { agentName: 'Demo Agent' },
}];
const relay = createLocalRelayServer({ host: '127.0.0.1', port: 8790, publicOnly: true });
const manager = new RemotePeerManager({
  profile, getLocalAgents: () => agents,
  runLocalAgentTurn: async ({ onDelta }) => {
    const output = 'Fixture reply: Native E2EE chat is working.';
    onDelta(output);
    return output;
  },
});
const bridge = createMobileBridge({
  approvalStore: { list: (filter) => filter.state === 'pending' ? [] : activity },
  approvalGate: {}, getProfile: () => profile, getLocalAgents: () => agents, broadcast: () => {},
});
await relay.start();
await manager.startHostRoom('ws://127.0.0.1:8790');
bridge.attach(manager.hostClient);
console.log('FIXTURE_READY');

process.once('SIGTERM', async () => {
  await bridge.clear();
  await manager.stopHostRoom();
  manager.turnStore.close();
  await relay.stop();
  process.exit(0);
});
