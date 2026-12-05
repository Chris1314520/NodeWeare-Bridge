import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRoomId,
  generateSecretKey,
  keyFingerprint,
  deriveRoomAuthToken,
  encryptEnvelope,
  decryptEnvelope,
  buildPairingUrl,
  parsePairingUrl,
} from '../src/crypto.mjs';

test('E2EE AES-256-GCM roundtrip works identically with fixed iOS/Node vectors', async () => {
  const roomId = generateRoomId();
  const keyB64 = generateSecretKey();
  const payload = { kind: 'approval.request', title: 'Deploy production', command: 'npm test && wrangler deploy' };

  const envFromNode = await encryptEnvelope({
    roomId,
    senderId: 'codex-pc',
    senderRole: 'agent',
    payload,
    keyB64,
  });
  assert.equal(envFromNode.type, 'cipher');
  assert.ok(!JSON.stringify(envFromNode).includes('wrangler deploy'), 'Ciphertext must never contain plaintext');
  assert.deepEqual(await decryptEnvelope(envFromNode, keyB64), payload);

  // Verify fixed cross-platform iOS Swift CryptoKit test vector matches Node byte-for-byte
  const iosKey = 'KioqKioqKioqKioqKioqKioqKioqKioqKioqKioqKio';
  assert.equal(keyFingerprint(iosKey), '544E-62CE-E803-3709');
  assert.equal(deriveRoomAuthToken(iosKey), 'F7F7FBF71166693D5C4B9E1730CB1F9F');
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

  // Strict roomId and scheme validation blocks WS path traversal & javascript: URLs
  assert.throws(() => parsePairingUrl(`https://demo.trycloudflare.com/m/#room=../evil&key=${keyB64}`), /invalid room/i);
  assert.throws(() => parsePairingUrl(`javascript:alert(1)#room=${roomId}&key=${keyB64}`), /http or https/i);
});
