/**
 * HTTP primitives for the loopback Admin API: JSON I/O, typed errors, and the request guard
 * that keeps random web pages (CSRF) and DNS-rebinding attackers away from local agents.
 */
import { MAX_ENVELOPE_BYTES } from '../protocol.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

/** @param {number} [limit] bytes; only file uploads raise it above the envelope size */
export async function readJson(req, limit = MAX_ENVELOPE_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new HttpError(413, 'Request body too large.');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw new HttpError(400, 'Malformed JSON body.');
  }
}

function isLoopbackHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1';
}

/**
 * The admin port binds to 127.0.0.1, but a browser on this PC is still a confused deputy:
 *  - DNS rebinding: evil.com resolves to 127.0.0.1 -> Host header is "evil.com:8780"  => rejected
 *  - CSRF: cross-site <form>/no-cors POSTs cannot send `Content-Type: application/json`
 *    or custom headers without a CORS preflight we never answer                         => rejected
 * Without this, any web page could read the pairing key or make local agents run commands.
 */
export function guardAdminRequest(req) {
  const hostHeader = String(req.headers.host || '');
  const hostname = hostHeader.startsWith('[') ? hostHeader.slice(0, hostHeader.indexOf(']') + 1) : hostHeader.split(':')[0];
  if (!isLoopbackHostname(hostname)) {
    throw new HttpError(403, 'Admin API only answers loopback Host headers.');
  }

  const origin = req.headers.origin;
  if (origin) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(origin).origin === new URL(`http://${hostHeader}`).origin;
    } catch {
      // Invalid origins are rejected below.
    }
    if (!sameOrigin) throw new HttpError(403, 'Cross-origin admin requests are not allowed.');
  }
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') throw new HttpError(403, 'Cross-origin admin requests are not allowed.');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const contentType = String(req.headers['content-type'] || '');
    if (contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new HttpError(415, 'Admin API requires JSON requests.');
    }
  }
}
