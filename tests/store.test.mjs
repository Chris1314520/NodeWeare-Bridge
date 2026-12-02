import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { BridgeStore } from '../src/store.mjs';

test('BridgeStore enforces UUIDv4 idempotency, 409 conflict detection, and terminal states', () => {
  const store = new BridgeStore(':memory:');
  const id = crypto.randomUUID();

  // First insert
  const first = store.upsertItem({
    id,
    kind: 'approval',
    senderId: 'codex-1',
    title: 'Run migration',
    riskLevel: 'HIGH',
    payload: { command: 'npm run migrate', files: ['db/01.sql'] },
  });
  assert.equal(first.deduplicated, false);
  assert.equal(first.item.state, 'pending');

  // Identical retry is idempotent (even with different object key order!)
  const retry = store.upsertItem({
    id,
    kind: 'approval',
    senderId: 'codex-1',
    title: 'Run migration',
    riskLevel: 'HIGH',
    payload: { files: ['db/01.sql'], command: 'npm run migrate' },
  });
  assert.equal(retry.deduplicated, true);

  // Same UUID with different payload MUST throw 409 Conflict
  assert.throws(
    () =>
      store.upsertItem({
        id,
        kind: 'approval',
        senderId: 'codex-1',
        title: 'Run migration',
        riskLevel: 'HIGH',
        payload: { command: 'rm -rf /', files: [] },
      }),
    (err) => err.status === 409,
  );

  // Resolve to approved, then block conflicting terminal flip to rejected
  const approved = store.resolveItem(id, { state: 'approved', decisionNote: 'Looks good' });
  assert.equal(approved.state, 'approved');
  assert.throws(() => store.resolveItem(id, { state: 'rejected', decisionNote: 'Too late' }), (err) => err.status === 409);

  // Reject malformed non-UUIDv4
  assert.throws(
    () =>
      store.upsertItem({
        id: 'not-a-uuid',
        kind: 'task',
        senderId: 'a',
        title: 'x',
        payload: {},
      }),
    (err) => err.status === 400,
  );
  store.close();
});

test('BridgeStore persists tasks durably across SQLite restarts', () => {
  const dbPath = join(os.tmpdir(), `nwb-test-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite3`);
  const id = crypto.randomUUID();
  try {
    const s1 = new BridgeStore(dbPath);
    s1.upsertItem({
      id,
      kind: 'task',
      senderId: 'laptop',
      targetPeer: 'gpu-desktop',
      title: 'Benchmark model',
      payload: { instructions: 'run bench' },
    });
    s1.resolveItem(id, { state: 'completed', result: { ok: true, output: '42 tok/s' } });
    s1.close();

    const s2 = new BridgeStore(dbPath);
    const loaded = s2.get(id);
    assert.equal(loaded.state, 'completed');
    assert.equal(loaded.result.output, '42 tok/s');
    s2.close();
  } finally {
    rmSync(dbPath, { force: true });
    rmSync(`${dbPath}-wal`, { force: true });
    rmSync(`${dbPath}-shm`, { force: true });
  }
});
