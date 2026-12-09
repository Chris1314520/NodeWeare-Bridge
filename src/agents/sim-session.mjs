/**
 * Sim-Coder in a project folder: a demo coding session that plays through everything a real session
 * reports — to-do list, tool steps, a sub-agent, a context compaction, plan mode, a quota hit — without
 * spending anyone's quota. It exists so every v4 screen can be tried for free.
 *
 * Triggers in the message (Chinese or English):
 *   "压缩" / "compact"       -> a "context compacted" notice
 *   "额度" / "quota"         -> the plan quota runs out (comes back in ~90 s, so auto-continue can be tried)
 *   "改文件" / "edit file"   -> the only file it ever touches: appends a line to nodeweare-demo.txt
 *                              (an undoable edit, so undo and checkpoints can be tried)
 *
 * It answers in the language it was asked in: Chinese when the message has Chinese characters,
 * English otherwise.
 */
import { appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RateLimitError } from './progress.mjs';

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Agent turn aborted by user.'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('Agent turn aborted by user.'));
      },
      { once: true },
    );
  });

function firstFile(cwd) {
  try {
    return readdirSync(cwd, { withFileTypes: true }).find((d) => d.isFile() && !d.name.startsWith('.'))?.name || 'README.md';
  } catch {
    return 'README.md';
  }
}

/**
 * @param {{ agent: object, messages: Array, cwd: string, plan?: boolean, signal?: AbortSignal,
 *           onDelta?: Function, onTool?: Function, onProgress?: Function }} args
 */
