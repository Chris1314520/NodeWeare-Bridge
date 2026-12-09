import test from 'node:test';
import assert from 'node:assert/strict';
import { changedFiles, compactMessage } from '../src/host/live-feed.mjs';

test('changed files come from every edit tool, deduplicated, latest status wins', () => {
  const tools = [
    { id: '1', name: 'Read', kind: 'read', summary: 'a.txt', status: 'done' },
    { id: '2', name: 'Write', kind: 'edit', summary: 'src/new.ts', status: 'done' },
    { id: '3', name: 'Edit', kind: 'edit', summary: 'src/app.ts', status: 'error' },
    { id: '4', name: 'Edit', kind: 'edit', summary: 'src/app.ts', status: 'done' },
    { id: '5', name: 'Bash', kind: 'exec', summary: 'npm test', status: 'done' },
  ];
  assert.deepEqual(changedFiles(tools), [
    { path: 'src/new.ts', op: 'write', status: 'done' },
    { path: 'src/app.ts', op: 'edit', status: 'done' },
  ]);
});

test('codex file_change summaries split into one entry per path', () => {
  const tools = [{ id: 'c', name: 'Edit', kind: 'edit', summary: 'add README.md, delete old.js, update src/x.js', status: 'running' }];
  assert.deepEqual(changedFiles(tools).map((f) => [f.path, f.op]), [['README.md', 'add'], ['old.js', 'delete'], ['src/x.js', 'edit']]);
});

test('changes cover more than the 12 tool steps the phone shows, capped at 30', () => {
  const tools = Array.from({ length: 40 }, (_, i) => ({ id: String(i), name: 'Edit', kind: 'edit', summary: `f${i}.js`, status: 'done' }));
  const m = compactMessage({ id: 'm', senderType: 'agent', status: 'done', content: '', meta: { tools } });
  assert.equal(m.tools.length, 12);
  assert.equal(m.changes.length, 30);
  assert.equal(m.changes.at(-1).path, 'f39.js');
});

test('a message without tools has no changes', () => {
  assert.deepEqual(compactMessage({ id: 'm', senderType: 'human', status: 'done', content: 'hi' }).changes, []);
});
