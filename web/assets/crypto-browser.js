/**
 * Browser WebCrypto AES-256-GCM engine matching src/crypto.mjs byte-for-byte.
 * Zero external dependencies — works natively in modern iOS Safari, Android Chrome, and Desktop browsers.
 */
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function isSecureCryptoAvailable() {
  return Boolean(globalThis.crypto && globalThis.crypto.subtle);
}

export function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Invalid base64url key or payload.');
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export async function keyFingerprint(keyB64) {
  const raw = fromBase64Url(keyB64);
  if (raw.byteLength !== 32) throw new Error('E2EE key must be 32 bytes.');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  const hex = Array.from(hash.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export async function deriveRoomAuthToken(keyB64) {
  const raw = fromBase64Url(keyB64);
  if (raw.byteLength !== 32) throw new Error('E2EE key must be 32 bytes.');
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, encoder.encode('nw:room-auth:v1')));
  return Array.from(sig.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

async function importAesKey(keyB64) {
  const raw = fromBase64Url(keyB64);
  if (raw.byteLength !== 32) throw new Error('E2EE key must be 32 bytes.');
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptEnvelope({ roomId, senderId, senderRole, payload, keyB64, msgId }) {
  const aesKey = await importAesKey(keyB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ts = Date.now();
  const id = msgId || crypto.randomUUID();
  const aad = encoder.encode(`nw:v1:${roomId}:${senderId}:${senderRole}:${id}`);
  const plaintext = encoder.encode(JSON.stringify(payload));
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    aesKey,
    plaintext,
  );
  return {
    v: 1,
    type: 'cipher',
    roomId,
    auth: await deriveRoomAuthToken(keyB64),
    msgId: id,
    senderId,
    senderRole,
    ts,
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(ctBuf)),
  };
}

export async function decryptEnvelope(envelope, keyB64) {
  if (!envelope || envelope.v !== 1 || envelope.type !== 'cipher') {
    throw new Error('Unsupported envelope format.');
  }
  const aesKey = await importAesKey(keyB64);
  const iv = fromBase64Url(envelope.iv);
  const ct = fromBase64Url(envelope.ct);
  const aad = encoder.encode(
    `nw:v1:${envelope.roomId}:${envelope.senderId}:${envelope.senderRole}:${envelope.msgId}`,
  );
  const ptBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    aesKey,
    ct,
  );
  return JSON.parse(decoder.decode(ptBuf));
}

export function parsePairingInput(inputStr) {
  const trimmed = String(inputStr || '').trim();
  if (!trimmed) throw new Error('Empty pairing input.');
  const url = new URL(trimmed);
  const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  const params = new URLSearchParams(hash);
  const roomId = params.get('room');
  const keyB64 = params.get('key');
  const explicitRelay = params.get('relay');
  if (!roomId || !keyB64) throw new Error('Pairing URL missing room or key fragment.');

  const wsProto = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const relayWsUrl = explicitRelay || `${wsProto}//${url.host}`;
  return { roomId, keyB64, relayWsUrl };
}
