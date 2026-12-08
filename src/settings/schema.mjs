/**
 * Settings schema: every user-facing preference, flat `group.key` names, with type, default and bounds.
 *
 * One source of truth for the host (validation, defaults) and the UI (it renders from the same keys).
 * Groups mirror the settings page: appearance, chat, agents, threads, workspace, diff, notifications.
 */

const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'];
const MODEL_ID = /^(?!-)[A-Za-z0-9._:\-[\]/]*$/;

/** @typedef {{ type: 'bool' } | { type: 'enum', values: string[] } | { type: 'int', min: number, max: number } | { type: 'string', max: number, pattern?: RegExp }} Rule */

/** @type {Record<string, Rule & { default: any }>} */
export const SETTINGS_SCHEMA = {
  // ---------- Appearance ----------
  'appearance.theme': { type: 'enum', values: ['system', 'light', 'dark'], default: 'system' },
  'appearance.language': { type: 'enum', values: ['auto', 'zh', 'en', 'ja'], default: 'auto' },
  'appearance.textSize': { type: 'enum', values: ['small', 'medium', 'large'], default: 'medium' },
  'appearance.contrast': { type: 'enum', values: ['standard', 'high'], default: 'standard' },
  'appearance.showAgentIcons': { type: 'bool', default: true },
  'appearance.splash': { type: 'bool', default: true },
  'appearance.reduceMotion': { type: 'bool', default: false },

  // ---------- Chat ----------
  'chat.sendShortcut': { type: 'enum', values: ['enter', 'mod-enter'], default: 'enter' },
  'chat.followUp': { type: 'enum', values: ['queue', 'steer'], default: 'queue' },
  'chat.toolDisplay': { type: 'enum', values: ['collapsed', 'expanded'], default: 'collapsed' },
  'chat.streaming': { type: 'bool', default: true },
  'chat.timeFormat': { type: 'enum', values: ['system', '12h', '24h'], default: 'system' },
  'chat.width': { type: 'enum', values: ['standard', 'wide'], default: 'standard' },

  // ---------- Agent defaults ----------
  'agents.defaultAgent': { type: 'string', max: 160, default: '' },
  // Model ids differ per engine, so each coding agent keeps its own default ('' = the CLI's own default).
  'agents.claudeModel': { type: 'string', max: 80, pattern: MODEL_ID, default: '' },
  'agents.codexModel': { type: 'string', max: 80, pattern: MODEL_ID, default: '' },
  'agents.defaultEffort': { type: 'enum', values: EFFORTS, default: '' },
  'agents.defaultPermission': { type: 'enum', values: ['supervised', 'edits', 'full'], default: 'edits' },
  'agents.fallbackModel': { type: 'string', max: 80, pattern: /^(?!-)[A-Za-z0-9._:\-[\]/,]*$/, default: '' },
  'agents.autoTitle': { type: 'bool', default: true },

  // ---------- Threads ----------
  'threads.maxConcurrent': { type: 'int', min: 1, max: 8, default: 3 },
  'threads.keepAwake': { type: 'bool', default: true },
  'threads.resumeAfterLimit': { type: 'bool', default: true },

  // ---------- Workspace ----------
  'workspace.worktreeDir': { type: 'string', max: 400, default: '' },
  'workspace.branchPrefix': { type: 'string', max: 40, pattern: /^[A-Za-z0-9._\-/]*$/, default: 'nodeweare/' },
  'workspace.isolateByDefault': { type: 'bool', default: true },
  'workspace.cleanupOnDelete': { type: 'bool', default: true },

  // ---------- Diff ----------
  'diff.layout': { type: 'enum', values: ['stacked', 'split'], default: 'stacked' },
  'diff.ignoreWhitespace': { type: 'bool', default: false },
  'diff.collapseFiles': { type: 'bool', default: false },
  'diff.colors': { type: 'enum', values: ['red-green', 'blue-orange'], default: 'red-green' },
  'diff.openOnFinish': { type: 'bool', default: false },

  // ---------- Devices ----------
  // The paired phone may watch agent work live (and stop it); it never sends work or approves.
  'devices.phoneLiveView': { type: 'bool', default: true },

  // ---------- Notifications ----------
  'notifications.onDone': { type: 'bool', default: true },
  'notifications.onApproval': { type: 'bool', default: true },
  'notifications.sound': { type: 'bool', default: false },
  'notifications.toasts': { type: 'bool', default: true },
};

export const EFFORT_LEVELS = EFFORTS.filter(Boolean);

export function defaultSettings() {
  return Object.fromEntries(Object.entries(SETTINGS_SCHEMA).map(([key, rule]) => [key, rule.default]));
}

/**
 * Validates one value against its rule.
 * @returns {{ ok: true, value: any } | { ok: false, error: string }}
 */
export function coerceSetting(key, value) {
  const rule = SETTINGS_SCHEMA[key];
  if (!rule) return { ok: false, error: `Unknown setting "${key}".` };
  switch (rule.type) {
    case 'bool':
      if (typeof value !== 'boolean') return { ok: false, error: `${key} must be true or false.` };
      return { ok: true, value };
    case 'enum':
      if (!rule.values.includes(value)) return { ok: false, error: `${key} must be one of: ${rule.values.filter(Boolean).join(', ')}.` };
      return { ok: true, value };
    case 'int': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < rule.min || n > rule.max) return { ok: false, error: `${key} must be a whole number from ${rule.min} to ${rule.max}.` };
      return { ok: true, value: n };
    }
    case 'string': {
      if (typeof value !== 'string') return { ok: false, error: `${key} must be text.` };
      const text = value.trim();
      if (text.length > rule.max) return { ok: false, error: `${key} is too long (max ${rule.max}).` };
      if (rule.pattern && !rule.pattern.test(text)) return { ok: false, error: `${key} contains characters that are not allowed.` };
      return { ok: true, value: text };
    }
    default:
      return { ok: false, error: `${key} has no rule.` };
  }
}

/** Keeps only valid known keys from a stored object; anything else falls back to the default. */
export function sanitizeSettings(raw) {
  const out = defaultSettings();
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(SETTINGS_SCHEMA)) {
    if (!(key in raw)) continue;
    const r = coerceSetting(key, raw[key]);
    if (r.ok) out[key] = r.value;
  }
  return out;
}
