/**
 * Multi-Agent DM & Group Collaboration Router (inspired by Grok Bot / OpenMausBot / Codync).
 *
 * Group modes, all bounded so agents never chat on their own forever:
 * 1) `directed`    (@点名): only @mentioned agents answer (or the agent whose message you quoted).
 * 2) `coordinator` (组长拆单): the lead splits the goal, delegates via @member, then synthesizes.
 * 3) `handoff`     (流水线接力): agent A passes the baton via @AgentB, at most `maxAutoHops` times.
 * 4) `roundtable`  (轮流讨论): everyone speaks in turn for up to `rounds` (1–3) rounds; ends early when
 *                             nobody has anything new to add.
 * 5) `auto`        (自动选人): the lead picks the ONE member best suited to answer, and that member answers.
 *
 * Quoting a message (replyToId) gives every agent the quoted text as context.
 * A message may carry attachments, @file references, an expanded slash command and plan mode (meta).
 * Agent replies carry their progress in meta: tools, todos, subagents, compactions, rateLimit, plan.
 */
import { classifyRisk } from '../risk.mjs';
import { createDeltaCoalescer } from '../util/coalesce.mjs';
import { parseMentions } from './mention.mjs';
import { coordinatorPrompt, delegatePrompt, handoffPrompt, isPass, pickedPrompt, quoteBlock, roundtablePrompt } from './group-prompts.mjs';

export { parseMentions };

const DELTA_FLUSH_MS = 40;
const ABORTED_RE = /aborted by user/i;
const HISTORY_LIMIT = 30;

