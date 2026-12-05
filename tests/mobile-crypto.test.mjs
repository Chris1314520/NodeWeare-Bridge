/**
 * The uni-app client re-implements the E2EE envelope in pure JS (no WebCrypto on
 * mini-programs / App runtime). It must interoperate byte-for-byte with the host.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { encryptEnvelope, decryptEnvelope, deriveRoomAuthToken, keyFingerprint, generateSecretKey, generateRoomId, buildPairingUrl } from '../src/crypto.mjs';

const mobileReady = existsSync(new URL('../mobile/node_modules/@noble/ciphers/package.json', import.meta.url));

test('Mobile pure-JS E2EE interoperates with host WebCrypto both ways', { skip: !mobileReady && 'run npm --prefix mobile install' }, async () => {
  const { createCipher, roomAuthToken, keyFingerprint: mobileFp } = await import('../mobile/src/core/crypto.js');
  const { parsePairingLink } = await import('../mobile/src/core/pairing.js');
  const roomId = generateRoomId();
  const keyB64 = generateSecretKey();

  assert.equal(roomAuthToken(keyB64), deriveRoomAuthToken(keyB64));
  assert.equal(mobileFp(keyB64), keyFingerprint(keyB64));

  const phone = createCipher({ roomId, keyB64 });
  const payload = { kind: 'chat.turn.request', turnId: 't1', agentId: 'claude', messages: [{ role: 'user', content: '你好 👋 ship it' }] };
  const fromPhone = phone.encrypt({ senderId: 'mobile-1', senderRole: 'mobile', payload });
  const opened = await decryptEnvelope(fromPhone, keyB64);
  assert.equal(opened.messages[0].content, '你好 👋 ship it');
  assert.ok(opened.sentAt > 0, 'action payloads carry authenticated sentAt');

  const fromHost = await encryptEnvelope({ roomId, senderId: 'host-1', senderRole: 'host', payload: { kind: 'agent.catalog', agents: [{ name: '中文 Agent' }] }, keyB64 });
  assert.equal(phone.decrypt(fromHost).agents[0].name, '中文 Agent');

  const tampered = { ...fromHost, senderRole: 'mobile' };
  assert.throws(() => phone.decrypt(tampered), 'AAD binds sender role');

  const link = buildPairingUrl({ webOrigin: 'http://192.168.1.8:8781', relayWsUrl: null, roomId, keyB64 });
  const parsed = parsePairingLink(link);
  assert.equal(parsed.roomId, roomId);
  assert.equal(parsed.keyB64, keyB64);
  assert.equal(parsed.relayWsUrl, 'ws://192.168.1.8:8781');
  assert.equal(parsePairingLink(`https://x.trycloudflare.com/app.html#room=${roomId}&key=${keyB64}`).relayWsUrl, 'wss://x.trycloudflare.com');
  assert.throws(() => parsePairingLink('hello'));
});