export async function runSimSession({ agent, messages, cwd, plan = false, signal, onDelta = () => {}, onTool = () => {}, onProgress = () => {}, journal = null }) {
  const last = [...messages].reverse().find((m) => m.role === 'user') || { content: '' };
  const said = String(last.content || '');
  const en = !/[\u3400-\u9fff]/.test(said);
  const L = (zh, english) => (en ? english : zh);
  const step = (ms = 220) => sleep(ms, signal);
  const say = async (text) => {
    for (const part of text.match(/.{1,14}/gs) || []) {
      await step(18);
      onDelta(part);
    }
  };

  const todos = [
    { id: '1', content: L('读懂需求和相关文件', 'Read the request and related files'), activeForm: L('正在读需求和相关文件', 'Reading the request and related files'), status: 'in_progress' },
    { id: '2', content: plan ? L('写出修改方案', 'Write the plan') : L('按需求修改代码', 'Make the change'), activeForm: plan ? L('正在写方案', 'Writing the plan') : L('正在修改代码', 'Making the change'), status: 'pending' },
    { id: '3', content: plan ? L('列出要你决定的事', 'List what you need to decide') : L('自查并总结', 'Check and summarize'), activeForm: plan ? L('正在整理待决问题', 'Listing open questions') : L('正在自查', 'Checking the work'), status: 'pending' },
  ];
  const setTodo = (i, status) => {
    todos[i].status = status;
    onProgress({ todos: todos.map((t) => ({ ...t })) });
  };
  onProgress({ todos: todos.map((t) => ({ ...t })) });

  if (/额度|quota/i.test(said)) {
    await step(400);
    const info = { resetsAt: Math.round(Date.now() / 1000) + 90, kind: 'five_hour', provider: 'simulator' };
    onProgress({ rateLimit: { status: 'rejected', ...info } });
    throw new RateLimitError('Simulated usage limit reached.', info);
  }

  const file = firstFile(cwd);
  onTool({ id: 'sim-read', name: 'Read', kind: 'read', summary: file, status: 'running' });
  await step();
  onTool({ id: 'sim-read', status: 'done', output: `(demo) read ${file}` });

  const sub = { id: 'sim-agent', description: L('查找相关文件', 'Find related files'), agentType: 'Explore', status: 'running', toolUses: 0, lastTool: '', summary: '' };
  onProgress({ subagent: { ...sub } });
  for (const tool of ['Glob', 'Grep']) {
    await step(260);
    sub.toolUses += 1;
    sub.lastTool = tool;
    onProgress({ subagent: { ...sub } });
  }
  sub.status = 'done';
  sub.summary = L('找到 2 个相关文件', 'Found 2 related files');
  onProgress({ subagent: { ...sub } });
  setTodo(0, 'completed');
  setTodo(1, 'in_progress');

  if (/压缩|compact/i.test(said)) {
    await step(300);
    onProgress({ compact: { trigger: 'auto', preTokens: 168_000, postTokens: 21_000, at: Date.now() } });
  }

  if (!plan && /改文件|edit file/i.test(said)) {
    const id = `sim-edit-${Date.now().toString(36)}`;
    const target = join(cwd, 'nodeweare-demo.txt');
    onTool({ id, name: 'Edit', kind: 'edit', summary: 'nodeweare-demo.txt', status: 'running' });
    const saved = journal ? journal.before(id, target) : false;
    await step(250);
    appendFileSync(target, `${L('Sim-Coder 演示改动', 'Sim-Coder demo edit')} ${new Date().toLocaleString(en ? 'en-US' : undefined)}\n`);
    const undoable = saved && journal.after(id);
    onTool({ id, status: 'done', output: '(demo) appended one line', ...(undoable ? { undoable: true, file: target } : {}) });
  }

  if (!plan) {
    onTool({ id: 'sim-cmd', name: 'Bash', kind: 'exec', summary: 'npm test', status: 'running' });
    await step(300);
    onTool({ id: 'sim-cmd', status: 'done', output: '(demo) 3 passing' });
  }
  setTodo(1, 'completed');
  setTodo(2, 'in_progress');
  await step(200);
  setTodo(2, 'completed');

  const extras = [];
  const atts = last.attachments || [];
  if (atts.length) extras.push(L(`收到 ${atts.length} 个附件：${atts.map((a) => a.name).join('、')}。`, `Got ${atts.length} attachment(s): ${atts.map((a) => a.name).join(', ')}.`));
  if (last.refs?.length) extras.push(L(`你引用了：${last.refs.map((p) => p.split(/[\\/]/).pop()).join('、')}。`, `You referenced: ${last.refs.map((p) => p.split(/[\\/]/).pop()).join(', ')}.`));
  if (/^\/\S+/.test(said)) extras.push(L(`收到命令 ${said.split(/\s/)[0]}。`, `Got command ${said.split(/\s/)[0]}.`));

  const reply = plan && en
    ? [
        `**Plan (demo)** · ${agent.name}`,
        '',
        '1. Read `' + file + '` first to see how it is built today.',
        '2. Split the change in two: data first, then the interface.',
        '3. Run the tests after each step.',
        '',
        'For you to decide: put the change on its own branch, or edit this folder directly?',
        ...(extras.length ? ['', ...extras] : []),
      ].join('\n')
    : plan
    ? [
        `**方案（演示）** · ${agent.name}`,
        '',
        '1. 先读 `' + file + '`，弄清现在的结构。',
        '2. 把要改的地方拆成两步：先改数据，再改界面。',
        '3. 每步改完跑一次测试。',
        '',
        '要你决定：改动放在独立分支，还是直接改当前文件夹？',
        ...(extras.length ? ['', ...extras] : []),
      ].join('\n')
    : en
    ? [`[Simulated · ${agent.name}] Demo task done${/改文件|edit file/i.test(said) ? ': added one line to nodeweare-demo.txt (you can undo it).' : ' (no files were really changed).'}`, ...extras].join('\n\n')
    : [`[Simulated · ${agent.name}] 演示任务做完了${/改文件|edit file/i.test(said) ? '（在 nodeweare-demo.txt 里加了一行，可以撤销）' : '（没有真的改文件）'}。`, ...extras].join('\n\n');
  await say(reply);
  return { text: reply, sessionId: null, usage: null };
}
