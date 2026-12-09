// Run with: node --test ui/tests/message-sync.test.mjs (after npm --prefix ui ci).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
async function loadModule(name) {
  const entry = fileURLToPath(new URL('../src/state/' + name + '.ts', import.meta.url));
  const out = await build({ root, configFile: false, logLevel: 'silent',
    build: { ssr: entry, write: false, minify: false } });
  const code = out.output.find(file => file.type === 'chunk' && file.isEntry).code;
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}
const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null }, configurable: true });
const { reducer, initialState } = await loadModule('reducer');
const { createMessageLoader } = await loadModule('message-loader');
if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
else delete globalThis.localStorage;

function msg(id, status, content, createdAt = 1, conversationId = 'A', meta = null) {
  return { id, conversationId, senderType: 'agent', senderRef: 'demo', senderName: 'Demo',
    replyToId: null, content, status, hopCount: 0, approvalId: null, meta, createdAt };
}
function session() {
  let state = initialState;
  const dispatch = action => { state = reducer(state, action); };
  const requests = [];
  const loader = createMessageLoader(id => new Promise((resolve, reject) => requests.push({ id, resolve, reject })),
    (id, messages, touched) => dispatch({ type: 'messages', id, messages, touched }));
  const select = id => dispatch({ type: 'select', id });
  const event = evt => { loader.observe(evt); dispatch({ type: 'event', evt }); };
  const load = (id = 'A') => {
    const completion = loader.load(id);
    const request = requests.at(-1);
    assert.equal(request.id, id);
    return {
      finish: rows => { request.resolve({ messages: rows }); return completion; },
      fail: () => { request.reject(new Error('read failed')); return completion; },
    };
  };
  select('A');
  return { select, event, row: (message, type = 'message.updated') => event({ type, message }),
    load, rows: (id = 'A') => state.messages[id], active: () => state.activeId, clear: loader.clear };
}

test('SSE final precedes old GET: keep the full row, backfill unrelated history, preserve SSE-only replies', async () => {
  const s = session();
  const load = s.load();
  const final = msg('r', 'done', 'all done', 2, 'A', { usage: { turns: 3 } });
  const history = msg('history', 'done', 'yesterday');
  const extra = msg('next', 'streaming', '', 3);
  s.row(final);
  s.row(extra, 'message.created');
  await load.finish([history, msg('r', 'streaming', 'a', 2)]);
  assert.deepEqual(s.rows(), [history, final, extra]);
});

test('old GET precedes SSE final: a subsequent update or replay still reaches the row', async () => {
  const s = session();
  await s.load().finish([msg('r', 'streaming', 'a')]);
  const final = msg('r', 'done', 'all done');
  s.row(final);
  s.row(final); // duplicate replay, not another reply
  assert.deepEqual(s.rows(), [final]);
});

test('a fresh GET can correct a prior final and accept another reply; no permanent per-row freeze', async () => {
  const s = session();
  s.row(msg('r', 'done', 'first final'));
  const edit = msg('r', 'done', 'server correction', 1, 'A', { usage: { turns: 2 } });
  const next = msg('n', 'streaming', '', 2);
  await s.load().finish([edit, next]);
  assert.deepEqual(s.rows(), [edit, next]);
  const newer = msg('r', 'streaming', 'new lifecycle');
  await s.load().finish([newer, next]);
  assert.deepEqual(s.rows(), [newer, next]);
});

test('overlapping GETs: late first response cannot roll back a completed second load', async () => {
  const s = session();
  const old = s.load(), latest = s.load();
  await latest.finish([msg('r', 'done', 'current')]);
  await old.finish([msg('r', 'streaming', 'a')]);
  assert.equal(s.rows()[0].content, 'current');
});

test('supersession applies immediately; after a failed latest load the cache survives and retry works', async () => {
  const s = session();
  s.row(msg('r', 'done', 'existing'));
  const old = s.load(), latest = s.load();
  await old.finish([msg('r', 'streaming', 'wrong')]);
  await latest.fail();
  assert.equal(s.rows()[0].content, 'existing');
  await s.load().finish([msg('r', 'done', 'after retry')]);
  assert.equal(s.rows()[0].content, 'after retry');
});

test('chat switch: independent requests and same-named rows do not cross conversations', async () => {
  const s = session();
  const a = s.load();
  s.select('B'); const b = s.load('B');
  s.row(msg('r', 'stopped', 'stopped in A'));
  await b.finish([msg('r', 'done', 'B only', 1, 'B')]);
  await a.finish([msg('r', 'streaming', 'stale in A')]);
  assert.equal(s.active(), 'B');
  assert.equal(s.rows('A')[0].content, 'stopped in A');
  assert.equal(s.rows('B')[0].content, 'B only');
});

test('a deletion or provider cleanup invalidates the outstanding snapshot', async () => {
  const s = session();
  const a = s.load();
  s.event({ type: 'conversation.deleted', id: 'A' });
  await a.finish([msg('r', 'done', 'deleted')]);
  assert.equal(s.active(), null); assert.equal(s.rows('A'), undefined);
  s.select('B'); const b = s.load('B');
  s.clear(); await b.finish([msg('r', 'done', 'disposed', 1, 'B')]);
  assert.deepEqual(s.rows('B'), []);
});

test('an older active snapshot cannot erase coalesced text, tool or progress while GET is pending', async () => {
  const s = session();
  s.row(msg('r', 'streaming', 'a'), 'message.created');
  const pending = s.load();
  s.event({ type: 'message.delta', conversationId: 'A', messageId: 'r', delta: 'bc' });
  const tool = { id: 't', name: 'fixture', status: 'running' };
  s.event({ type: 'message.tool', conversationId: 'A', messageId: 'r', tool });
  const todo = { id: '1', content: 'sample', status: 'in_progress' };
  s.event({ type: 'message.progress', conversationId: 'A', messageId: 'r', progress: { todos: [todo] } });
  await pending.finish([msg('r', 'streaming', 'a')]);
  assert.equal(s.rows()[0].content, 'abc');
  assert.deepEqual(s.rows()[0].meta, { tools: [tool], todos: [todo] });
  const freshMeta = { tools: [{ ...tool, status: 'done' }], todos: [{ ...todo, status: 'completed' }] };
  await s.load().finish([msg('r', 'streaming', 'a', 1, 'A', freshMeta)]);
  assert.equal(s.rows()[0].content, 'abc'); // not all text deltas are persisted
  assert.deepEqual(s.rows()[0].meta, freshMeta);
  await s.load().finish([msg('r', 'streaming', 'z')]);
  assert.equal(s.rows()[0].content, 'z'); // a changed prefix is not a shorter stream checkpoint
});

test('a full streaming placeholder observed during GET does not suppress a newer fetched terminal', async () => {
  const s = session();
  const load = s.load();
  s.row(msg('r', 'streaming', ''), 'message.created');
  const final = msg('r', 'done', 'all done');
  await load.finish([final]);
  assert.deepEqual(s.rows(), [final]);
});

test('GET can deliver a legitimate terminal after a partial SSE frame (including stopped, error, blocked)', async () => {
  for (const status of ['done', 'stopped', 'error', 'blocked']) {
    const s = session();
    s.row(msg('r', 'streaming', 'a'), 'message.created');
    const load = s.load();
    s.event({ type: 'message.delta', conversationId: 'A', messageId: 'r', delta: 'bc' });
    const terminal = msg('r', status, 'full ' + status);
    await load.finish([terminal]);
    assert.deepEqual(s.rows(), [terminal]);
  }
});
