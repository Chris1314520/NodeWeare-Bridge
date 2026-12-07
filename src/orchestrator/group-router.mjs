/**
 * Multi-Agent DM & Group Collaboration Router (inspired by Grok Bot / OpenMausBot / Codync).
 *
 * Supports 3 explicit anti-token-burn group collaboration modes:
 * 1) `directed`    (@点名模式): Only @mentioned agents answer. Zero unwanted chatter.
 * 2) `coordinator` (组长拆单模式): Lead agent decomposes the user's goal, delegates via @member,
 *                                  router runs delegated members, and Lead synthesizes final output.
 * 3) `handoff`     (流水线接力模式): Agent A can pass the baton via @AgentB up to `maxAutoHops` (default 3)
 *                                  with strict self-loop & hop-cap protection.
 */
import { classifyRisk } from '../risk.mjs';
import { createDeltaCoalescer } from '../util/coalesce.mjs';

const DELTA_FLUSH_MS = 40;
const ABORTED_RE = /aborted by user/i;

export function parseMentions(text, members) {
  if (!text || !Array.isArray(members) || members.length === 0) return [];
  // Ignore fenced code blocks and inline code so decorators (@property) or snippets do not trigger handoffs.
  const stripped = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
  if (/(^|\s)@all(\s|$|[,.:;!?，。：；！？])/i.test(stripped)) {
    return [...members];
  }

  const lower = stripped.toLowerCase();
  const matched = [];
  const seen = new Set();
  const tokenRe = /(^|[\s(（\[【，,。:：;；!！?？])@([a-zA-Z0-9\u4e00-\u9fa5._:-]+)/g;
  let m;
  while ((m = tokenRe.exec(lower)) !== null) {
    const token = m[2].replace(/[.,:;!?]+$/, '');
    if (!token) continue;
    const hit = members.find((mem) => {
      const handle = String(mem.handle || '').toLowerCase();
      const name = String(mem.name || '').toLowerCase();
      const refTail = String(mem.ref || '').split(':').pop().toLowerCase();
      return handle === token || refTail === token || name === token;
    });
    if (hit && !seen.has(hit.ref)) {
      seen.add(hit.ref);
      matched.push(hit);
    }
  }
  return matched;
}

function buildCoordinatorSystemPrompt(lead, teammates, phase = 'delegate') {
  const roster = teammates
    .map((m) => `- @${m.handle} (${m.name}, ${m.origin === 'remote' ? `Remote PC: ${m.hostName}` : 'Local PC'})`)
    .join('\n');
  if (phase === 'delegate') {
    return [
      `You are the TEAM COORDINATOR (@${lead.handle}) in a NodeWeare multi-agent group chat.`,
      `Available teammates:\n${roster || '(none)'}`,
      `If another teammate should handle part of the request, mention them explicitly with @handle and clear bounded instructions. Otherwise answer concisely yourself.`,
    ].join('\n\n');
  }
  return `You are the TEAM COORDINATOR (@${lead.handle}). Teammates have reported back above. Synthesize a concise, actionable final summary for the human operator.`;
}

function buildHandoffSystemPrompt(agent, teammates, hopCount, maxAutoHops) {
  const peers = teammates.map((m) => `@${m.handle}`).join(', ');
  return [
    `You are @${agent.handle} (${agent.name}) in a collaborative NodeWeare group (hop ${hopCount}/${maxAutoHops}).`,
    peers ? `Other group members: ${peers}.` : '',
    hopCount < maxAutoHops
      ? `Only mention another member with @handle if you genuinely need to hand off the next step to them.`
      : `You are on the final handoff hop (${maxAutoHops}). Deliver the complete result directly to the human without handing off further.`,
  ]
    .filter(Boolean)
    .join('\n');
}


export class GroupRouter {
  /**
   * @param {{
   *   chatStore: import('./chat-store.mjs').ChatStore,
   *   executeAgentTurn: (args: {
   *     agentRef: string,
   *     conversationId: string,
   *     messages: Array<{role: string, name: string, content: string}>,
   *     systemPrompt: string,
   *     conversation: object,
   *     messages: Array<{role: string, name: string, content: string}>,
   *     systemPrompt: string,
   *     signal: AbortSignal,
   *     onDelta: (chunk: string) => void,
   *     onTool: (tool: object) => void,
   *   }) => Promise<string | { text: string, sessionId?: string|null, usage?: object|null }>,
   *   requestApprovalGate?: (args: { conversationId: string, agentMember: object, prompt: string, risk: object }) => Promise<{ approved: boolean, note?: string, approvalId?: string }>,
   *   skipPromptGate?: (conv: object, member: object) => boolean,
   *   onEvent?: (evt: object) => void
   * }} deps
   */
  constructor({ chatStore, executeAgentTurn, requestApprovalGate = null, skipPromptGate = () => false, onEvent = () => {} }) {
    this.chatStore = chatStore;
    this.executeAgentTurn = executeAgentTurn;
    this.requestApprovalGate = requestApprovalGate;
    // Agents whose every tool call passes the redline (Claude sessions) don't need the coarse prompt gate.
    this.skipPromptGate = skipPromptGate;
    this.onEvent = onEvent;
    /** conversationId -> controller and completion of the run currently in flight */
    this.runs = new Map();
  }

  /** Conversation ids with agents currently working (for UI "stop" affordances). */
  listBusy() {
    return Array.from(this.runs.keys());
  }

  /** Stops every agent turn running in the conversation (local CLIs are killed, remote turns cancelled). */
  stop(conversationId) {
    const run = this.runs.get(conversationId);
    if (!run) return false;
    run.controller.abort();
    return true;
  }

  async stopAll() {
    const runs = [...this.runs.values()];
    for (const run of runs) run.controller.abort();
    await Promise.allSettled(runs.map((run) => run.done));
  }

  _emit(type, message) {
    this.onEvent({ type, message });
  }

  _system(conversationId, content) {
    const msg = this.chatStore.addMessage({
      conversationId,
      senderType: 'system',
      senderRef: 'system',
      senderName: 'Router',
      content,
    });
    this._emit('message.created', msg);
    return msg;
  }

  async handleUserMessage({ conversationId, content, senderName = 'You', replyToId = null }) {
    const conv = this.chatStore.getConversation(conversationId);
    if (!conv) throw new Error('Conversation not found.');
    const trimmed = String(content || '').trim();
    if (!trimmed) throw new Error('Message cannot be empty.');
    if (this.runs.has(conversationId)) throw new Error('Agents are still replying in this conversation. Stop them first.');

    const humanMsg = this.chatStore.addMessage({
      conversationId,
      senderType: 'human',
      senderRef: 'human',
      senderName,
      replyToId,
      content: trimmed,
      status: 'done',
    });
    this._emit('message.created', humanMsg);

    const controller = new AbortController();
    let markDone;
    const done = new Promise((resolve) => { markDone = resolve; });
    this.runs.set(conversationId, { controller, done });
    this.onEvent({ type: 'conversation.busy', conversationId, busy: true });
    try {
      const systemHint = await this._route(conv, humanMsg, controller.signal);
      return systemHint ? { humanMsg, systemHint } : { humanMsg };
    } finally {
      this.runs.delete(conversationId);
      markDone();
      this.onEvent({ type: 'conversation.busy', conversationId, busy: false });
    }
  }

  async _route(conv, humanMsg, signal) {
    const ctx = { conv, signal };

    if (conv.kind === 'dm' || conv.kind === 'task') {
      const target = conv.members[0];
      if (target) await this._turn(ctx, { member: target, trigger: humanMsg, hopCount: 0, systemPrompt: '' });
      return null;
    }

    if (conv.mode === 'directed') {
      const targets = parseMentions(humanMsg.content, conv.members);
      if (targets.length === 0) {
        return this._system(
          conv.id,
          `当前为 @点名模式（防自动烧 Token）：请使用 ${conv.members.map((m) => `@${m.handle}`).join(' / ')} 指定要响应的 Agent，或在右上角切换为「组长拆单」模式。`,
        );
      }
      // Independent @mentions run side by side.
      await Promise.all(
        targets.map((member) => this._turn(ctx, { member, trigger: humanMsg, hopCount: 0, systemPrompt: '' })),
      );
      return null;
    }

    if (conv.mode === 'coordinator') {
      const lead = conv.members.find((m) => m.ref === conv.leadRef) || conv.members[0];
      const teammates = conv.members.filter((m) => m.ref !== lead.ref);
      const leadMsg = await this._turn(ctx, {
        member: lead,
        trigger: humanMsg,
        hopCount: 0,
        systemPrompt: buildCoordinatorSystemPrompt(lead, teammates, 'delegate'),
      });
      const delegated = leadMsg?.status === 'done' ? parseMentions(leadMsg.content, teammates) : [];
      if (delegated.length === 0 || signal.aborted) return null;

      await Promise.all(
        delegated.map((sub) =>
          this._turn(ctx, {
            member: sub,
            trigger: leadMsg,
            hopCount: 1,
            systemPrompt: `You were delegated a bounded subtask by team coordinator @${lead.handle}. Reply concisely with your result.`,
          }),
        ),
      );
      if (signal.aborted) return null;
      await this._turn(ctx, {
        member: lead,
        trigger: leadMsg,
        hopCount: 2,
        systemPrompt: buildCoordinatorSystemPrompt(lead, teammates, 'synthesize'),
      });
      return null;
    }

    // `handoff`: pipeline baton pass bounded by maxAutoHops
    const first =
      parseMentions(humanMsg.content, conv.members)[0] || conv.members.find((m) => m.ref === conv.leadRef) || conv.members[0];
    let current = first;
    let trigger = humanMsg;
    let hop = 0;
    while (current && hop < conv.maxAutoHops && !signal.aborted) {
      const teammates = conv.members.filter((m) => m.ref !== current.ref);
      const reply = await this._turn(ctx, {
        member: current,
        trigger,
        hopCount: hop,
        systemPrompt: buildHandoffSystemPrompt(current, teammates, hop + 1, conv.maxAutoHops),
      });
      if (!reply || reply.status !== 'done') break;
      const next = parseMentions(reply.content, teammates)[0];
      if (!next) break;
      current = next;
      trigger = reply;
      hop += 1;
      if (hop >= conv.maxAutoHops) {
        this._system(conv.id, `已达到自动接力上限（${conv.maxAutoHops} 棒），为防止死循环已交回人工确认。`);
        break;
      }
    }
    return null;
  }

  /** One agent reply: redline gate (if needed) -> placeholder -> streamed content. */
  async _turn({ conv, signal }, { member, trigger, hopCount, systemPrompt }) {
    if (signal.aborted) return null;
    const risk = classifyRisk({ command: trigger.content, action: trigger.content });
    const gated =
      risk.requiresApprovalByDefault && typeof this.requestApprovalGate === 'function' && !this.skipPromptGate(conv, member);

    const placeholder = this.chatStore.addMessage({
      conversationId: conv.id,
      senderType: 'agent',
      senderRef: member.ref,
      senderName: member.name,
      replyToId: trigger.id,
      content: gated ? `检测到 ${risk.level} 风险指令，等待人工红线审批…` : '',
      status: gated ? 'awaiting_approval' : 'streaming',
      hopCount,
    });
    this._emit('message.created', placeholder);

    if (gated) {
      const decision = await this.requestApprovalGate({ conversationId: conv.id, agentMember: member, prompt: trigger.content, risk, signal });
      if (signal.aborted) {
        const stopped = this.chatStore.updateMessage(placeholder.id, { content: '', status: 'stopped', approvalId: decision.approvalId || null });
        this._emit('message.updated', stopped);
        return stopped;
      }
      if (!decision.approved) {
        const blocked = this.chatStore.updateMessage(placeholder.id, {
          content: `已按人工红线审批拦截${decision.note ? `（${decision.note}）` : ''}。`,
          status: 'blocked',
          approvalId: decision.approvalId || null,
        });
        this._emit('message.updated', blocked);
        return blocked;
      }
      const resumed = this.chatStore.updateMessage(placeholder.id, {
        content: '',
        status: 'streaming',
        approvalId: decision.approvalId || null,
      });
      this._emit('message.updated', resumed);
    }
    return this._stream({ conv, member, messageId: placeholder.id, systemPrompt, signal });
  }

  async _stream({ conv, member, messageId, systemPrompt, signal }) {
    const history = this.chatStore
      .listMessages(conv.id, 30)
      .filter(
        (m) =>
          m.id !== messageId &&
          m.senderType !== 'system' &&
          (m.status === 'done' || m.status === 'stopped') &&
          m.content,
      )
      .map((m) => ({
        role: m.senderType === 'human' ? 'user' : m.senderRef === member.ref ? 'assistant' : 'user',
        name: m.senderName,
        content: m.content,
      }));

    let acc = '';
    const deltas = createDeltaCoalescer((delta) => {
      this.onEvent({ type: 'message.delta', messageId, conversationId: conv.id, delta });
    }, DELTA_FLUSH_MS);

    // Tool timeline (Bash / Edit / Read ...) for session agents, persisted on the message as meta.tools.
    const tools = [];
    const onTool = (tool) => {
      if (!tool?.id) return;
      const idx = tools.findIndex((t) => t.id === tool.id);
      const next = idx === -1 ? { ...tool, at: Date.now() } : { ...tools[idx], ...tool };
      if (idx === -1) tools.push(next);
      else tools[idx] = next;
      if (tools.length > 200) tools.shift();
      this.chatStore.updateMessage(messageId, { meta: { tools } });
      this.onEvent({ type: 'message.tool', messageId, conversationId: conv.id, tool: next });
    };

    const finish = (patch) => {
      deltas.flush();
      const updated = this.chatStore.updateMessage(messageId, { ...patch, ...(tools.length || patch.meta ? { meta: { ...(patch.meta || {}), tools } } : {}) });
      this._emit('message.updated', updated);
      return updated;
    };

    try {
      if (signal.aborted) return finish({ content: acc, status: 'stopped' });
      const out = await this.executeAgentTurn({
        agentRef: member.ref,
        conversationId: conv.id,
        conversation: conv,
        messages: history,
        systemPrompt,
        signal,
        onTool,
        onDelta: (chunk) => {
          acc += chunk;
          deltas.push(chunk);
        },
      });
      const finalText = typeof out === 'string' ? out : out?.text;
      const usage = typeof out === 'object' && out?.usage ? out.usage : null;
      if (signal.aborted) return finish({ content: acc, status: 'stopped' });
      // Prefer the streamed text when it is the fuller record (session agents stream every text block).
      const content = acc.trim().length >= String(finalText || '').trim().length ? acc.trim() : finalText;
      return finish({ content: content || '(Empty response)', status: 'done', ...(usage ? { meta: { usage } } : {}) });
    } catch (err) {
      const message = err?.message || String(err);
      if (signal.aborted || ABORTED_RE.test(message)) return finish({ content: acc, status: 'stopped' });
      return finish({ content: acc ? `${acc}\n\nError: ${message}` : `Error: ${message}`, status: 'error' });
    }
  }
}
