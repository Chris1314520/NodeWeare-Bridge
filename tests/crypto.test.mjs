import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRoomId,
  generateSecretKey,
  keyFingerprint,
  encryptEnvelope,
  decryptEnvelope,
  buildPairingUrl,
  parsePairingUrl,
} from '../src/crypto.mjs';
import {
  encryptEnvelope as browserEncrypt,
  decryptEnvelope as browserDecrypt,
  keyFingerprint as browserFingerprint,
} from '../web/assets/crypto-browser.js';

test('E2EE AES-256-GCM roundtrip works identically between Node and Browser crypto', async () => {
  const roomId = generateRoomId();
  const keyB64 = generateSecretKey();
  const payload = { kind: 'approval.request', title: 'Deploy production', command: 'npm test && wrangler deploy' };

  // Node encrypt -> Browser decrypt
  const envFromNode = await encryptEnvelope({
    roomId,
    senderId: 'codex-pc',
    senderRole: 'agent',
    payload,
    keyB64,
  });
  assert.equal(envFromNode.type, 'cipher');
  assert.ok(!JSON.stringify(envFromNode).includes('wrangler deploy'), 'Ciphertext must never contain plaintext');

  const decByBrowser = await browserDecrypt(envFromNode, keyB64);
  assert.deepEqual(decByBrowser, payload);

  // Browser encrypt -> Node decrypt
  const decision = { kind: 'approval.decision', taskId: crypto.randomUUID(), state: 'rejected', decisionNote: '先跑测试' };
  const envFromBrowser = await browserEncrypt({
    roomId,
    senderId: 'mobile-1',
    senderRole: 'mobile',
    payload: decision,
    keyB64,
  });
  const decByNode = await decryptEnvelope(envFromBrowser, keyB64);
  assert.deepEqual(decByNode, decision);

  // Key fingerprints match byte-for-byte
  assert.equal(await browserFingerprint(keyB64), keyFingerprint(keyB64));
});

test('E2EE rejects wrong key, ciphertext tampering, and AAD room/sender splicing', async () => {
  const roomId = generateRoomId();
  const keyA = generateSecretKey();
  const keyB = generateSecretKey();
  const env = await encryptEnvelope({
    roomId,
    senderId: 'agent-1',
    senderRole: 'agent',
    payload: { kind: 'presence', ok: true },
    keyB64: keyA,
  });

  await assert.rejects(() => decryptEnvelope(env, keyB));
  await assert.rejects(() => decryptEnvelope({ ...env, roomId: 'nw_different_room' }, keyA));
  await assert.rejects(() => decryptEnvelope({ ...env, senderId: 'spoofed-agent' }, keyA));
  const flippedCt = `${env.ct.slice(0, -2)}${env.ct.endsWith('AA') ? 'BB' : 'AA'}`;
  await assert.rejects(() => decryptEnvelope({ ...env, ct: flippedCt }, keyA));
});

test('Pairing URL keeps secret key strictly in URL #fragment, never query string', () => {
  const roomId = generateRoomId();
  const keyB64 = generateSecretKey();
  const url = buildPairingUrl({
    webOrigin: 'https://demo.trycloudflare.com',
    roomId,
    keyB64,
  });
  const parsedUrl = new URL(url);
  assert.equal(parsedUrl.search, '', 'Query string must remain empty so key is never logged by servers');
  assert.ok(parsedUrl.hash.includes(`key=${keyB64}`));
  const extracted = parsePairingUrl(url);
  assert.equal(extracted.roomId, roomId);
  assert.equal(extracted.keyB64, keyB64);
});
