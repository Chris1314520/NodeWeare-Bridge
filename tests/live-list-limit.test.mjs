import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatStore } from '../src/orchestrator/chat-store.mjs';
import { createLiveFeed, compactConversation } from '../src/host/live-feed.mjs';

test('phone list matches full ranking and decodes only the returned conversations', async () => {
  const store = new ChatStore();
  try {
    const ids = [];
    for (let i = 0; i < 110; i++) {
      const conv = store.getOrCreateDm({ ref: 'fixture-' + i, name: 'Fixture ' + i, handle: 'fixture' });
      ids.push(conv.id);
      store.addMessage({ conversationId: conv.id, senderType: 'human', senderName: 'User', senderRef: 'user', content: 'visible ' + i });
      store.addMessage({ conversationId: conv.id, senderType: 'system', senderName: 'Sys', senderRef: 'sys', content: 'not in preview' });
      store.addMessage({ conversationId: conv.id, senderType: 'agent', senderName: 'Agent', senderRef: 'bot', content: '' });
      store.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(Math.floor(i / 4), conv.id);
    }
    for (const busyIds of [[], [ids[0], ids[0], ids[9], 'absent'], ids.slice(0, 71)]) {
      const busy = new Set(busyIds);
      const expected = store.listConversations().map((c) => compactConversation(c, busy.has(c.id)))
        .sort((a, b) => Number(b.busy) - Number(a.busy) || b.updatedAt - a.updatedAt).slice(0, 40);
      const decode = store._decodeConv;
      let count = 0;
      store._decodeConv = (row) => { count++; return decode.call(store, row); };
      const frames = [];
      const feed = createLiveFeed({ chatStore: store, groupRouter: { listBusy: () => busyIds },
        enabled: () => true, send: (frame) => frames.push(frame) });
      try {
        await feed.handle({ kind: 'live.request', requestId: 'fixture' }, { senderRole: 'mobile' });
        assert.deepEqual(frames.flatMap((f) => f.conversations), expected);
        assert.equal(frames.at(-1).done, true);
        assert.equal(count, 40);
      } finally {
        feed.clear();
        store._decodeConv = decode;
      }
    }
  } finally {
    store.close();
  }
});

test('empty and short phone lists are not padded; equal timestamps retain insertion order', () => {
  const store = new ChatStore();
  try {
    assert.deepEqual(store.listLiveConversations([], 40), []);
    for (const ref of ['z', 'x', 'y']) store.getOrCreateDm({ ref, name: ref, handle: ref });
    store.db.exec('UPDATE conversations SET updated_at = 7');
    assert.deepEqual(store.listLiveConversations(['dm_y'], 40).map(c => c.id), ['dm_y', 'dm_z', 'dm_x']);
  } finally {
    store.close();
  }
});
