import { ICONS } from './icons.js';
import { toBase64Url, utf8Encode } from './bytes.js';

const cache = new Map();

/** Memoised `data:image/svg+xml;base64,...` for a Lucide icon in a given colour. */
export function iconUri(name, color = '#1C1B18', stroke = 1.75) {
  const key = `${name}|${color}|${stroke}`;
  let uri = cache.get(key);
  if (uri) return uri;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  const b64 = toBase64Url(utf8Encode(svg)).replace(/-/g, '+').replace(/_/g, '/');
  uri = `data:image/svg+xml;base64,${b64}${'='.repeat((4 - (b64.length % 4)) % 4)}`;
  cache.set(key, uri);
  return uri;
}
