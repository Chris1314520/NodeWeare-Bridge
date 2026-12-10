/**
 * Phones allowed to approve redline actions.
 *
 * The room key is shared by every paired device, so a message saying "approved, from the phone"
 * proves nothing on its own. A phone that wants to approve instead holds a P-256 key in its
 * Secure Enclave that only signs after Face ID / Touch ID. It asks to be enrolled once; the
 * person at this computer allows it (desktop-only approval); from then on an "approved" decision
 * counts only when it carries a fresh signature from an enrolled key over this host, this
 * approval and the decision. Rejections never need a signature: blocking is always safe.
 */
import crypto from 'node:crypto';

export const MAX_APPROVERS = 8;
export const SIGNATURE_FRESHNESS_MS = 120_000;
const MAX_PENDING_ENROLLMENTS = 2;

/** Short stable id for a public key: the phone computes the same from its own key. */
export function approverKeyId(publicKeyB64) {
  return crypto.createHash('sha256').update(Buffer.from(String(publicKeyB64), 'base64')).digest('hex').slice(0, 16);
}

/** The exact bytes a phone signs to approve one redline item. */
export function approvalMessage({ hostDeviceId, taskId, state, ts }) {
  return Buffer.from(`nodeweare-approval:v1\n${hostDeviceId}\n${taskId}\n${state}\n${ts}`, 'utf8');
}

/** Parses a base64 SPKI DER public key; null unless it is an EC P-256 key. */
export function parsePhoneKey(publicKeyB64) {
  try {
    const raw = Buffer.from(String(publicKeyB64 || ''), 'base64');
    if (raw.length < 60 || raw.length > 200) return null;
    const key = crypto.createPublicKey({ key: raw, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return null;
    return key;
  } catch {
    return null;
  }
}

const groupKeyId = (keyId) => keyId.match(/.{1,4}/g).join(' ');

export function createPhoneApprovers({ getProfile, patchProfile, approvalGate, onChange = () => {} }) {
  /** keyIds with an enrollment request waiting on the desktop */
  const pendingEnrollments = new Set();

  const all = () => (Array.isArray(getProfile().phoneApprovers) ? getProfile().phoneApprovers : []);

  function list() {
    return all().map(({ keyId, name, addedAt }) => ({ keyId, name, addedAt }));
  }

  function isEnrolled(keyId) {
    return all().some((a) => a.keyId === keyId);
  }

  /**
   * A phone asks to approve with Face ID. Resolves to 'enrolled' | 'rejected' | 'pending' | 'busy' | 'invalid' | 'full'.
   * The decision is taken on this computer only.
   */
  async function enroll({ publicKey, name }) {
    if (!parsePhoneKey(publicKey)) return 'invalid';
    const keyId = approverKeyId(publicKey);
    if (isEnrolled(keyId)) return 'enrolled';
    if (pendingEnrollments.has(keyId)) return 'pending';
    // Anyone holding the room key can ask; don't let them bury the desktop in requests.
    if (pendingEnrollments.size >= MAX_PENDING_ENROLLMENTS) return 'busy';
    if (all().length >= MAX_APPROVERS) return 'full';
    const label = String(name || 'iPhone').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) || 'iPhone';
    pendingEnrollments.add(keyId);
    try {
      const gate = await approvalGate.request({
        agentName: label,
        title: `Let "${label}" approve redline actions with Face ID`,
        summary: 'Asked from a paired phone. Only allow it if this is your phone and the key below matches the one it shows.',
        command: `Phone key ${groupKeyId(keyId)}`,
        allowRoomDecision: false,
        // Only the person at this computer may add an approver, never an already-enrolled phone.
        phoneMayApprove: false,
        risk: { level: 'HIGH', reasons: [{ label: 'Grants a phone the right to approve', labelZh: '授予手机批准红线操作的权限' }] },
      });
      if (!gate.approved) return 'rejected';
      if (!isEnrolled(keyId)) {
        patchProfile({ phoneApprovers: [...all(), { keyId, name: label, publicKey, addedAt: new Date().toISOString() }].slice(-MAX_APPROVERS) });
        onChange();
      }
      return 'enrolled';
    } finally {
      pendingEnrollments.delete(keyId);
    }
  }

  function revoke(keyId) {
    const next = all().filter((a) => a.keyId !== keyId);
    if (next.length === all().length) return false;
    patchProfile({ phoneApprovers: next });
    onChange();
    return true;
  }

  function clear() {
    if (!all().length) return;
    patchProfile({ phoneApprovers: [] });
    onChange();
  }

  /** True when an "approved" decision carries a fresh, valid signature from an enrolled phone. */
  function verifyApproval(payload, now = Date.now()) {
    const { taskId, state, keyId, ts, signature } = payload || {};
    if (state !== 'approved' || typeof taskId !== 'string' || typeof keyId !== 'string' || typeof signature !== 'string') return false;
    const sentAt = Number(ts);
    if (!Number.isFinite(sentAt) || Math.abs(now - sentAt) > SIGNATURE_FRESHNESS_MS) return false;
    const approver = all().find((a) => a.keyId === keyId);
    const key = approver && parsePhoneKey(approver.publicKey);
    if (!key) return false;
    try {
      const data = approvalMessage({ hostDeviceId: getProfile().deviceId, taskId, state, ts: sentAt });
      return crypto.verify('sha256', data, { key, dsaEncoding: 'der' }, Buffer.from(signature, 'base64'));
    } catch {
      return false;
    }
  }

  return { list, isEnrolled, enroll, revoke, clear, verifyApproval };
}
