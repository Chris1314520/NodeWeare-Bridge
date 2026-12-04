/**
 * Strict protocol and trust-boundary validation.
 * Inherits NodeWeare's core invariant: bounded JSON envelopes (<= 64 KiB),
 * canonical UUIDv4 task IDs, and treating all remote payloads as untrusted data.
 */

export const MAX_ENVELOPE_BYTES = 65_536;
export const MAX_TEXT_LENGTH = 8_000;
export const MAX_TITLE_LENGTH = 200;
export const MAX_PEERS = 64;

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const VALID_ROLES = new Set(['agent', 'mobile', 'relay', 'host']);
const VALID_MSG_TYPES = new Set([
  'presence',
  'agent.catalog',
  'chat.turn.request',
  'chat.turn.delta',
  'chat.turn.done',
  'approval.request',
  'approval.decision',
  'task.submit',
  'task.update',
  'task.cancel',
  'away.mode',
  'sync.request',
  'sync.snapshot',
]);

export class ProtocolError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ProtocolError';
    this.status = status;
  }
}

export function assertUuidV4(value, field = 'taskId') {
  if (typeof value !== 'string' || !UUID_V4_RE.test(value)) {
    throw new ProtocolError(`${field} must be a canonical lowercase UUIDv4.`, 400);
  }
  return value;
}

export function assertBoundedString(value, field, maxLen = MAX_TEXT_LENGTH, allowEmpty = false) {
  if (typeof value !== 'string') {
    throw new ProtocolError(`${field} must be a string.`, 400);
  }
  const trimmed = value.trim();
  if (!allowEmpty && trimmed.length === 0) {
    throw new ProtocolError(`${field} cannot be empty.`, 400);
  }
  if (value.length > maxLen) {
    throw new ProtocolError(`${field} exceeds max length of ${maxLen} characters.`, 400);
  }
  return value;
}

export function validateWireEnvelope(raw) {
  const bytes = typeof raw === 'string' ? Buffer.byteLength(raw, 'utf8') : raw?.byteLength ?? 0;
  if (bytes === 0 || bytes > MAX_ENVELOPE_BYTES) {
    throw new ProtocolError(`Envelope size must be 1..${MAX_ENVELOPE_BYTES} bytes.`, 413);
  }
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(raw.toString('utf8'));
  } catch {
    throw new ProtocolError('Malformed JSON envelope.', 400);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new ProtocolError('Envelope must be a JSON object.', 400);
  }

  // Control frames (ping / auth / quota) vs encrypted room frames
  if (parsed.type === 'cipher') {
    if (parsed.v !== 1) throw new ProtocolError('Unsupported envelope version.', 400);
    assertBoundedString(parsed.roomId, 'roomId', 80);
    if (typeof parsed.auth !== 'string' || !/^[0-9A-F]{32}$/.test(parsed.auth)) {
      throw new ProtocolError('Missing or invalid room auth token.', 403);
    }
    assertBoundedString(parsed.msgId, 'msgId', 80);
    assertBoundedString(parsed.senderId, 'senderId', 80);
    if (!VALID_ROLES.has(parsed.senderRole)) {
      throw new ProtocolError('Invalid senderRole.', 400);
    }
    assertBoundedString(parsed.iv, 'iv', 40);
    assertBoundedString(parsed.ct, 'ct', MAX_ENVELOPE_BYTES);
    return parsed;
  }

  if (parsed.type === 'ping' || parsed.type === 'pong') {
    return parsed;
  }

  throw new ProtocolError(`Unsupported wire frame type: ${String(parsed.type)}`, 400);
}

export function validateDecryptedPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new ProtocolError('Decrypted payload must be an object.');
  }
  if (!VALID_MSG_TYPES.has(payload.kind)) {
    throw new ProtocolError(`Unsupported payload kind: ${String(payload.kind)}`);
  }
  return payload;
}
