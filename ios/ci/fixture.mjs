// A disposable, local-only host for native UI tests. No real models, secrets or files.
import { createLocalRelayServer } from '../../src/local-relay.mjs';
import { RemotePeerManager } from '../../src/orchestrator/remote-manager.mjs';
import { createMobileBridge } from '../../src/host/mobile-bridge.mjs';
import { createLiveFeed } from '../../src/host/live-feed.mjs';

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

// One conversation on "this computer", with an agent that is still working on it.
const started = Date.now() - 60_000;
const conversation = {
  id: 'conv-demo', name: 'Tidy the demo folder', kind: 'task',
  members: [{ name: 'Demo Agent' }], workspace: { computer: true, cwd: '/Users/demo' },
  updatedAt: Date.now(), preview: { content: 'Fixture reply: live view is working.' },
};
const messages = [
  { id: 'm1', conversationId: 'conv-demo', senderName: 'You', senderType: 'human', status: 'done', createdAt: started, content: 'Tidy up the demo folder.' },
  {
    id: 'm2', conversationId: 'conv-demo', senderName: 'Demo Agent', senderType: 'agent', status: 'streaming', createdAt: started + 2000,
    content: 'Fixture reply: live view is working.',
    meta: {
      todos: [
        { content: 'List the files', status: 'completed' },
        { content: 'Group them by type', activeForm: 'Grouping files by type', status: 'in_progress' },
        { content: 'Write a summary', status: 'pending' },
      ],
      tools: [
        { id: 't1', name: 'Bash', summary: 'ls -la', status: 'done' },
        { id: 't3', name: 'Write', kind: 'edit', summary: 'Documents/summary.md', status: 'done' },
        { id: 't2', name: 'Read', summary: 'notes.txt', status: 'running' },
      ],
    },
  },
];
let busy = true;
const chatStore = {
  listConversations: () => [{ ...conversation }],
  listLiveConversations: () => [{ ...conversation }],
  getConversation: (id) => (id === conversation.id ? { ...conversation } : null),
  listMessages: (id) => (id === conversation.id ? messages : []),
  getMessage: (id) => messages.find((m) => m.id === id) || null,
};
const groupRouter = {
  listBusy: () => (busy ? [conversation.id] : []),
  stop: (id) => {
    if (id !== conversation.id || !busy) return false;
    busy = false;
    messages[1].status = 'stopped';
    // Like the real host: the stop updates the message and the conversation.
    queueMicrotask(() => {
      liveFeed.onEvent({ type: 'message.updated', message: messages[1] });
      liveFeed.onEvent({ type: 'conversation.busy', id });
    });
    return true;
  },
};

const relay = createLocalRelayServer({ host: '127.0.0.1', port: 8790, publicOnly: true });
const manager = new RemotePeerManager({
  profile, getLocalAgents: () => agents,
  runLocalAgentTurn: async () => '',
});
const liveFeed = createLiveFeed({
  chatStore, groupRouter, enabled: () => true,
  send: (payload) => manager.hostClient?.sendEncrypted(payload, { ephemeral: true }),
});
const bridge = createMobileBridge({
  approvalStore: { list: (filter) => filter.state === 'pending' ? [] : activity },
  approvalGate: {}, getProfile: () => profile, getLocalAgents: () => agents, broadcast: () => {},
  liveFeed,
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
