/**
 * Offline demo: feeds the same protocol messages a real host would send, so every screen
 * (redline cards, agents, streaming chat) can be tried before pairing a computer.
 */
import { uuidv4 } from './random.js';
import { i18n } from './i18n.js';

const timers = new Map(); // turnId -> interval

function sampleApprovals() {
  const zh = i18n.lang === 'zh';
  const now = Date.now();
  return [
    {
      id: uuidv4(),
      kind: 'approval',
      title: zh ? '申请在电脑上运行项目构建' : 'Request to build a project on the computer',
      riskLevel: 'CRITICAL',
      state: 'pending',
      createdAt: now - 40_000,
      payload: {
        agentName: 'Codex CLI',
        host: 'Studio-PC',
        desktopOnly: true,
        command: 'npm run build',
        risk: {
          reasons: [
            { label: 'Local system-tool operation', labelZh: '本机系统工具操作需要电脑端确认' },
          ],
        },
      },
    },
    {
      id: uuidv4(),
      kind: 'approval',
      title: zh ? '发布 npm 包 @studio/ui 2.4.0' : 'Publish npm package @studio/ui 2.4.0',
      riskLevel: 'HIGH',
      state: 'approved',
      createdAt: now - 26 * 60_000,
      updatedAt: now - 25 * 60_000,
      payload: { agentName: 'Claude Code', host: 'Studio-PC', command: 'npm publish --access public' },
    },
  ];
}

export function startDemo(turnId, agentId, content, handle) {
  const zh = i18n.lang === 'zh';
  if (!turnId) {
    handle(
      {
        kind: 'agent.catalog',
        deviceId: '482-910-374',
        hostName: 'Studio-PC',
        agents: [
          { id: 'demo-coder', name: 'Sim-Coder [Demo]', provider: 'simulator', capabilities: ['chat', 'review'] },
          { id: 'demo-writer', name: 'Sim-Writer [Demo]', provider: 'simulator', capabilities: ['chat', 'summary'] },
          { id: 'ollama', name: 'Ollama (qwen2.5-coder)', provider: 'ollama', capabilities: ['offline'] },
        ],
      },
      { senderRole: 'host' },
    );
    handle({ kind: 'sync.snapshot', items: sampleApprovals(), awayMode: false }, { senderRole: 'host' });
    return;
  }

  const reply = zh
    ? `收到：「${content.slice(0, 40)}」。\n\n这是**演示模式**的模拟回复。连接自己的电脑后，这里会流式显示已共享聊天 Agent 的输出，例如：\n\n- 总结与问答\n- 本机系统工具的批准仍在电脑端完成`
    : `Got it: “${content.slice(0, 40)}”.\n\nThis is a **demo** reply. Once paired, shared chat agents stream their replies here:\n\n- summaries and Q&A\n- local system-tool approvals stay on the computer`;
  const chunks = reply.match(/[\s\S]{1,6}/g) || [reply];
  let i = 0;
  const timer = setInterval(() => {
    if (i < chunks.length) {
      handle({ kind: 'chat.turn.delta', turnId, delta: chunks[i++] }, { senderRole: 'host' });
      return;
    }
    clearInterval(timer);
    timers.delete(turnId);
    handle({ kind: 'chat.turn.done', turnId, ok: true, content: reply }, { senderRole: 'host' });
  }, 45);
  timers.set(turnId, timer);
}

export function stopDemo(turnId, handle) {
  const ids = turnId ? [turnId] : Array.from(timers.keys());
  for (const id of ids) {
    clearInterval(timers.get(id));
    timers.delete(id);
    handle({ kind: 'chat.turn.done', turnId: id, ok: false, error: 'aborted' }, { senderRole: 'host' });
  }
}
