/**
 * Pairing links look like  https://host[:port]/m/#room=nw_xxx&key=yyy[&relay=wss://...]
 * (or the legacy /app.html#...). Parsed by hand: the URL class is missing on mini-programs.
 */
import { keyFingerprint } from './crypto.js';

const STORAGE_KEY = 'nw_pair_v2';

function decode(v) {
  try {
    return decodeURIComponent(v.replace(/\+/g, ' '));
  } catch {
    return v;
  }
}

export function parsePairingLink(input) {
  const text = String(input || '').trim();
  const m = text.match(/^(https?):\/\/([^/?#]+)[^#]*#(.+)$/i);
  if (!m) throw new Error('not-a-link');
  const params = {};
  for (const part of m[3].split('&')) {
    const i = part.indexOf('=');
    if (i > 0) params[part.slice(0, i)] = decode(part.slice(i + 1));
  }
  if (!/^nw_[A-Za-z0-9_-]{8,64}$/.test(params.room || '') || !params.key) throw new Error('missing-key');
  const fingerprint = keyFingerprint(params.key); // also validates the 32-byte key
  const relayWsUrl = params.relay || `${m[1].toLowerCase() === 'https' ? 'wss' : 'ws'}://${m[2]}`;
  return { roomId: params.room, keyB64: params.key, relayWsUrl, origin: `${m[1]}://${m[2]}`, fingerprint };
}

export function loadPairing() {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY);
    return raw && raw.roomId && raw.keyB64 ? raw : null;
  } catch {
    return null;
  }
}

export function savePairing(pair) {
  uni.setStorageSync(STORAGE_KEY, pair);
}

export function clearPairing() {
  uni.removeStorageSync(STORAGE_KEY);
}
