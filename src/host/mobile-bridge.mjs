/**
 * Bridges the host's own E2EE room with paired phones:
 * sync snapshots, approval decisions (Face ID-signed approvals, see host/phone-approvers.mjs), away-mode toggles, phone-dispatched tasks, and the live view
 * of agent work (live.*, handled by host/live-feed.mjs).
 * (Phone chat turns are served by RemotePeerManager, exactly like a remote PC.)
 */
import { classifyRisk } from '../risk.mjs';
import { isStaleAction } from '../protocol.mjs';
import { canShareRemoteAgent, boundedReply } from '../orchestrator/remote-manager.mjs';
import { approverKeyId } from './phone-approvers.mjs';

export function createMobileBridge({ approvalStore, approvalGate, phoneApprovers = null, broadcast, getProfile, setAwayMode, getLocalAgents, runAgentTurn, liveFeed = null }) {
  /** @type {Map<string, object>} MCP / CLI agents that announced presence in the room */
  const observedPeers = new Map();
  const tasks = new Map();
  const operations = new Set();
  let activeClient = null;

  async function sendSnapshot(client, requestId) {
    const pending = approvalStore.list({ kind: 'approval', state: 'pending', limit: 40 });
    const recent = approvalStore.list({ limit: 40 });
    const items = [...new Map([...pending, ...recent].map((item) => [item.id, item])).values()];
    const peers = Array.from(observedPeers.values()).slice(-32).map((peer) => ({
      agentId: String(peer.agentId || '').slice(0, 128),
      agentName: String(peer.agentName || '').slice(0, 128),
      role: String(peer.role || '').slice(0, 32),
      tool: String(peer.tool || '').slice(0, 64),
      lastSeen: peer.lastSeen,
    }));
    const base = { kind: 'sync.snapshot', peers, awayMode: Boolean(getProfile().awayMode), snapshotComplete: false,
      // Key ids (hashes of public keys) of phones allowed to approve with Face ID.
      phoneApprovers: phoneApprovers ? phoneApprovers.list().map((a) => a.keyId) : [],
      ...(typeof requestId === 'string' && requestId.length <= 80 ? { requestId } : {}) };
    let batch = [];
    const flush = async (snapshotComplete = false) => {
      await client
        .sendEncrypted({ ...base, snapshotComplete, items: batch }, { ephemeral: Boolean(requestId) })
        .catch(() => {});
      batch = [];
    };
    for (const item of items) {
      // The phone needs approval metadata, not the full submitted task body or generated result.
      const compact = item.kind === 'approval'
        ? { ...item, result: null }
        : { ...item, payload: { agentName: item.payload?.agentName, targetAgentId: item.payload?.targetAgentId }, result: item.result ? { output: String(item.result.output || '').slice(0, 2000) } : null };
      if (Buffer.byteLength(JSON.stringify({ ...base, items: [compact] }), 'utf8') > 25_000) continue;
      if (batch.length && Buffer.byteLength(JSON.stringify({ ...base, items: [...batch, compact] }), 'utf8') > 25_000) await flush();
      batch.push(compact);
    }
    await flush(true);
  }

  async function runPhoneTask(client, payload, envelope) {
    const targetId = String(payload.item.targetPeer);
    const agent = getLocalAgents().find(
      (a) => (a.id === targetId || a.ref === targetId) && canShareRemoteAgent(a) && a.sharedToRemote && a.authStatus === 'ready',
    );
    if (!agent) return;
    const profile = getProfile();
    const send = (update) => client.sendEncrypted({ kind: 'task.update', taskId: payload.item.id, ...update }).catch(() => {});

    try {
      const { item, deduplicated } = approvalStore.upsertItem({
        id: payload.item.id,
        kind: 'task',
        senderId: envelope.senderId,
        targetPeer: `host-${profile.deviceId}`,
        title: String(payload.item.title || `Task for ${agent.name}`).slice(0, 200),
        riskLevel: payload.item.riskLevel || 'LOW',
        payload: { ...(payload.item.payload || {}), targetAgentId: targetId, taskTitle: payload.item.title || '' },
      });
      if (deduplicated) return send({ state: item.state, decisionNote: item.decisionNote, result: item.result });
    } catch {
      return; // duplicate / conflicting replay: never execute twice
    }

    const controller = new AbortController();
    const taskId = payload.item.id;
    tasks.set(taskId, { controller, senderId: envelope.senderId });
    const finish = async (state, decisionNote = null, result = null) => {
      let item;
      try {
        item = approvalStore.resolveItem(taskId, { state, decisionNote, result });
      } catch {
        item = approvalStore.get(taskId) || { state, decisionNote, result };
      }
      await send({ state: item.state, decisionNote: item.decisionNote, result: item.result });
    };
    const prompt = String(payload.item.payload?.instructions || payload.item.title || '');
    const risk = classifyRisk({ command: prompt, action: prompt });
    try {
      if (risk.requiresApprovalByDefault) {
        const gate = await approvalGate.request({
          agentName: agent.name,
          hostName: profile.hostName,
          title: `[${agent.name}] ${risk.level} mobile task requires confirmation`,
          summary: 'Dispatched from paired phone.',
          command: prompt,
          risk,
          signal: controller.signal,
          allowRoomDecision: false,
        });
        if (!gate.approved) {
          return await finish(controller.signal.aborted ? 'canceled' : 'rejected', gate.note || 'Blocked by approval gate');
        }
      }
      if (controller.signal.aborted || client !== activeClient) return await finish('canceled', 'Task canceled');
      approvalStore.resolveItem(taskId, { state: 'running' });
      await send({ state: 'running' });
      if (controller.signal.aborted || client !== activeClient) return await finish('canceled', 'Task canceled');
      const output = await runAgentTurn({
        agent,
        messages: [{ role: 'user', content: prompt }],
        systemPrompt: `You are ${agent.name} on ${profile.hostName}, executing a phone-dispatched task concisely.`,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return await finish('canceled', 'Task canceled');
      await finish('completed', null, { output: boundedReply(output) });
    } catch (err) {
      const note = boundedReply(err?.message || String(err));
      await finish(controller.signal.aborted ? 'canceled' : 'failed', note);
    } finally {
      tasks.delete(taskId);
    }
  }

  return {
    /** Wire a (re)started host room client. Safe to call again after a pairing reset. */
    attach(client) {
      activeClient = client;
      client.on('disconnected', () => {
        if (activeClient !== client) return;
        for (const task of tasks.values()) task.controller.abort();
      });
      client.on('message', async (payload, envelope) => {
        if (activeClient !== client) return;
        try {
          switch (payload.kind) {
            case 'presence':
              if (payload.peer?.agentId && payload.peer.role !== 'mobile' && payload.peer.tool !== 'daemon') {
                if (!observedPeers.has(payload.peer.agentId) && observedPeers.size >= 128) observedPeers.delete(observedPeers.keys().next().value);
                observedPeers.set(payload.peer.agentId, { ...payload.peer, lastSeen: Date.now() });
              }
              break;
            case 'sync.request':
              await sendSnapshot(client, payload.requestId);
              break;
            case 'approval.decision': {
              const signed = payload.state === 'approved' && Boolean(phoneApprovers?.verifyApproval(payload));
              if (envelope.senderRole === 'mobile' && ['approved', 'rejected'].includes(payload.state) && payload.taskId && approvalGate.canDecideFromRoom(payload.taskId, payload.state === 'approved', signed)) {
                try {
                  approvalGate.decide(payload.taskId, {
                    approved: payload.state === 'approved',
                    note: signed ? 'Approved on the phone with Face ID' : String(payload.decisionNote || '').slice(0, 200),
                    echoToRoom: true,
                  });
                } catch {
                  // Concurrent desktop decision already settled this approval.
                }
              }
              break;
            }
            case 'approver.enroll':
              // Waits for the person at this computer, so it must not hold up other room messages.
              if (envelope.senderRole === 'mobile' && phoneApprovers && typeof payload.publicKey === 'string') {
                const publicKey = payload.publicKey;
                phoneApprovers
                  .enroll({ publicKey, name: payload.name })
                  .then((status) => client.sendEncrypted({ kind: 'approver.status', keyId: approverKeyId(publicKey), status }))
                  .catch(() => {});
              }
              break;
            case 'away.mode':
              if (envelope.senderRole === 'mobile' && payload.enabled === true) setAwayMode(true);
              break;
            case 'task.submit':
              if (envelope.senderRole === 'mobile' && payload.item?.senderId === envelope.senderId && payload.item?.id && payload.item?.targetPeer && !isStaleAction(payload, envelope)) {
                const operation = runPhoneTask(client, payload, envelope);
                operations.add(operation);
                try { await operation; } catch { /* failed task stays in ledger for reconciliation */ } finally { operations.delete(operation); }
              }
              break;
            case 'task.cancel': {
              const task = tasks.get(payload.taskId);
              if (envelope.senderRole === 'mobile' && task?.senderId === envelope.senderId) task.controller.abort();
              break;
            }
            default:
              // live.stop is an action: refuse a stale replay, like task.submit.
              if (liveFeed && !isStaleAction(payload, envelope)) await liveFeed.handle(payload, envelope);
              break;
          }
        } catch {
          // Never let an async EventEmitter handler crash the host process.
        }
      });
    },
    async clear() {
      activeClient = null;
      liveFeed?.clear();
      for (const task of tasks.values()) task.controller.abort();
      observedPeers.clear();
      await Promise.allSettled([...operations]);
    },
  };
}
