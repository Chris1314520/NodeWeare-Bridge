/**
 * End-to-End Encryption (AES-256-GCM) shared wire format.
 * Uses WebCrypto (globalThis.crypto.subtle) so Node 22+ and mobile browsers
 * produce byte-for-byte identical ciphertext + 16-byte auth tag envelopes.
 */
import { randomBytes, createHash, createHmac } from 'node:crypto';

const subtle = globalThis.crypto.subtle;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

export function fromBase64Url(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Invalid base64url token.');
  }
  return new Uint8Array(Buffer.from(str, 'base64url'));
}

export function generateRoomId() {
  return `nw_${toBase64Url(randomBytes(12))}`;
}

export function generateSecretKey() {
  return toBase64Url(randomBytes(32));
}

/**
 * Generates a ToDesk-style 9-digit formatted Device ID (e.g., "482-910-374")
 * deterministically from a random seed or newly minted entropy.
 */
export function generateDeviceId(seed = null) {
  const bytes = seed ? createHash('sha256').update(seed).digest() : randomBytes(8);
  const num = Number(bytes.readBigUInt64BE(0) % 900_000_000n) + 100_000_000;
  const s = String(num);
  return `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6, 9)}`;
}

/**
 * Generates a 6-digit human-typable pairing PIN (e.g., "839204") for remote PC admission.
 */
export function generatePairingPin() {
  const bytes = randomBytes(4);
  const num = bytes.readUInt32BE(0) % 1_000_000;
  return String(num).padStart(6, '0');
}

export function keyFingerprint(keyB64) {
  const raw = fromBase64Url(keyB64);
  if (raw.byteLength !== 32) {
    throw new Error('E2EE key must be 32 bytes (256 bits).');
  }
  const hex = createHash('sha256').update(raw).digest('hex').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

/**
 * Derives a one-way 128-bit room admission token (32 uppercase hex chars) from keyB64.
 * Proves room membership to the relay to prevent quota drain & history poisoning,
 * without ever revealing the AES-256-GCM encryption key.
 */
export function deriveRoomAuthToken(keyB64) {
  const raw = fromBase64Url(keyB64);
  if (raw.byteLength !== 32) {
    throw new Error('E2EE key must be 32 bytes (256 bits).');
  }
  return createHmac('sha256', raw).update('nw:room-auth:v1').digest('hex').slice(0, 32).toUpperCase();
}

async function importAesKey(keyB64) {
  const raw = fromBase64Url(keyB64);
  if (raw.byteLength !== 32) {
    throw new Error('E2EE key must be 32 bytes (256 bits).');
  }
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/**
 * Encrypts a JSON-serializable payload with AES-256-GCM and binds roomId + senderId as AAD
 * so an attacker/relay cannot splice ciphertext across rooms or forge sender metadata.
 */
export async function encryptEnvelope({ roomId, senderId, senderRole, payload, keyB64, msgId }) {
  const aesKey = await importAesKey(keyB64);
  const iv = randomBytes(12);
  const ts = Date.now();
  const id = msgId || globalThis.crypto.randomUUID();
  const aad = encoder.encode(`nw:v1:${roomId}:${senderId}:${senderRole}:${id}`);
  const plaintext = encoder.encode(JSON.stringify(payload));
  const ctBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    aesKey,
    plaintext,
  );
  return {
    v: 1,
    type: 'cipher',
    roomId,
    auth: deriveRoomAuthToken(keyB64),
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
  if (iv.byteLength !== 12) {
    throw new Error('Invalid AES-GCM IV length.');
  }
  const ct = fromBase64Url(envelope.ct);
  const aad = encoder.encode(
    `nw:v1:${envelope.roomId}:${envelope.senderId}:${envelope.senderRole}:${envelope.msgId}`,
  );
  const ptBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    aesKey,
    ct,
  );
  return JSON.parse(decoder.decode(ptBuf));
}

/**
 * Builds a pairing URL keeping the E2EE key strictly inside the URL hash fragment (#...),
 * which browsers never transmit in HTTP requests or server access logs.
 */
export function buildPairingUrl({ webOrigin, relayWsUrl, roomId, keyB64 }) {
  const cleanOrigin = webOrigin.replace(/\/+$/, '');
  const hashParams = new URLSearchParams({
    room: roomId,
    key: keyB64,
  });
  if (relayWsUrl) {
    hashParams.set('relay', relayWsUrl);
  }
  // Keep the existing pairing URL format for the native client and legacy builds.
  return `${cleanOrigin}/m/#${hashParams.toString()}`;
}

const ROOM_ID_RE = /^nw_[A-Za-z0-9_-]{8,64}$/;

export function parsePairingUrl(urlStr) {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Pairing URL must use http or https.');
  }
  const hash = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
  const params = new URLSearchParams(hash);
  const roomId = params.get('room');
  const keyB64 = params.get('key');
  const relayWsUrl = params.get('relay') || null;
  if (!roomId || !keyB64) {
    throw new Error('Pairing URL missing room or key in fragment.');
  }
  if (!ROOM_ID_RE.test(roomId)) {
    throw new Error('Pairing URL contains an invalid room ID.');
  }
  if (relayWsUrl) {
    const relayParsed = new URL(relayWsUrl);
    if (relayParsed.protocol !== 'ws:' && relayParsed.protocol !== 'wss:') {
      throw new Error('Relay URL must use ws or wss.');
    }
  }
  keyFingerprint(keyB64); // validates 32-byte key
  return { roomId, keyB64, relayWsUrl };
}
