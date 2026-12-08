/**
 * v4.1: attachments, @file references, slash commands, plan mode, the agent's to-do list, sub-agents,
 * compaction notices and quota hits (with "continue when it's back").
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NWB_DATA_DIR = mkdtempSync(join(tmpdir(), 'nwb-v41-'));
// Never read the real ~/.claude or ~/.codex in tests.
const fakeClaude = mkdtempSync(join(tmpdir(), 'nwb-v41-claude-'));
const fakeCodex = mkdtempSync(join(tmpdir(), 'nwb-v41-codex-'));
process.env.CLAUDE_CONFIG_DIR = fakeClaude;
process.env.CODEX_HOME = fakeCodex;

const { createTodoTracker, codexLimitFromMessage, claudeLimitFromText } = await import('../src/agents/progress.mjs');
const { decideToolCall } = await import('../src/agents/policy.mjs');
const { listCommands, expandCommand, fillArguments } = await import('../src/agents/commands.mjs');
const { searchFiles, resolveFileRefs } = await import('../src/workspace/file-index.mjs');
const { createLimitResume } = await import('../src/host/limit-resume.mjs');
const { renderMessage, recentImages } = await import('../src/agents/message-parts.mjs');
const { codexArgs, mapCodexEvent } = await import('../src/agents/codex-session.mjs');
const { createNodeWeareHost } = await import('../src/host-server.mjs');

const JSON_HEADERS = { 'Content-Type': 'application/json' };

test('To-do list folds TodoWrite, TaskCreate / TaskUpdate and Codex todo_list into one shape', () => {
  const t = createTodoTracker();
  const list = t.onToolUse('TodoWrite', { todos: [{ content: 'A', status: 'completed', activeForm: 'Doing A' }, { content: 'B', status: 'weird' }] });
  assert.deepEqual(list.map((x) => [x.id, x.content, x.status]), [['1', 'A', 'completed'], ['2', 'B', 'pending']]);

  const t2 = createTodoTracker();
  assert.equal(t2.onToolUse('TaskCreate', { subject: 'Write tests' }, 'tu1'), null, 'waits for the id in the result');
  assert.deepEqual(t2.onToolResult('tu1', 'Task #7 created successfully: Write tests').map((x) => [x.id, x.status]), [['7', 'pending']]);
  assert.equal(t2.onToolUse('TaskUpdate', { taskId: '7', status: 'in_progress' }, 'tu2')[0].status, 'in_progress');
  assert.equal(t2.onToolUse('TaskUpdate', { taskId: '99', status: 'completed' }, 'tu3'), null, 'unknown ids are ignored');
  assert.deepEqual(t2.onToolUse('TaskUpdate', { taskId: '7', status: 'deleted' }, 'tu4'), []);

  const codex = createTodoTracker().fromCodex([{ text: 'one', completed: true }, { text: 'two', completed: false }, { text: 'three', completed: false }]);
  assert.deepEqual(codex.map((x) => x.status), ['completed', 'in_progress', 'pending']);
  assert.deepEqual(mapCodexEvent({ type: 'item.updated', item: { type: 'todo_list', items: [{ text: 'x', completed: false }] } }), { todos: [{ text: 'x', completed: false }] });
});

test('Quota messages: Claude text form and Codex "try again" forms', () => {
  assert.equal(claudeLimitFromText('Claude AI usage limit reached|1735700000'), 1735700000);
  assert.equal(claudeLimitFromText('all good'), null);
  const now = new Date(2026, 11, 7, 14, 0, 0);
  assert.equal(codexLimitFromMessage('something else broke', now), null);
  assert.equal(codexLimitFromMessage("You've hit your usage limit. Try again in 2 hours 5 minutes.", now).resetsAt, Math.round(now.getTime() / 1000) + 125 * 60);
  const pm = new Date(codexLimitFromMessage("You've hit your usage limit. Try again at 3:05 PM.", now).resetsAt * 1000);
  assert.deepEqual([pm.getDate(), pm.getHours(), pm.getMinutes()], [7, 15, 5]);
  const early = new Date(codexLimitFromMessage('usage limit, try again at 9:30 AM', now).resetsAt * 1000);
  assert.deepEqual([early.getDate(), early.getHours()], [8, 9], 'a time already past today means tomorrow');
  assert.equal(codexLimitFromMessage('Rate limit reached', now).resetsAt, null);
});

test('Plan mode refuses edits and side-effect commands but allows reading', () => {
  const base = { mode: 'full', cwd: process.cwd(), plan: true };
  assert.equal(decideToolCall({ ...base, toolName: 'Edit', input: { file_path: 'a.js' } }).action, 'deny');
  assert.equal(decideToolCall({ ...base, toolName: 'Read', input: { file_path: 'a.js' } }).action, 'allow');
  assert.equal(decideToolCall({ ...base, toolName: 'Bash', input: { command: 'npm install left-pad' } }).action, 'deny');
  assert.equal(decideToolCall({ ...base, toolName: 'Agent', input: { description: 'look around' } }).action, 'allow');
  assert.equal(decideToolCall({ mode: 'full', cwd: process.cwd(), toolName: 'Edit', input: { file_path: 'a.js' } }).action, 'allow', 'outside plan mode nothing changes');
});

test('Slash commands come from the agent folders; only non-Claude sessions get them expanded', () => {
  mkdirSync(join(fakeClaude, 'commands', 'git'), { recursive: true });
  writeFileSync(join(fakeClaude, 'commands', 'review.md'), '---\ndescription: Review the code\nargument-hint: <path>\n---\nPlease review $ARGUMENTS carefully. First: $1');
  writeFileSync(join(fakeClaude, 'commands', 'git', 'pr.md'), 'Open a PR');
  mkdirSync(join(fakeClaude, 'skills', 'deep-dive'), { recursive: true });
  writeFileSync(join(fakeClaude, 'skills', 'deep-dive', 'SKILL.md'), '---\nname: deep-dive\ndescription: Study a topic\n---\nbody');
  mkdirSync(join(fakeClaude, 'skills', 'hidden'), { recursive: true });
  writeFileSync(join(fakeClaude, 'skills', 'hidden', 'SKILL.md'), '---\nname: hidden\nuser-invocable: false\n---\n');
  mkdirSync(join(fakeCodex, 'prompts'), { recursive: true });
  writeFileSync(join(fakeCodex, 'prompts', 'fix.md'), 'Fix $ARGUMENTS now');

  const claude = listCommands('claude', null);
  assert.deepEqual(claude.map((c) => `${c.kind}:${c.name}`).sort(), ['command:git:pr', 'command:review', 'skill:deep-dive']);
  const review = claude.find((c) => c.name === 'review');
  assert.equal(review.description, 'Review the code');
  assert.equal(review.argumentHint, '<path>');
  assert.equal(review.insert, '/review ');

  assert.deepEqual(expandCommand('/review src/app.ts', claude, { native: true }), { name: 'review', prompt: null }, 'Claude expands its own');
  assert.equal(expandCommand('/review src/app.ts', claude, { native: false }).prompt, 'Please review src/app.ts carefully. First: src/app.ts');
  assert.match(expandCommand('/deep-dive caching', claude, { native: false }).prompt, /"deep-dive" skill/);
  assert.equal(expandCommand('/nope x', claude, { native: false }), null);
  assert.equal(expandCommand('not a command', claude, { native: false }), null);

  const codex = listCommands('codex', null);
  assert.equal(codex[0].name, 'prompts:fix');
  assert.equal(expandCommand('/prompts:fix the login', codex, { native: false }).prompt, 'Fix the login now');
  assert.deepEqual(listCommands('simulator', null), []);
  assert.equal(fillArguments('a $2 b $1', 'x y'), 'a y b x');
});

test('@files: search inside the project folder, and only real files inside it become references', () => {
  const root = mkdtempSync(join(tmpdir(), 'nwb-v41-proj-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(root, 'src', 'login.ts'), 'x');
  writeFileSync(join(root, 'src', 'blog.md'), 'x');
  writeFileSync(join(root, 'README.md'), 'x');
  writeFileSync(join(root, 'node_modules', 'x', 'login.js'), 'x');
  assert.deepEqual(searchFiles(root, 'log'), ['src/login.ts', 'src/blog.md'], 'name prefix first; dependencies skipped');
  assert.deepEqual(searchFiles(root, ''), ['README.md']);
  const refs = resolveFileRefs(root, '看看 @src/login.ts 和 @README.md，还有 @sim-coder @../secret @src/missing.ts');
  assert.deepEqual(refs, [join(root, 'src', 'login.ts'), join(root, 'README.md')]);
});

test('Message extras: paths for coding sessions, pasted text for chat agents', () => {
  const root = mkdtempSync(join(tmpdir(), 'nwb-v41-att-'));
  writeFileSync(join(root, 'notes.txt'), 'hello notes');
  const m = {
    role: 'user',
    content: 'look',
    attachments: [
      { name: 'notes.txt', path: join(root, 'notes.txt'), kind: 'text' },
      { name: 'shot.png', path: join(root, 'shot.png'), kind: 'image' },
    ],
    refs: [join(root, 'notes.txt')],
  };
  const paths = renderMessage(m, 'paths');
  assert.match(paths, /\[Attached files/);
  assert.ok(paths.includes(join(root, 'shot.png')));
  assert.match(paths, /\[Files the user referenced\]/);
  const inline = renderMessage(m, 'inline');
  assert.match(inline, /hello notes/);
  assert.match(inline, /Image attached: shot\.png/);
  assert.deepEqual(recentImages([m]), [join(root, 'shot.png')]);
  assert.equal(renderMessage({ role: 'user', content: 'plain' }), 'plain');
  const args = codexArgs({ cwd: root, sandbox: 'read-only', resumeId: 'r1', images: ['C:/a b.png'] });
  assert.ok(args.includes('--image=C:/a b.png'));
  assert.ok(args.indexOf('--image=C:/a b.png') < args.indexOf('resume'));
});

test('Continue after quota: fires once, only if nothing happened meanwhile', () => {
  let now = 1_000_000;
  const timers = [];
  const resumed = [];
  let last = 'm1';
  let enabled = true;
  const lr = createLimitResume({
    enabled: () => enabled,
    lastMessageId: () => last,
    isBusy: () => false,
    resume: (id) => resumed.push(id),
    now: () => now,
    setTimer: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimer: (h) => {
      timers[h - 1].cancelled = true;
    },
  });
  const at = lr.schedule({ conversationId: 'c1', messageId: 'm1', resetsAt: 1_000 + 120 });
  assert.equal(at, (1_000 + 120) * 1000 + 60_000);
  assert.equal(timers[0].ms, at - now);
  assert.equal(lr.schedule({ conversationId: 'c2', messageId: 'x', resetsAt: null }), null, 'unknown reset time: no auto-continue');
  timers[0].fn();
  return new Promise((r) => setImmediate(r)).then(() => {
    assert.deepEqual(resumed, ['c1']);
    lr.schedule({ conversationId: 'c1', messageId: 'm1', resetsAt: 1_100 });
    last = 'm2'; // the user moved on
    timers[1].fn();
    assert.deepEqual(resumed, ['c1']);
    enabled = false;
    assert.equal(lr.schedule({ conversationId: 'c3', messageId: 'm', resetsAt: 1_200 }), null, 'setting off');
    now += 1;
  });
});

test('Over HTTP with Sim-Coder in a folder: attachments, @files, plan mode, to-dos, sub-agent, quota', async () => {
  const host = await createNodeWeareHost({ host: '127.0.0.1', port: 0, dbPath: ':memory:' });
  const base = `http://127.0.0.1:${host.port}`;
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: JSON_HEADERS, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json().catch(() => null), res };
  };
  const root = mkdtempSync(join(tmpdir(), 'nwb-v41-task-'));
  writeFileSync(join(root, 'app.js'), 'console.log(1)');
  try {
    const task = await call('POST', '/api/conversations/task', { agentRef: 'local:sim-coder', cwd: root, isolate: false });
    assert.equal(task.status, 200, JSON.stringify(task.data));
    const id = task.data.conversation.id;

    // Attach a screenshot, read it back.
    const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    const up = await call('POST', '/api/attachments', { conversationId: id, name: '截图.png', mime: 'image/png', data: png });
    assert.equal(up.status, 200, JSON.stringify(up.data));
    const att = up.data.attachment;
    assert.equal(att.kind, 'image');
    const file = await fetch(`${base}/api/attachments/${att.id}`);
    assert.equal(file.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(await file.arrayBuffer()).toString('base64'), png);
    assert.equal((await call('POST', '/api/attachments', { conversationId: 'nope', name: 'a', data: png })).status, 404);

    // @file search and slash commands for this conversation.
    assert.deepEqual((await call('GET', `/api/conversations/${id}/files?q=app`)).data.files, ['app.js']);
    const cmds = (await call('GET', `/api/conversations/${id}/commands`)).data;
    assert.equal(cmds.provider, 'simulator');
    assert.equal(cmds.session, true);

    // A planned turn with the attachment and an @file.
    const reply = await call('POST', `/api/conversations/${id}/messages`, { content: '把 @app.js 改一下', attachments: [att.id], plan: true, wait: true });
    assert.equal(reply.status, 200, JSON.stringify(reply.data));
    const [human, agent] = reply.data.messages.slice(-2);
    assert.equal(human.meta.attachments[0].name, '截图.png');
    assert.deepEqual(human.meta.refs, [join(root, 'app.js')]);
    assert.equal(human.meta.plan, true);
    assert.equal(agent.status, 'done');
    assert.equal(agent.meta.plan, true);
    assert.ok(agent.meta.todos.every((t) => t.status === 'completed'));
    assert.equal(agent.meta.subagents[0].status, 'done');
    assert.equal(agent.meta.subagents[0].toolUses, 2);
    assert.ok(!agent.meta.tools.some((t) => t.name === 'Bash'), 'a plan runs no commands');
    assert.match(agent.content, /方案/);
    assert.match(agent.content, /截图\.png/);

    // Someone else's attachment id is refused.
    const other = (await call('POST', '/api/conversations/dm', { agentRef: 'local:sim-coder', fresh: true })).data.conversation.id;
    assert.equal((await call('POST', `/api/conversations/${other}/messages`, { content: 'x', attachments: [att.id] })).status, 400);

    // Compaction, then a quota hit that will continue by itself.
    const compacted = await call('POST', `/api/conversations/${id}/messages`, { content: '继续，顺便压缩一下', wait: true });
    assert.equal(compacted.data.messages.at(-1).meta.compactions.length, 1);
    const limited = await call('POST', `/api/conversations/${id}/messages`, { content: '模拟额度用完', wait: true });
    const hit = (await call('GET', `/api/conversations/${id}/messages`)).data.messages.at(-1);
    assert.equal(limited.status, 200);
    assert.equal(hit.status, 'error');
    assert.equal(hit.meta.rateLimit.status, 'rejected');
    assert.ok(hit.meta.rateLimit.autoResumeAt > Date.now(), 'auto-continue is scheduled');

    // Deleting the conversation removes its files.
    await call('DELETE', `/api/conversations/${id}`);
    assert.equal((await fetch(`${base}/api/attachments/${att.id}`)).status, 404);
  } finally {
    await host.stop();
  }
});
