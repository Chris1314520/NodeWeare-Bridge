/**
 * Random bytes for AES-GCM nonces and message ids.
 *
 * Uses crypto.getRandomValues wherever the runtime has it (H5, modern App webviews).
 * Runtimes without it (some App JSCore / mini-program builds) fall back to a SHA-256 stream
 * keyed by a per-session seed plus a monotonic counter. GCM only requires nonces to be
 * *unique* under a key — the counter guarantees that; the phone never generates keys.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8Encode, toHex } from './bytes.js';

const native = typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function'
  ? (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))
  : null;

let counter = 0;
const seed = utf8Encode(`${Date.now()}:${Math.random()}:${Math.random()}:${typeof performance !== 'undefined' ? performance.now() : 0}`);

function fallback(n) {
  const out = new Uint8Array(n);
  let filled = 0;
  while (filled < n) {
    counter += 1;
    const block = sha256(new Uint8Array([...seed, ...utf8Encode(`:${counter}:${Date.now()}:${Math.random()}`)]));
    const take = Math.min(block.length, n - filled);
    out.set(block.subarray(0, take), filled);
    filled += take;
  }
  return out;
}

export function randomBytes(n) {
  return native ? native(n) : fallback(n);
}

/** RFC 4122 v4 UUID (lowercase), matching the host's validator. */
export function uuidv4() {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = toHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
