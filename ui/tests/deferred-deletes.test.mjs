// Undo instead of confirm: deletes wait out the undo window; Undo cancels; closing the window sends them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeferredDeletes } from '../src/state/deferred-deletes.ts';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a delete reaches the host only after the undo window', async () => {
  const sent = [];
  const d = createDeferredDeletes(async (id, keepalive) => { sent.push([id, keepalive]); }, 30);
  d.schedule('a', () => assert.fail('should not fail'));
  assert.deepEqual(sent, []);
  assert.ok(d.has('a'));
  await wait(60);
  assert.deepEqual(sent, [['a', false]]);
  assert.ok(!d.has('a'));
});

test('undo cancels a waiting delete, and only once', async () => {
  const sent = [];
  const d = createDeferredDeletes(async (id) => { sent.push(id); }, 30);
  d.schedule('a', () => {});
  assert.equal(d.cancel('a'), true);
  assert.equal(d.cancel('a'), false);
  await wait(60);
  assert.deepEqual(sent, []);
});

test('a refused delete calls back so the item can be restored', async () => {
  let failed = null;
  const d = createDeferredDeletes(async () => { throw new Error('busy'); }, 10);
  d.schedule('a', (err) => { failed = err.message; });
  await wait(40);
  assert.equal(failed, 'busy');
});

test('closing the window sends every waiting delete with keepalive', async () => {
  const sent = [];
  const d = createDeferredDeletes(async (id, keepalive) => { sent.push([id, keepalive]); }, 10_000);
  d.schedule('a', () => {});
  d.schedule('b', () => {});
  assert.deepEqual(d.ids().sort(), ['a', 'b']);
  d.flush();
  assert.deepEqual(sent.sort(), [['a', true], ['b', true]]);
  assert.deepEqual(d.ids(), []);
});
