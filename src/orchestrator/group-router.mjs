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

export function parseMentions(text, members) {
  if (!text || !Array.isArray(members) || members.length === 0) return [];
  const lower = String(text).toLowerCase();
  if (/(^|\s)@all(\s|$|[,.:;!?，。：；！？])/i.test(text)) {
    return [...members];
  }

  const matched = [];
  const seen = new Set();
  const tokenRe = /@([a-zA-Z0-9\u4e00-\u9fa5._:-]+)/g;
  let m;
  while ((m = tokenRe.exec(lower)) !== null) {
    const token = m[1].replace(/[.,:;!?]+$/, '');
    if (!token) continue;
    const hit = members.find((mem) => {
      const handle = String(mem.handle || '').toLowerCase();
      const name = String(mem.name || '').toLowerCase();
      const refTail = String(mem.ref || '').split(':').pop().toLowerCase();
      return handle === token || refTail === token || name === token || handle.startsWith(token);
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
   *     onDelta: (chunk: string) => void
   *   }) => Promise<string>,
   *   requestApprovalGate?: (args: { conversationId: string, agentMember: object, prompt: string, risk: object }) => Promise<{ approved: boolean, note?: string, approvalId?: string }>,
   *   onEvent?: (evt: object) => void
   * }} deps
   */
  constructor({ chatStore, executeAgentTurn, requestApprovalGate = null, onEvent = () => {} }) {
    this.chatStore = chatStore;
    this.executeAgentTurn = executeAgentTurn;
    this.requestApprovalGate = requestApprovalGate;
    this.onEvent = onEvent;
  }

  async handleUserMessage({ conversationId, content, senderName = 'You', replyToId = null }) {
    const conv = this.chatStore.getConversation(conversationId);
    if (!conv) throw new Error('Conversation not found.');
    const trimmed = String(content || '').trim();
    if (!trimmed) throw new Error('Message cannot be empty.');

    const humanMsg = this.chatStore.addMessage({
      conversationId,
      senderType: 'human',
      senderRef: 'human',
      senderName,
      replyToId,
      content: trimmed,
      status: 'done',
    });
    this.onEvent({ type: 'message.created', message: humanMsg });

    // Dispatch asynchronously or await depending on mode
    if (conv.kind === 'dm') {
      const target = conv.members[0];
      if (target) {
        await this._runSingleMemberTurn({ conv, member: target, triggerMsg: humanMsg, hopCount: 0, systemPrompt: '' });
      }
      return { humanMsg };
    }

    // Group Chat routing
    if (conv.mode === 'directed') {
      const targets = parseMentions(trimmed, conv.members);
      if (targets.length === 0) {
        const hint = this.chatStore.addMessage({
          conversationId,
          senderType: 'system',
          senderRef: 'system',
          senderName: 'Router',
          content: `当前为 @点名模式（防自动烧 Token）：请使用 ${conv.members.map((m) => `@${m.handle}`).join(' / ')} 指定要响应的 Agent，或在右上角切换为「组长拆单」模式。`,
        });
        this.onEvent({ type: 'message.created', message: hint });
        return { humanMsg, systemHint: hint };
      }
      for (const member of targets) {
        await this._runSingleMemberTurn({ conv, member, triggerMsg: humanMsg, hopCount: 0, systemPrompt: '' });
      }
      return { humanMsg };
    }

    if (conv.mode === 'coordinator') {
      const lead = conv.members.find((m) => m.ref === conv.leadRef) || conv.members[0];
      const teammates = conv.members.filter((m) => m.ref !== lead.ref);
      const leadMsg = await this._runSingleMemberTurn({
        conv,
        member: lead,
        triggerMsg: humanMsg,
        hopCount: 0,
        systemPrompt: buildCoordinatorSystemPrompt(lead, teammates, 'delegate'),
      });
      if (leadMsg?.status === 'done' && teammates.length > 0) {
        const delegated = parseMentions(leadMsg.content, teammates);
        if (delegated.length > 0) {
          for (const sub of delegated) {
            await this._runSingleMemberTurn({
              conv,
              member: sub,
              triggerMsg: leadMsg,
              hopCount: 1,
              systemPrompt: `You were delegated a bounded subtask by team coordinator @${lead.handle}. Reply concisely with your result.`,
            });
          }
          // Final synthesis by Lead
          await this._runSingleMemberTurn({
            conv,
            member: lead,
            triggerMsg: leadMsg,
            hopCount: 2,
            systemPrompt: buildCoordinatorSystemPrompt(lead, teammates, 'synthesize'),
          });
        }
      }
      return { humanMsg };
    }

    // Group `handoff` (pipeline baton pass bounded by maxAutoHops)
    const initialTargets = parseMentions(trimmed, conv.members);
    const first = initialTargets[0] || conv.members.find((m) => m.ref === conv.leadRef) || conv.members[0];
    let currentMember = first;
    let trigger = humanMsg;
    let hop = 0;

    while (currentMember && hop < conv.maxAutoHops) {
      const teammates = conv.members.filter((m) => m.ref !== currentMember.ref);
      const reply = await this._runSingleMemberTurn({
        conv,
        member: currentMember,
        triggerMsg: trigger,
        hopCount: hop,
        systemPrompt: buildHandoffSystemPrompt(currentMember, teammates, hop + 1, conv.maxAutoHops),
      });
      if (!reply || reply.status !== 'done') break;
      const nextMentions = parseMentions(reply.content, teammates);
      if (nextMentions.length === 0) break;
      currentMember = nextMentions[0];
      trigger = reply;
      hop += 1;
      if (hop >= conv.maxAutoHops) {
        const capNotice = this.chatStore.addMessage({
          conversationId,
          senderType: 'system',
          senderRef: 'system',
          senderName: 'Router',
          content: `已达到自动接力上限（${conv.maxAutoHops} 棒），为防止死循环已交回人工确认。`,
        });
        this.onEvent({ type: 'message.created', message: capNotice });
        break;
      }
    }

    return { humanMsg };
  }

  async _runSingleMemberTurn({ conv, member, triggerMsg, hopCount, systemPrompt }) {
    // Check deterministic redline risk before letting any local or remote agent execute destructive directives
    const risk = classifyRisk({ command: triggerMsg.content, action: triggerMsg.content });
    if (risk.requiresApprovalByDefault && typeof this.requestApprovalGate === 'function') {
      const gateMsg = this.chatStore.addMessage({
        conversationId: conv.id,
        senderType: 'agent',
        senderRef: member.ref,
        senderName: member.name,
        replyToId: triggerMsg.id,
        content: `⚠️ 检测到 ${risk.level} 风险指令，等待人工红线审批后继续...`,
        status: 'awaiting_approval',
        hopCount,
      });
      this.onEvent({ type: 'message.created', message: gateMsg });

      const decision = await this.requestApprovalGate({
        conversationId: conv.id,
        agentMember: member,
        prompt: triggerMsg.content,
        risk,
      });
      if (!decision.approved) {
        const blocked = this.chatStore.updateMessage(gateMsg.id, {
          content: `✕ 已按人工红线审批拦截${decision.note ? `（指令：${decision.note}）` : ''}。`,
          status: 'done',
          approvalId: decision.approvalId || null,
        });
        this.onEvent({ type: 'message.updated', message: blocked });
        return blocked;
      }
      this.chatStore.updateMessage(gateMsg.id, {
        content: `✓ 审批通过，正在由 ${member.name} 执行...`,
        status: 'streaming',
        approvalId: decision.approvalId || null,
      });
      return this._streamIntoMessage({ conv, member, existingMsgId: gateMsg.id, systemPrompt });
    }

    const placeholder = this.chatStore.addMessage({
      conversationId: conv.id,
      senderType: 'agent',
      senderRef: member.ref,
      senderName: member.name,
      replyToId: triggerMsg.id,
      content: '',
      status: 'streaming',
      hopCount,
    });
    this.onEvent({ type: 'message.created', message: placeholder });
    return this._streamIntoMessage({ conv, member, existingMsgId: placeholder.id, systemPrompt });
  }

  async _streamIntoMessage({ conv, member, existingMsgId, systemPrompt }) {
    const history = this.chatStore
      .listMessages(conv.id, 30)
      .filter((m) => m.id !== existingMsgId && m.senderType !== 'system' && m.status === 'done')
      .map((m) => ({
        role: m.senderType === 'human' ? 'user' : m.senderRef === member.ref ? 'assistant' : 'user',
        name: m.senderName,
        content: m.content,
      }));

    let acc = '';
    try {
      const finalText = await this.executeAgentTurn({
        agentRef: member.ref,
        conversationId: conv.id,
        messages: history,
        systemPrompt,
        onDelta: (chunk) => {
          acc += chunk;
          this.onEvent({ type: 'message.delta', messageId: existingMsgId, conversationId: conv.id, delta: chunk, content: acc });
        },
      });
      const updated = this.chatStore.updateMessage(existingMsgId, {
        content: finalText || acc || '(Empty response)',
        status: 'done',
      });
      this.onEvent({ type: 'message.updated', message: updated });
      return updated;
    } catch (err) {
      const updated = this.chatStore.updateMessage(existingMsgId, {
        content: `Error: ${err?.message || String(err)}`,
        status: 'error',
      });
      this.onEvent({ type: 'message.updated', message: updated });
      return updated;
    }
  }
}
