/**
 * Agent profiles ("roles"): named contacts built on top of an installed engine (Claude Code, Codex, Ollama…).
 *
 * The same engine can back many roles — "Reviewer", "Writer", "Ops" — each with its own avatar, standing
 * instructions, model, reasoning effort, working folder, permission mode and concurrency cap.
 * Roles live in `personas.json` in the data dir and never leave this computer (they are not shared remotely).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { getDataDir } from '../config.mjs';

export const PERSONA_COLORS = ['blue', 'indigo', 'purple', 'pink', 'red', 'orange', 'green', 'teal', 'gray'];
export const PERSONA_LIMITS = { name: 40, handle: 24, instructions: 4000, folder: 400, maxConcurrent: 8, maxPersonas: 50 };
const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'];
const PERMISSIONS = ['supervised', 'edits', 'full'];
const MODEL_ID = /^(?!-)[A-Za-z0-9._:\-[\]/]*$/;
const FALLBACK_IDS = /^(?!-)[A-Za-z0-9._:\-[\]/,]*$/;
const REF_PREFIX = 'local:persona:';

export const personaRef = (id) => `${REF_PREFIX}${id}`;
export const isPersonaRef = (ref) => String(ref || '').startsWith(REF_PREFIX);
export const personaIdOf = (ref) => (isPersonaRef(ref) ? String(ref).slice(REF_PREFIX.length) : null);

export function getPersonasPath() {
  return join(getDataDir(), 'personas.json');
}

const strip = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);

/** First grapheme only (an emoji with modifiers counts as one). */
function cleanEmoji(value) {
  const text = strip(value, 32).replace(/[<>]/g, '');
  if (!text) return '';
  const first = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)][0]?.segment || '';
  return first.slice(0, 16);
}

/** @handle used in group chats: lowercase letters, digits, CJK, '-' and '_'. */
export function cleanHandle(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9一-龥_-]/g, '')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, PERSONA_LIMITS.handle);
}

function uniqueHandle(base, taken) {
  const root = base || 'role';
  if (!taken.has(root)) return root;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${root.slice(0, PERSONA_LIMITS.handle - String(n).length - 1)}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error('Could not find a free @handle.');
}

/**
 * Validates one role. Throws an Error with a user-facing reason.
 * @param {object} input raw request body
 * @param {{ existing?: object|null, baseRefs: string[], takenHandles: Set<string> }} ctx
 */
export function normalizePersona(input, { existing = null, baseRefs, takenHandles }) {
  const src = input && typeof input === 'object' ? input : {};
  const name = strip(src.name ?? existing?.name, PERSONA_LIMITS.name);
  if (!name) throw new Error('Give the role a name.');

  const baseRef = String(src.baseRef ?? existing?.baseRef ?? '');
  if (!baseRefs.includes(baseRef) || isPersonaRef(baseRef)) throw new Error('Pick which installed agent this role runs on.');

  const wanted = cleanHandle(src.handle ?? existing?.handle) || cleanHandle(name);
  const handle = uniqueHandle(wanted, takenHandles);

  const model = strip(src.model ?? existing?.model, 80);
  if (!MODEL_ID.test(model)) throw new Error('The model id contains characters that are not allowed.');
  const fallbackModel = strip(src.fallbackModel ?? existing?.fallbackModel, 80);
  if (!FALLBACK_IDS.test(fallbackModel)) throw new Error('The backup model contains characters that are not allowed.');

  const effort = String(src.effort ?? existing?.effort ?? '');
  if (!EFFORTS.includes(effort)) throw new Error('Unknown reasoning effort.');
  const permissionMode = String(src.permissionMode ?? existing?.permissionMode ?? 'edits');
  if (!PERMISSIONS.includes(permissionMode)) throw new Error('Unknown permission mode.');

  const maxConcurrent = Number(src.maxConcurrent ?? existing?.maxConcurrent ?? 0);
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 0 || maxConcurrent > PERSONA_LIMITS.maxConcurrent) {
    throw new Error(`"At most N at once" must be 0 to ${PERSONA_LIMITS.maxConcurrent}.`);
  }

  const avatarIn = src.avatar && typeof src.avatar === 'object' ? src.avatar : existing?.avatar || {};
  const color = PERSONA_COLORS.includes(avatarIn.color) ? avatarIn.color : 'blue';

  return {
    id: existing?.id || crypto.randomUUID().slice(0, 12),
    name,
    handle,
    avatar: { emoji: cleanEmoji(avatarIn.emoji), color },
    instructions: strip(src.instructions ?? existing?.instructions, PERSONA_LIMITS.instructions),
    baseRef,
    model,
    effort,
    fallbackModel,
    // Already resolved to an absolute existing path by the host ('' = chat only, no folder).
    folder: strip(src.folder ?? existing?.folder, PERSONA_LIMITS.folder),
    permissionMode,
    maxConcurrent,
    createdAt: existing?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
}

