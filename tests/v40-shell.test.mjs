/**
 * v4.0: "New chat" opens a brand-new conversation with an agent (several per agent), titled from its
 * first message; the standing chat from the profile card is unchanged; deleting a role removes all of
 * its one-to-one chats; renaming a role leaves chats with their own title alone.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NWB_DATA_DIR = mkdtempSync(join(tmpdir(), 'nwb-v40-'));

const { ChatStore } = await import('../src/orchestrator/chat-store.mjs');
const { createNodeWeareHost } = await import('../src/host-server.mjs');

const JSON_HEADERS = { 'Content-Type': 'application/json' };

test('Chat store: fresh chats sit beside the standing chat and keep an auto title flag until cleared', () => {
  const store = new ChatStore(':memory:');
  const agent = { ref: 'local:sim-coder', handle: 'sim-coder', name: 'Sim-Coder', provider: 'simulator' };
  const standing = store.getOrCreateDm(agent);
  assert.equal(store.getOrCreateDm(agent).id, standing.id, 'the standing chat is reused');
  assert.equal(standing.autoTitle, false);
  const a = store.createChat(agent);
  const b = store.createChat(agent);
  assert.notEqual(a.id, b.id);
  assert.equal(a.kind, 'dm');
  assert.equal(a.autoTitle, true);
  store.clearAutoTitle(a.id);
  assert.equal(store.getConversation(a.id).autoTitle, false);

  // A role rename follows chats still called after the agent, not ones with their own title.
  store.updateConversation(b.id, { name: '修登录页' });
  const changed = store.renameMember('local:sim-coder', { name: 'Sim-2', handle: 'sim-2' });
  assert.equal(changed.length, 3);
  assert.equal(store.getConversation(standing.id).name, 'Sim-2');
  assert.equal(store.getConversation(b.id).name, '修登录页');
  assert.equal(store.getConversation(b.id).members[0].name, 'Sim-2');
  store.close();
});

test('New chat over HTTP: fresh chats get titled by the first message; a role takes all its chats with it', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${host.port}`;
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: JSON_HEADERS, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json() };
  };
  try {
    const standing = (await call('POST', '/api/conversations/dm', { agentRef: 'local:sim-coder' })).data.conversation;
    const fresh = (await call('POST', '/api/conversations/dm', { agentRef: 'local:sim-coder', fresh: true })).data.conversation;
    assert.notEqual(fresh.id, standing.id);
    assert.equal(fresh.name, 'Sim-Coder [Demo]', 'named after the agent until the first message');

    const reply = await call('POST', `/api/conversations/${fresh.id}/messages`, { content: '帮我写一个排序函数\n要稳定排序', wait: true });
    assert.equal(reply.status, 200, JSON.stringify(reply.data));
    let convs = (await call('GET', '/api/conversations')).data.conversations;
    assert.equal(convs.find((c) => c.id === fresh.id).name, '帮我写一个排序函数');
    await call('POST', `/api/conversations/${fresh.id}/messages`, { content: '再加个测试', wait: true });
    convs = (await call('GET', '/api/conversations')).data.conversations;
    assert.equal(convs.find((c) => c.id === fresh.id).name, '帮我写一个排序函数', 'only the first message titles the chat');
    assert.equal(convs.find((c) => c.id === standing.id).name, 'Sim-Coder [Demo]', 'the standing chat is not auto-titled');

    // A role's standing chat and fresh chats all go when the role is deleted.
    const persona = (await call('POST', '/api/personas', { name: '助手', baseRef: 'local:sim-coder' })).data.persona;
    const ref = `local:persona:${persona.id}`;
    const roleChats = [
      (await call('POST', '/api/conversations/dm', { agentRef: ref })).data.conversation.id,
      (await call('POST', '/api/conversations/dm', { agentRef: ref, fresh: true })).data.conversation.id,
      (await call('POST', '/api/conversations/dm', { agentRef: ref, fresh: true })).data.conversation.id,
    ];
    assert.equal(new Set(roleChats).size, 3);
    assert.equal((await call('DELETE', `/api/personas/${persona.id}`)).status, 200);
    convs = (await call('GET', '/api/conversations')).data.conversations;
    assert.ok(roleChats.every((id) => !convs.some((c) => c.id === id)));
    assert.ok(convs.some((c) => c.id === fresh.id), 'other agents keep their chats');
  } finally {
    await host.stop();
  }
});