export class GroupRouter {
  /**
   * @param {{
   *   chatStore: import('./chat-store.mjs').ChatStore,
   *   executeAgentTurn: (args: {
   *     agentRef: string,
   *     conversationId: string,
   *     conversation: object,
   *     messages: Array<{role: string, name: string, content: string}>,
   *     systemPrompt: string,
   *     signal: AbortSignal,
   *     onDelta: (chunk: string) => void,
   *     onTool: (tool: object) => void,
   *   }) => Promise<string | { text: string, sessionId?: string|null, usage?: object|null }>,
   *   requestApprovalGate?: (args: { conversationId: string, agentMember: object, prompt: string, risk: object }) => Promise<{ approved: boolean, note?: string, approvalId?: string }>,
   *   skipPromptGate?: (conv: object, member: object) => boolean,
   *   pickResponder?: (args: { conv: object, lead: object, members: object[], message: object, signal: AbortSignal }) => Promise<{ ref: string, reason?: string, how?: string }>,
   *   onRateLimited?: (hit: { conversationId: string, messageId: string, rateLimit: object }) => void,
   *   onEvent?: (evt: object) => void
   * }} deps
   */
  constructor({ chatStore, executeAgentTurn, requestApprovalGate = null, skipPromptGate = () => false, pickResponder = null, onRateLimited = () => {}, onEvent = () => {} }) {
    this.chatStore = chatStore;
    this.executeAgentTurn = executeAgentTurn;
    this.requestApprovalGate = requestApprovalGate;
    // Agents whose every tool call passes the redline (Claude sessions) don't need the coarse prompt gate.
    this.skipPromptGate = skipPromptGate;
    this.pickResponder = pickResponder;
    this.onRateLimited = onRateLimited;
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

  _patch(messageId, patch) {
    const updated = this.chatStore.updateMessage(messageId, patch);
    if (updated) this._emit('message.updated', updated);
    return updated;
  }

  /**
   * @param {{ conversationId: string, content: string, senderName?: string, replyToId?: string|null,
   *           meta?: { attachments?: object[], refs?: string[], plan?: boolean, prompt?: string, command?: string, auto?: boolean } | null }} input
   */
  async handleUserMessage({ conversationId, content, senderName = 'You', replyToId = null, meta = null }) {
    const conv = this.chatStore.getConversation(conversationId);
    if (!conv) throw new Error('Conversation not found.');
    const trimmed = String(content || '').trim();
    if (!trimmed) throw new Error('Message cannot be empty.');
    if (this.runs.has(conversationId)) throw new Error('Agents are still replying in this conversation. Stop them first.');

    // A quote must point at a message of this same conversation.
    const quoted = replyToId ? this.chatStore.getMessage(String(replyToId)) : null;
    const validQuote = quoted && quoted.conversationId === conversationId && quoted.senderType !== 'system' ? quoted : null;

    const humanMsg = this.chatStore.addMessage({
      conversationId,
      senderType: 'human',
      senderRef: 'human',
      senderName,
      replyToId: validQuote?.id || null,
      content: trimmed,
      status: 'done',
      meta: meta && Object.keys(meta).length ? meta : null,
    });
    this._emit('message.created', humanMsg);

    const controller = new AbortController();
    let markDone;
    const done = new Promise((resolve) => { markDone = resolve; });
    this.runs.set(conversationId, { controller, done });
    this.onEvent({ type: 'conversation.busy', conversationId, busy: true });
    try {
      const systemHint = await this._route(conv, humanMsg, validQuote, controller.signal, Boolean(meta?.plan));
      return systemHint ? { humanMsg, systemHint } : { humanMsg };
    } finally {
      this.runs.delete(conversationId);
      markDone();
      this.onEvent({ type: 'conversation.busy', conversationId, busy: false });
    }
  }

  async _route(conv, humanMsg, quoted, signal, plan = false) {
    const ctx = { conv, signal, plan };
    if (conv.kind === 'dm' || conv.kind === 'task') {
      const target = conv.members[0];
      if (target) await this._turn(ctx, { member: target, trigger: humanMsg });
      return null;
    }
    // Replying to an agent's message addresses that agent (unless you @mention someone else).
    const quotedMember = quoted?.senderType === 'agent' ? conv.members.find((m) => m.ref === quoted.senderRef) || null : null;
    const lead = conv.members.find((m) => m.ref === conv.leadRef) || conv.members[0];
    switch (conv.mode) {
      case 'coordinator':
        return this._coordinator(ctx, humanMsg, lead);
      case 'handoff':
        return this._handoff(ctx, humanMsg, parseMentions(humanMsg.content, conv.members)[0] || quotedMember || lead);
      case 'roundtable':
        return this._roundtable(ctx, humanMsg, lead);
      case 'auto':
        return this._auto(ctx, humanMsg, lead, quotedMember);
      default:
        return this._directed(ctx, humanMsg, quotedMember);
    }
  }

  async _directed(ctx, humanMsg, quotedMember) {
    const { conv } = ctx;
    const mentioned = parseMentions(humanMsg.content, conv.members);
    const targets = mentioned.length ? mentioned : quotedMember ? [quotedMember] : [];
    if (targets.length === 0) {
      return this._system(
        conv.id,
        `当前为 @点名模式（防自动烧 Token）：请用 ${conv.members.map((m) => `@${m.handle}`).join(' / ')} 指定谁来回答，或引用某个 Agent 的消息；也可以在输入框下方把协作方式换成「自动选人」。`,
      );
    }
    // Independent @mentions run side by side.
    await Promise.all(targets.map((member) => this._turn(ctx, { member, trigger: humanMsg })));
    return null;
  }

  async _coordinator(ctx, humanMsg, lead) {
    const { conv, signal } = ctx;
    const teammates = conv.members.filter((m) => m.ref !== lead.ref);
    const leadMsg = await this._turn(ctx, { member: lead, trigger: humanMsg, systemPrompt: coordinatorPrompt(lead, teammates, 'delegate') });
    const delegated = leadMsg?.status === 'done' ? parseMentions(leadMsg.content, teammates) : [];
    if (delegated.length === 0 || signal.aborted) return null;
    await Promise.all(delegated.map((sub) => this._turn(ctx, { member: sub, trigger: leadMsg, hopCount: 1, systemPrompt: delegatePrompt(lead) })));
    if (signal.aborted) return null;
    await this._turn(ctx, { member: lead, trigger: leadMsg, hopCount: 2, systemPrompt: coordinatorPrompt(lead, teammates, 'synthesize') });
    return null;
  }

  async _handoff(ctx, humanMsg, first) {
    const { conv, signal } = ctx;
    let current = first;
    let trigger = humanMsg;
    let hop = 0;
    while (current && hop < conv.maxAutoHops && !signal.aborted) {
      const teammates = conv.members.filter((m) => m.ref !== current.ref);
      const reply = await this._turn(ctx, {
        member: current,
        trigger,
        hopCount: hop,
        systemPrompt: handoffPrompt(current, teammates, hop + 1, conv.maxAutoHops),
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

  /** Everyone speaks in turn (lead first); from round 2 a member may PASS; all passing ends the discussion. */
  async _roundtable(ctx, humanMsg, lead) {
    const { conv, signal } = ctx;
    const order = [lead, ...conv.members.filter((m) => m.ref !== lead.ref)];
    const rounds = Math.max(1, Math.min(3, Number(conv.rounds) || 2));
    for (let round = 1; round <= rounds && !signal.aborted; round += 1) {
      let spoke = 0;
      for (const member of order) {
        if (signal.aborted) break;
        const teammates = order.filter((m) => m.ref !== member.ref);
        const reply = await this._turn(ctx, {
          member,
          trigger: humanMsg,
          systemPrompt: roundtablePrompt(member, teammates, round, rounds),
          meta: { round },
        });
        if (reply?.status !== 'done') continue;
        if (round > 1 && isPass(reply.content)) {
          this._patch(reply.id, { content: '', meta: { ...(reply.meta || {}), passed: true } });
          continue;
        }
        spoke += 1;
      }
      if (signal.aborted || spoke > 0) continue;
      if (round > 1) this._system(conv.id, '大家都没有新的补充，讨论结束。');
      break;
    }
    return null;
  }

  /** The lead picks who answers; an @mention or a quoted agent skips the pick. */
  async _auto(ctx, humanMsg, lead, quotedMember) {
    const { conv, signal } = ctx;
    const mentioned = parseMentions(humanMsg.content, conv.members);
    if (mentioned.length || quotedMember) {
      const targets = mentioned.length ? mentioned : [quotedMember];
      await Promise.all(targets.map((member) => this._turn(ctx, { member, trigger: humanMsg })));
      return null;
    }
    let pick = { ref: lead.ref, reason: '', how: 'fallback' };
    if (this.pickResponder && conv.members.length > 1) {
      const note = this._system(conv.id, `@${lead.handle} 正在判断谁最合适…`);
      try {
        pick = (await this.pickResponder({ conv, lead, members: conv.members, message: humanMsg, signal })) || pick;
      } catch {
        if (signal.aborted) {
          this._patch(note.id, { content: '已停止。' });
          return null;
        }
      }
      const member = conv.members.find((m) => m.ref === pick.ref) || lead;
      const why = pick.how === 'keywords' ? '（按角色关键词匹配）' : pick.how === 'fallback' ? '（没判断出来，组长自己答）' : pick.reason ? `：${pick.reason}` : '';
      this._patch(note.id, {
        content: member.ref === lead.ref ? `@${lead.handle} 自己来回答${why}` : `@${lead.handle} 请 @${member.handle} 来回答${why}`,
        meta: { pick: { ref: member.ref, by: lead.ref, how: pick.how || 'lead' } },
      });
      if (signal.aborted) return null;
      await this._turn(ctx, { member, trigger: humanMsg, systemPrompt: pickedPrompt(member, lead, pick.reason) });
      return null;
    }
    await this._turn(ctx, { member: lead, trigger: humanMsg });
    return null;
  }

  /** One agent reply: redline gate (if needed) -> placeholder -> streamed content. */
  async _turn({ conv, signal, plan = false }, { member, trigger, hopCount = 0, systemPrompt = '', meta = null }) {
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
      meta,
    });
    this._emit('message.created', placeholder);

    if (gated) {
      const decision = await this.requestApprovalGate({ conversationId: conv.id, agentMember: member, prompt: trigger.content, risk, signal });
      if (signal.aborted) return this._patch(placeholder.id, { content: '', status: 'stopped', approvalId: decision.approvalId || null });
      if (!decision.approved) {
        return this._patch(placeholder.id, {
          content: `已按人工红线审批拦截${decision.note ? `（${decision.note}）` : ''}。`,
          status: 'blocked',
          approvalId: decision.approvalId || null,
        });
      }
      this._patch(placeholder.id, { content: '', status: 'streaming', approvalId: decision.approvalId || null });
    }
    return this._stream({ conv, member, messageId: placeholder.id, systemPrompt, signal, baseMeta: meta, plan });
  }

  /** Transcript as the agent sees it: its own replies as assistant turns, everyone else as named user turns. */
  _history(conv, member, excludeId) {
    const recent = this.chatStore.listMessages(conv.id, HISTORY_LIMIT);
    const byId = new Map(recent.map((m) => [m.id, m]));
    return recent
      .filter((m) => m.id !== excludeId && m.senderType !== 'system' && (m.status === 'done' || m.status === 'stopped') && m.content)
      .map((m) => {
        let content = m.content;
        if (m.senderType === 'human' && m.replyToId) {
          const quoted = byId.get(m.replyToId) || this.chatStore.getMessage(m.replyToId);
          if (quoted?.content) content = `${quoteBlock(quoted)}\n\n${content}`;
        }
        if (m.senderType === 'human' && m.meta?.prompt) content = m.meta.prompt; // an expanded slash command
        return {
          role: m.senderType === 'human' ? 'user' : m.senderRef === member.ref ? 'assistant' : 'user',
          name: m.senderName,
          content,
          ...(m.meta?.attachments?.length ? { attachments: m.meta.attachments } : {}),
          ...(m.meta?.refs?.length ? { refs: m.meta.refs } : {}),
        };
      });
  }

  async _stream({ conv, member, messageId, systemPrompt, signal, baseMeta = null, plan = false }) {
    const history = this._history(conv, member, messageId);

    let acc = '';
    const deltas = createDeltaCoalescer((delta) => {
      this.onEvent({ type: 'message.delta', messageId, conversationId: conv.id, delta });
    }, DELTA_FLUSH_MS);

    // Tool timeline (Bash / Edit / Read ...) for session agents, persisted on the message as meta.tools,
    // and the rest of the turn's progress (to-dos, sub-agents, compactions, quota) beside it.
    const tools = [];
    /** @type {{ todos?: object[], subagents?: object[], compactions?: object[], rateLimit?: object }} */
    const progress = {};
    const liveMeta = () => ({ ...(baseMeta || {}), ...(tools.length ? { tools } : {}), ...progress });
    const onTool = (tool) => {
      if (!tool?.id) return;
      const idx = tools.findIndex((t) => t.id === tool.id);
      const next = idx === -1 ? { ...tool, at: Date.now() } : { ...tools[idx], ...tool };
      if (idx === -1) tools.push(next);
      else tools[idx] = next;
      if (tools.length > 200) tools.shift();
      this.chatStore.updateMessage(messageId, { meta: liveMeta() });
      this.onEvent({ type: 'message.tool', messageId, conversationId: conv.id, tool: next });
    };
    const onProgress = (p) => {
      if (!p || typeof p !== 'object') return;
      if (Array.isArray(p.todos)) progress.todos = p.todos;
      if (p.subagent?.id) {
        const list = progress.subagents || [];
        const idx = list.findIndex((a) => a.id === p.subagent.id);
        progress.subagents = idx === -1 ? [...list, p.subagent].slice(-20) : list.map((a, i) => (i === idx ? { ...a, ...p.subagent } : a));
      }
      if (p.compact) progress.compactions = [...(progress.compactions || []), p.compact].slice(-5);
      if (p.rateLimit) progress.rateLimit = p.rateLimit;
      if (p.checkpoint) progress.checkpoint = p.checkpoint;
      this.chatStore.updateMessage(messageId, { meta: liveMeta() });
      this.onEvent({ type: 'message.progress', messageId, conversationId: conv.id, progress: { ...progress } });
    };

    const finish = (patch) => {
      deltas.flush();
      const meta = { ...liveMeta(), ...(patch.meta || {}), ...(plan && patch.status === 'done' ? { plan: true } : {}) };
      return this._patch(messageId, { ...patch, meta: Object.keys(meta).length ? meta : null });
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
        plan,
        onTool,
        onProgress,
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
      if (err?.rateLimit) {
        // Quota hit: no error text in the bubble, the banner explains it and may continue later.
        progress.rateLimit = err.rateLimit;
        const done = finish({ content: acc, status: 'error' });
        this.onRateLimited({ conversationId: conv.id, messageId, rateLimit: err.rateLimit });
        return done;
      }
      return finish({ content: acc ? `${acc}\n\nError: ${message}` : `Error: ${message}`, status: 'error' });
    }
  }
}
