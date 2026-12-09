import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatStore } from '../src/orchestrator/chat-store.mjs';
import { buildRoutes, createRouter } from '../src/host/routes.mjs';

function fixture(t, count) {
  const db = new ChatStore();
  t.after(() => db.close());
  const make = (ref) => db.getOrCreateDm({ ref, name: ref, handle: ref }).id;
  const id = make('archive'), other = make('unrelated');
  const insert = (i, conversationId = id) => db.addMessage({ conversationId, id: 'm' + i, senderRef: 'user', senderType: 'human',
    senderName: i === 2 ? 'ŁÓDŹ' : 'Author', content: i < 3 ? '古い_100% ' + i : 'row ' + i });
  for (let i = 0; i < count; i++) insert(i);
  // Three timestamps including a tie larger than one page, with non-monotone insertion times.
  db.db.exec('UPDATE messages SET created_at = rowid % 3');
  insert('unrelated', other);
  const route = createRouter(buildRoutes({ chatStore: db }), {});
  const get = async (path) => {
    let out;
    assert.ok(await route({ method: 'GET' }, {}, new URL(path, 'http://localhost'), (_res, status, json) => { assert.equal(status, 200); out = json; }));
    assert.equal(out.ok, true);
    return out;
  };
  const page = (before = null, q = '', conv = id) => {
    const params = new URLSearchParams({ q });
    if (before !== null) params.set('before', before);
    return get('/api/conversations/' + encodeURIComponent(conv) + '/history?' + params);
  };
  const expected = db.db.prepare('SELECT id FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC').all(id).map((r) => r.id);
  return { id, other, db, insert, page, get, expected };
}

test('actual routes: initial 200 / explicit 300 unchanged; archive has 453 ordered unique rows despite clock skew and mid-walk arrival', async (t) => {
  const f = fixture(t, 453);
  assert.deepEqual((await f.get('/api/conversations/' + f.id + '/messages')).messages.map((m) => m.id), f.expected.slice(-200));
  assert.equal((await f.get('/api/conversations/' + f.id + '/messages?limit=999')).messages.length, 300);
  const parts = [], cursors = new Set();
  let before = null;
  do {
    const p = await f.page(before);
    parts.unshift(p.messages.map((m) => m.id));
    if (p.nextBefore) { assert.ok(!cursors.has(p.nextBefore)); cursors.add(p.nextBefore); }
    if (before === null) {
      f.insert('midwalk');
      f.db.db.prepare('UPDATE messages SET created_at = -1 WHERE id = ?').run('mmidwalk');
    }
    before = p.nextBefore;
  } while (before);
  assert.deepEqual(parts.flat(), f.expected);
  assert.deepEqual(parts.map((p) => p.length), [53, 100, 100, 100, 100]);
  assert.equal(new Set(parts.flat()).size, 453);
});

test('search is Unicode/literal, returns no unrelated rows, and still advances through empty candidate pages', async (t) => {
  const f = fixture(t, 451);
  f.db.db.exec('UPDATE messages SET created_at = 8');
  for (const [q, ids] of [['古い_100%', ['m0','m1','m2']], [' łódź  ', ['m2']], ['DOES NOT EXIST', []]]) {
    const found = [];
    let before = null, requests = 0;
    do {
      const p = await f.page(before, q);
      if (requests++ === 0) { assert.equal(p.messages.length, 0); assert.ok(p.nextBefore); }
      found.unshift(...p.messages.map((m) => m.id));
      before = p.nextBefore;
      assert.ok(requests <= 5);
    } while (before);
    assert.equal(requests, 5);
    assert.deepEqual(found, ids);
  }
});

test('a malformed/wrong-conversation cursor fails 400; conversation removed mid-walk fails 404', async (t) => {
  const f = fixture(t, 101);
  const { nextBefore } = await f.page();
  for (const cursor of ['', '@', 'e30', Buffer.from(JSON.stringify([f.id, 100, 5, 200])).toString('base64url')]) {
    await assert.rejects(f.page(cursor), (e) => e.status === 400);
  }
  await assert.rejects(f.page(nextBefore, '', f.other), (e) => e.status === 400);
  f.db.deleteConversation(f.id);
  await assert.rejects(f.page(nextBefore), (e) => e.status === 404);
});

test('empty, first, and final page boundaries return the exact terminal cursor', async (t) => {
  for (const n of [0, 1, 99, 100, 101, 200, 201]) {
    const f = fixture(t, n), ids = [];
    let p = await f.page(), calls = 1;
    ids.unshift(...p.messages.map((m) => m.id));
    while (p.nextBefore !== null) {
      p = await f.page(p.nextBefore);
      ids.unshift(...p.messages.map((m) => m.id));
      assert.ok(++calls < 5);
    }
    assert.equal(calls, Math.max(1, Math.ceil(n / 100)));
    assert.deepEqual(ids, f.expected);
  }
});
