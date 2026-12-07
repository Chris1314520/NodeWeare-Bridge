/**
 * Settings persistence: `settings.json` in the data dir, validated against the schema on every read and write.
 * Writes are atomic (temp file + rename) so a crash never leaves half a file behind.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { getDataDir } from '../config.mjs';
import { coerceSetting, defaultSettings, sanitizeSettings } from './schema.mjs';

export function getSettingsPath() {
  return join(getDataDir(), 'settings.json');
}

export class SettingsStore {
  /** @param {{ path?: string|null }} [opts] path null = memory only (tests) */
  constructor({ path = getSettingsPath() } = {}) {
    this.path = path;
    this.values = defaultSettings();
    if (path && existsSync(path)) {
      try {
        this.values = sanitizeSettings(JSON.parse(readFileSync(path, 'utf8')));
      } catch {
        // unreadable file: keep defaults, the next save rewrites it
      }
    }
  }

  all() {
    return { ...this.values };
  }

  get(key) {
    return this.values[key];
  }

  /**
   * Applies a partial update. All keys are validated first; one bad key rejects the whole patch.
   * @returns {{ settings: object, changed: string[] }}
   */
  patch(partial) {
    if (!partial || typeof partial !== 'object' || Array.isArray(partial)) throw new Error('Settings patch must be an object.');
    const next = { ...this.values };
    const changed = [];
    for (const [key, value] of Object.entries(partial)) {
      const r = coerceSetting(key, value);
      if (!r.ok) throw new Error(r.error);
      if (next[key] !== r.value) {
        next[key] = r.value;
        changed.push(key);
      }
    }
    if (changed.length) {
      this.values = next;
      this._save();
    }
    return { settings: this.all(), changed };
  }

  /** Restores defaults for one group (`diff`), a list of keys, or everything when nothing is given. */
  reset(scope = null) {
    const defaults = defaultSettings();
    const keys = Object.keys(defaults).filter((k) => !scope || (Array.isArray(scope) ? scope.includes(k) : k.startsWith(`${scope}.`)));
    const changed = keys.filter((k) => this.values[k] !== defaults[k]);
    for (const k of keys) this.values[k] = defaults[k];
    if (changed.length) this._save();
    return { settings: this.all(), changed };
  }

  _save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.values, null, 2), { mode: 0o600 });
    renameSync(tmp, this.path);
  }
}