/**
 * The contact a role shows up as: the engine's status and capabilities, the role's identity.
 * Remote sharing is always off — a role's instructions and folder stay on this computer.
 */
export function personaAgent(persona, base) {
  return {
    ...(base || { provider: 'unknown', installed: false, authStatus: 'not_installed', capabilities: [] }),
    id: `persona-${persona.id}`,
    ref: personaRef(persona.id),
    handle: persona.handle,
    name: persona.name,
    shortName: persona.name,
    origin: 'local',
    hostName: base?.hostName || 'Local',
    // A role is always listed (so it can be edited or deleted); authStatus says whether it can run.
    installed: true,
    sharedToRemote: false,
    remoteShareAllowed: false,
    remoteAccess: null,
    sharedFolder: null,
    persona: { ...persona, baseName: base?.name || persona.baseRef },
  };
}

export class PersonaStore {
  /** @param {{ path?: string|null }} [opts] path null = memory only (tests) */
  constructor({ path = getPersonasPath() } = {}) {
    this.path = path;
    this.items = [];
    if (path && existsSync(path)) {
      try {
        const raw = JSON.parse(readFileSync(path, 'utf8'));
        if (Array.isArray(raw)) this.items = raw.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.baseRef === 'string');
      } catch {
        // unreadable file: start empty, the next save rewrites it
      }
    }
  }

  list() {
    return this.items.map((p) => ({ ...p, avatar: { ...p.avatar } }));
  }

  get(id) {
    const hit = this.items.find((p) => p.id === id);
    return hit ? { ...hit, avatar: { ...hit.avatar } } : null;
  }

  /**
   * Creates (no id) or updates (known id) a role.
   * @param {object} input
   * @param {{ baseRefs: string[], reservedHandles?: string[] }} ctx handles of built-in agents are reserved
   */
  save(input, { baseRefs, reservedHandles = [] }) {
    const existing = input?.id ? this.items.find((p) => p.id === input.id) || null : null;
    if (input?.id && !existing) throw new Error('That role no longer exists.');
    if (!existing && this.items.length >= PERSONA_LIMITS.maxPersonas) throw new Error(`At most ${PERSONA_LIMITS.maxPersonas} roles.`);
    const takenHandles = new Set([...reservedHandles.map((h) => String(h).toLowerCase()), ...this.items.filter((p) => p !== existing).map((p) => p.handle)]);
    const next = normalizePersona(input, { existing, baseRefs, takenHandles });
    this.items = existing ? this.items.map((p) => (p === existing ? next : p)) : [...this.items, next];
    this._save();
    return { ...next, avatar: { ...next.avatar } };
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter((p) => p.id !== id);
    if (this.items.length === before) return false;
    this._save();
    return true;
  }

  _save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.items, null, 2), { mode: 0o600 });
    renameSync(tmp, this.path);
  }
}
