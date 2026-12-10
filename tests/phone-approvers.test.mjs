import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { BridgeStore } from '../src/store.mjs';
import { createApprovalGate } from '../src/host/approval-gate.mjs';
import { createMobileBridge } from '../src/host/mobile-bridge.mjs';
import { createPhoneApprovers, approverKeyId, approvalMessage, parsePhoneKey } from '../src/host/phone-approvers.mjs';

/** Stands in for the phone's Secure Enclave key: same curve, same DER signatures as CryptoKit. */
function phoneKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKeyB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  return {
    publicKey: publicKeyB64,
    keyId: approverKeyId(publicKeyB64),
    sign: (fields) => crypto.sign('sha256', approvalMessage(fields), { key: privateKey, dsaEncoding: 'der' }).toString('base64'),
  };
}

function host() {
  let profile = { deviceId: 'host-1', hostName: 'Studio-PC', phoneApprovers: [] };
  const store = new BridgeStore(':memory:');
  const events = [];
  const gate = createApprovalGate({ approvalStore: store, broadcast: (e) => events.push(e), getHostClient: () => null, getProfile: () => profile });
  const patchProfile = (fields) => (profile = { ...profile, ...fields });
  const approvers = createPhoneApprovers({ getProfile: () => profile, patchProfile, approvalGate: gate });
  const client = new EventEmitter();
  const sent = [];
  client.sendEncrypted = async (payload) => { sent.push(payload); };
  const bridge = createMobileBridge({
    approvalStore: store, approvalGate: gate, phoneApprovers: approvers, broadcast: () => {},
    getProfile: () => profile, setAwayMode: () => {}, getLocalAgents: () => [], runAgentTurn: async () => '',
  });
  bridge.attach(client);
  const fromPhone = (payload) => client.emit('message', payload, { senderRole: 'mobile', senderId: 'mobile-a' });
  const pendingId = () => events.filter((e) => e.type === 'approval.created').at(-1).item.id;
  return { gate, approvers, store, sent, fromPhone, pendingId, profile: () => profile, close: () => { gate.close(); store.close(); } };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
const risky = (gate, extra = {}) =>
  gate.request({ agentName: 'Claude Code', title: 'rm -rf build', summary: 'Build cleanup', command: 'rm -rf build', risk: { level: 'HIGH', reasons: [] }, allowRoomDecision: false, ...extra });

test('only P-256 public keys can enroll', () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  assert.equal(parsePhoneKey(rsa), null);
  assert.equal(parsePhoneKey('not a key'), null);
  assert.ok(parsePhoneKey(phoneKey().publicKey));
});

test('a phone enrolls only after the desktop allows it, and that request cannot be approved from a phone', async () => {
  const h = host();
  const phone = phoneKey();
  try {
    h.fromPhone({ kind: 'approver.enroll', publicKey: phone.publicKey, name: 'Chris iPhone' });
    await settle();
    const enrollId = h.pendingId();
    const item = h.store.get(enrollId);
    assert.equal(item.payload.phoneApprove, 'never');
    assert.match(item.payload.command, new RegExp(phone.keyId.slice(0, 4)));
    // Even a correctly signed approval cannot settle an enrollment.
    const ts = Date.now();
    h.fromPhone({ kind: 'approval.decision', taskId: enrollId, state: 'approved', keyId: phone.keyId, ts, signature: phone.sign({ hostDeviceId: 'host-1', taskId: enrollId, state: 'approved', ts }) });
    await settle();
    assert.equal(h.gate.isPending(enrollId), true);
    h.gate.decide(enrollId, { approved: true });
    await settle();
    assert.deepEqual(h.approvers.list().map((a) => [a.keyId, a.name]), [[phone.keyId, 'Chris iPhone']]);
    assert.deepEqual(h.sent.at(-1), { kind: 'approver.status', keyId: phone.keyId, status: 'enrolled' });
  } finally {
    h.close();
  }
});

test('an enrolled phone approves with a fresh signature; anything else is ignored', async () => {
  const h = host();
  const phone = phoneKey();
  const stranger = phoneKey();
  h.profile().phoneApprovers.push({ keyId: phone.keyId, name: 'iPhone', publicKey: phone.publicKey, addedAt: '' });
  try {
    const decision = risky(h.gate);
    const id = h.pendingId();
    assert.equal(h.store.get(id).payload.phoneApprove, 'signed');
    const now = Date.now();
    const sig = (fields) => phone.sign({ hostDeviceId: 'host-1', taskId: id, state: 'approved', ts: now, ...fields });
    const tries = [
      { keyId: phone.keyId, ts: now },                                                     // no signature
      { keyId: phone.keyId, ts: now, signature: sig({ taskId: 'other' }) },                // signed for another item
      { keyId: phone.keyId, ts: now, signature: sig({ hostDeviceId: 'host-2' }) },         // signed for another computer
      { keyId: phone.keyId, ts: now - 5 * 60_000, signature: sig({ ts: now - 5 * 60_000 }) }, // stale
      { keyId: stranger.keyId, ts: now, signature: stranger.sign({ hostDeviceId: 'host-1', taskId: id, state: 'approved', ts: now }) }, // not enrolled
    ];
    for (const t of tries) h.fromPhone({ kind: 'approval.decision', taskId: id, state: 'approved', ...t });
    await settle();
    assert.equal(h.gate.isPending(id), true, 'none of the bad approvals may pass');
    h.fromPhone({ kind: 'approval.decision', taskId: id, state: 'approved', keyId: phone.keyId, ts: now, signature: sig({}) });
    const result = await decision;
    assert.equal(result.approved, true);
    assert.equal(h.store.get(id).decisionNote, 'Approved on the phone with Face ID');
  } finally {
    h.close();
  }
});

test('rejecting from the phone still needs no signature', async () => {
  const h = host();
  try {
    const decision = risky(h.gate);
    h.fromPhone({ kind: 'approval.decision', taskId: h.pendingId(), state: 'rejected', decisionNote: 'Rejected on iOS' });
    assert.equal((await decision).approved, false);
  } finally {
    h.close();
  }
});

test('revoking a phone stops its approvals', async () => {
  const h = host();
  const phone = phoneKey();
  h.profile().phoneApprovers.push({ keyId: phone.keyId, name: 'iPhone', publicKey: phone.publicKey, addedAt: '' });
  try {
    assert.equal(h.approvers.revoke(phone.keyId), true);
    assert.equal(h.approvers.revoke(phone.keyId), false);
    risky(h.gate);
    const id = h.pendingId();
    const ts = Date.now();
    h.fromPhone({ kind: 'approval.decision', taskId: id, state: 'approved', keyId: phone.keyId, ts, signature: phone.sign({ hostDeviceId: 'host-1', taskId: id, state: 'approved', ts }) });
    await settle();
    assert.equal(h.gate.isPending(id), true);
  } finally {
    h.close();
  }
});
