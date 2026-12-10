/**
 * Redline approval gate: parks a risky agent action until a human decides on the desktop
 * or the paired phone, then resumes it. One gate serves group chat, remote turns and mobile tasks.
 */
import { ProtocolError } from '../protocol.mjs';
import { sendRedactedPushAlert } from '../notify.mjs';
const APPROVAL_TIMEOUT_MS = 180_000;

export function createApprovalGate({ approvalStore, broadcast, getHostClient, getProfile }) {
  /** @type {Map<string, { resolve: Function, timer: any }>} */
  const waiters = new Map();
  let closed = false;

  function sendToRoom(payload) {
    getHostClient()?.sendEncrypted(payload).catch(() => {});
  }

  function request({ agentName, hostName, title, summary, command, diff = null, risk, conversationId = null, signal = null, allowRoomDecision = true, phoneMayApprove = true }) {
    if (closed || signal?.aborted) return Promise.resolve({ approved: false, note: 'Approval canceled' });
    const profile = getProfile();
    const id = crypto.randomUUID();
    const { item } = approvalStore.upsertItem({
      id,
      kind: 'approval',
      senderId: `host-${profile.deviceId}`,
      targetPeer: 'operator',
      title: String(title).slice(0, 200),
      riskLevel: risk.level,
      payload: {
        conversationId,
        agentName,
        host: hostName || profile.hostName,
        command: String(command || '').slice(0, 1000),
        diff,
        summary,
        risk,
        desktopOnly: !allowRoomDecision,
        // How a paired phone may approve: 'open' (any room member), 'signed' (Face ID-signed by an enrolled phone), 'never'.
        phoneApprove: allowRoomDecision ? 'open' : phoneMayApprove ? 'signed' : 'never',
      },
    });
    return new Promise((resolveGate) => {
      const timer = setTimeout(() => {
        cancel(id, 'Timed out waiting for approval');
      }, APPROVAL_TIMEOUT_MS);
      timer.unref?.();
      const onAbort = () => cancel(id, 'Approval canceled');
      waiters.set(id, { resolve: resolveGate, timer, signal, onAbort, allowRoomDecision, phoneMayApprove });
      signal?.addEventListener('abort', onAbort, { once: true });
      broadcast({ type: 'approval.created', item });
      sendToRoom({ kind: 'approval.request', item });
      if (profile.notifyUrl) {
        sendRedactedPushAlert(profile.notifyUrl, {
          riskLevel: risk.level,
          agentName,
        }).catch(() => {});
      }
    });
  }

  function decide(id, { approved, note = '', echoToRoom = true }) {
    if (!waiters.has(id) || approvalStore.get(id)?.kind !== 'approval') {
      throw new ProtocolError('Approval already decided or expired.', 409);
    }
    const state = approved ? 'approved' : 'rejected';
    const updated = approvalStore.resolveItem(id, { state, decisionNote: note || null });
    broadcast({ type: 'approval.updated', item: updated });
    if (echoToRoom) {
      sendToRoom({
        kind: 'approval.decision',
        taskId: id,
        state,
        decisionNote: note || null,
        decidedBy: `host-${getProfile().deviceId}`,
        ts: Date.now(),
      });
    }
    const waiter = waiters.get(id);
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.signal?.removeEventListener('abort', waiter.onAbort);
      waiters.delete(id);
      waiter.resolve({ approved, note: note || '', approvalId: id });
    }
    return updated;
  }

  function cancel(id, note) {
    if (!waiters.has(id)) return;
    decide(id, { approved: false, note });
  }

  return {
    request,
    decide,
    isPending(id) {
      return waiters.has(id);
    },
    /** A room message may always reject; it may approve when the item is open to the room, or signed by an enrolled phone. */
    canDecideFromRoom(id, approved, signedByPhone = false) {
      const waiter = waiters.get(id);
      return Boolean(waiter && (!approved || waiter.allowRoomDecision || (signedByPhone && waiter.phoneMayApprove)));
    },
    cancelAll(note) {
      for (const id of [...waiters.keys()]) cancel(id, note);
    },
    close() {
      closed = true;
      for (const id of [...waiters.keys()]) cancel(id, 'Host shutting down');
    },
  };
}
