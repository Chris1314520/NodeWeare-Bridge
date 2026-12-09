// Run using Node 22.12+ with: node --experimental-strip-types --test ui/tests/history.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { historyText, findHistoryPage } from '../src/lib/history.ts';
import { ChatStore } from '../../src/orchestrator/chat-store.mjs';

const signal = () => new AbortController().signal;
function conversation(t) {
  const s = new ChatStore();
  t.after(() => s.close());
  const id = s.getOrCreateDm({ ref: 'fixture', name: 'Fixture', handle: 'fixture' }).id;
  const expected = [];
  for (let n = 0; n < 453; n++) {
    const m = s.addMessage({ id: 'm' + n, conversationId: id, senderType: 'human', senderName: 'User', senderRef: 'user',
      content: (n === 0 || n === 452 ? 'target ' : '') + 'row #' + n });
    expected.push({ ...m, createdAt: 42 });
  }
  s.db.exec('UPDATE messages SET created_at = 42');
  return { expected, load: (q = '') => async (before) => s.historyPage(id, before, q) };
}

test('actual copy / Markdown contain all 453 chronological bodies, including tied first/last', async (t) => {
  const { expected, load } = conversation(t);
  assert.equal(await historyText(load(), signal(), 'copy', 'Name'), expected.map((m) => 'User:\n' + m.content).join('\n\n'));
  assert.equal(await historyText(load(), signal(), 'export', 'Name'), ['# Name', ...expected.map((m) =>
    '## User · 1970-01-01T00:00:00.042Z · done\n\n' + m.content)].join('\n\n'));
});

test('search navigates from newest hit to oldest across empty pages, and reports true absence only at EOF', async (t) => {
  const { load } = conversation(t);
  const first = await findHistoryPage(load('target'), null, signal());
  assert.deepEqual(first.messages.map((m) => m.id), ['m452']);
  const last = await findHistoryPage(load('target'), first.nextBefore, signal());
  assert.deepEqual(last.messages.map((m) => m.id), ['m0']);
  assert.equal(last.nextBefore, null);
  assert.deepEqual(await findHistoryPage(load('no such text'), null, signal()), { messages: [], nextBefore: null });
});

test('mid-read failure, incomplete response, and repeating cursor never yield a partial copy/export or false empty search', async () => {
  let requests;
  const bad = [
    (before) => before ? Promise.reject(new Error('offline')) : { messages: [], nextBefore: 'advance' },
    () => ({ messages: [] }), () => null, () => ({ messages: [], nextBefore: 'loop' }),
  ];
  for (const fail of bad) for (const op of [(load) => historyText(load, signal(), 'copy', 'Name'),
    (load) => historyText(load, signal(), 'export', 'Name'), (load) => findHistoryPage(load, null, signal())]) {
    requests = 0;
    await assert.rejects(op(async (cursor) => { assert.ok(++requests <= 2); return fail(cursor); }));
    assert.ok(requests <= 2);
  }
});

test('aborted search/export stops before another page or a successful partial output', async () => {
  for (const op of [(ld, sig) => findHistoryPage(ld, null, sig), (ld, sig) => historyText(ld, sig, 'export', 'Name')]) {
    const ctrl = new AbortController();
    let calls = 0;
    await assert.rejects(op(async () => {
      calls++; ctrl.abort(); return { messages: [], nextBefore: 'unused' };
    }, ctrl.signal), { name: 'AbortError' });
    assert.equal(calls, 1);
  }
});
