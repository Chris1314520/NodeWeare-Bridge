import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkbench } from '../src/host/workbench.mjs';
import { ChatStore } from '../src/orchestrator/chat-store.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'nodeweare-undo-'));
  const db = new ChatStore();
  const events = [];
  const wb = createWorkbench({ chatStore: db, groupRouter: { listBusy: () => [] },
    broadcast: (e) => events.push(e), dataDir: dir, folderOf: () => dir });
  t.after(() => { wb.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });
  const chat = (ref) => db.getOrCreateDm({ ref, name: ref, handle: ref }).id;
  const owner = chat('owner'), other = chat('other'), toolId = 'edit_1';
  const add = (id, meta, conversationId = owner) => db.addMessage({ id, conversationId, meta,
    senderType: 'agent', senderRef: 'local', senderName: 'Local', content: 'keep this text' });
  const file = join(dir, 'sample.txt');
  writeFileSync(file, 'before');
  assert.ok(wb.journal.before(owner, toolId, file));
  writeFileSync(file, 'after');
  assert.ok(wb.journal.after(owner, toolId));
  return { db, wb, events, owner, other, toolId, add, file };
}

test('undo restores a file and notifies the exact historical tool card beyond the recent tail', async (t) => {
  const { db, wb, events, owner, other, toolId, add, file } = fixture(t);
  const tool = { id: toolId, name: 'Edit', undoable: true };
  const untouched = { id: 'edit_10', undoable: true };
  const meta = { checkpoint: { sha: 'abc' }, tools: [null, 'legacy', tool, untouched] };
  const older = add('earlier', meta), target = add('target', meta);
  const foreign = add('foreign', meta, other);
  for (let i = 0; i < 301; i++) add('filler_' + i, null);
  // Equal timestamps exercise the rowid tie-break. The other chat's duplicate is newer.
  db.db.exec('UPDATE messages SET created_at = 1');
  db.db.prepare('UPDATE messages SET created_at = 2 WHERE id = ?').run(foreign.id);
  assert.ok(!db.listMessages(owner, 400).some((m) => m.id === target.id));

  assert.deepEqual(await wb.methods.undoEdit(owner, toolId), { path: file, action: 'restored' });
  assert.equal(readFileSync(file, 'utf8'), 'before');
  const expected = { ...target, createdAt: 1, meta: { ...meta, tools: [null, 'legacy', { ...tool, undone: true }, untouched] } };
  assert.deepEqual(db.getMessage(target.id), expected);
  assert.deepEqual(events, [{ type: 'message.updated', message: expected }]);
  assert.deepEqual(db.getMessage(older.id).meta, meta);
  assert.deepEqual(db.getMessage(foreign.id).meta, meta);
});

test('invalid metadata and non-array tools do not match or prevent an older valid match', async (t) => {
  const { db, wb, events, owner, toolId, add } = fixture(t);
  const target = add('valid', { tools: [{ id: toolId }] });
  add('wrongshape', { tools: { 0: { id: toolId } } });
  add('primitives', { tools: [null, 'not JSON', 42, { id: toolId + '0' }] });
  add('broken', null);
  db.db.prepare('UPDATE messages SET meta_json = ? WHERE id = ?').run('{', 'broken');
  await wb.methods.undoEdit(owner, toolId);
  assert.deepEqual(events.map((e) => e.message.id), [target.id]);
  assert.equal(db.getMessage(target.id).meta.tools[0].undone, true);
});

test('an edit conflict does not change the file, card, or broadcast stream', async (t) => {
  const { db, wb, events, owner, toolId, add, file } = fixture(t);
  const target = add('target', { tools: [{ id: toolId }] });
  writeFileSync(file, 'manual edit');
  await assert.rejects(wb.methods.undoEdit(owner, toolId), (e) => e.status === 409);
  assert.equal(readFileSync(file, 'utf8'), 'manual edit');
  assert.deepEqual(db.getMessage(target.id), target);
  assert.deepEqual(events, []);
});
