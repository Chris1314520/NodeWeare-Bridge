/**
 * NodeWeare E2EE envelope (v1), byte-compatible with src/crypto.mjs on the host:
 * AES-256-GCM, 12-byte IV, 16-byte tag appended, AAD = "nw:v1:{room}:{sender}:{role}:{msgId}",
 * room admission token = HMAC-SHA256(key, "nw:room-auth:v1")[0..16] as uppercase hex.
 *
 * Pure-JS (@noble) instead of WebCrypto, so it works in plain-http LAN pages, the App runtime
 * and WeChat mini-programs — none of which reliably expose crypto.subtle.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { fromBase64Url, toBase64Url, toHex, utf8Decode, utf8Encode } from './bytes.js';
import { randomBytes, uuidv4 } from './random.js';

/** Payload kinds the relay should forward live but never keep in its replay buffer. */
const EPHEMERAL = { 'chat.turn.delta': 1, presence: 1, 'sync.request': 1 };
/** Payload kinds that make a host act; they carry an authenticated send time. */
const ACTIONS = { 'chat.turn.request': 1, 'task.submit': 1 };

function rawKey(keyB64) {
  const key = fromBase64Url(keyB64);
  if (key.length !== 32) throw new Error('E2EE key must be 32 bytes');
  return key;
}

export function roomAuthToken(keyB64) {
  return toHex(hmac(sha256, rawKey(keyB64), utf8Encode('nw:room-auth:v1')).subarray(0, 16)).toUpperCase();
}

export function keyFingerprint(keyB64) {
  const hex = toHex(sha256(rawKey(keyB64)).subarray(0, 8)).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

function aad(roomId, senderId, senderRole, msgId) {
  return utf8Encode(`nw:v1:${roomId}:${senderId}:${senderRole}:${msgId}`);
}

/** Session-scoped crypto: derives key material once instead of per message. */
export function createCipher({ roomId, keyB64 }) {
  const key = rawKey(keyB64);
  const auth = roomAuthToken(keyB64);

  return {
    encrypt({ senderId, senderRole, payload }) {
      const body = ACTIONS[payload.kind] && !payload.sentAt ? { ...payload, sentAt: Date.now() } : payload;
      const msgId = uuidv4();
      const iv = randomBytes(12);
      const ct = gcm(key, iv, aad(roomId, senderId, senderRole, msgId)).encrypt(utf8Encode(JSON.stringify(body)));
      const envelope = {
        v: 1,
        type: 'cipher',
        roomId,
        auth,
        msgId,
        senderId,
        senderRole,
        ts: Date.now(),
        iv: toBase64Url(iv),
        ct: toBase64Url(ct),
      };
      if (EPHEMERAL[payload.kind]) envelope.eph = 1;
      return envelope;
    },

    decrypt(envelope) {
      if (!envelope || envelope.v !== 1 || envelope.type !== 'cipher' || envelope.roomId !== roomId) {
        throw new Error('Unsupported envelope');
      }
      const iv = fromBase64Url(envelope.iv);
      if (iv.length !== 12) throw new Error('Bad IV');
      const plain = gcm(key, iv, aad(envelope.roomId, envelope.senderId, envelope.senderRole, envelope.msgId)).decrypt(
        fromBase64Url(envelope.ct),
      );
      return JSON.parse(utf8Decode(plain));
    },
  };
}
