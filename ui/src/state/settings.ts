/**
 * Client side of Settings: defaults (mirroring src/settings/schema.mjs), a local cache so the first
 * paint already has the right theme / language / text size, and the document-level effects.
 */
import type { Lang } from '../lib/i18n';
import type { Settings } from '../types';

export const DEFAULT_SETTINGS: Settings = {
  'appearance.theme': 'system',
  'appearance.language': 'auto',
  'appearance.textSize': 'medium',
  'appearance.contrast': 'standard',
  'appearance.showAgentIcons': true,
  'appearance.splash': true,
  'appearance.reduceMotion': false,
  'chat.sendShortcut': 'enter',
  'chat.followUp': 'queue',
  'chat.toolDisplay': 'collapsed',
  'chat.streaming': true,
  'chat.timeFormat': 'system',
  'chat.width': 'standard',
  'agents.defaultAgent': '',
  'agents.claudeModel': '',
  'agents.codexModel': '',
  'agents.defaultEffort': '',
  'agents.defaultPermission': 'edits',
  'agents.fallbackModel': '',
  'agents.autoTitle': true,
  'threads.maxConcurrent': 3,
  'threads.keepAwake': true,
  'threads.resumeAfterLimit': true,
  'devices.phoneLiveView': true,
  'workspace.worktreeDir': '',
  'workspace.branchPrefix': 'nodeweare/',
  'workspace.isolateByDefault': true,
  'workspace.cleanupOnDelete': true,
  'diff.layout': 'stacked',
  'diff.ignoreWhitespace': false,
  'diff.collapseFiles': false,
  'diff.colors': 'red-green',
  'diff.openOnFinish': false,
  'notifications.onDone': true,
  'notifications.onApproval': true,
  'notifications.sound': false,
  'notifications.toasts': true,
};

const CACHE_KEY = 'nwb_settings';

/** Last settings this window saw; also migrates the v2 theme / language keys. */
export function cachedSettings(): Settings {
  const out = { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      for (const key of Object.keys(out) as Array<keyof Settings>) {
        if (key in raw && typeof raw[key] === typeof out[key]) (out as any)[key] = raw[key];
      }
      return out;
    }
  } catch {
    // fall through to the v2 keys
  }
  const theme = localStorage.getItem('nwb_theme');
  if (theme === 'light' || theme === 'dark') out['appearance.theme'] = theme;
  const lang = localStorage.getItem('nwb_lang');
  if (lang === 'zh' || lang === 'en' || lang === 'ja') out['appearance.language'] = lang;
  return out;
}

export function cacheSettings(settings: Settings) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
  } catch {
    // storage full / disabled: the host still has them
  }
}

export function resolveLang(setting: Settings['appearance.language']): Lang {
  if (setting !== 'auto') return setting;
  const nav = (navigator.language || '').toLowerCase();
  return nav.startsWith('ja') ? 'ja' : nav.startsWith('zh') ? 'zh' : nav.startsWith('en') ? 'en' : 'zh';
}

const ZOOM = { small: 0.92, medium: 1, large: 1.1 } as const;

/** Applies the settings that live on <html>: theme, contrast, text size, motion, agent icons, diff colours. */
export function applyDocumentSettings(s: Settings, systemDark: boolean) {
  const root = document.documentElement;
  const dark = s['appearance.theme'] === 'dark' || (s['appearance.theme'] === 'system' && systemDark);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.contrast = s['appearance.contrast'];
  root.dataset.motion = s['appearance.reduceMotion'] ? 'reduce' : 'full';
  root.dataset.agentIcons = s['appearance.showAgentIcons'] ? 'on' : 'off';
  root.dataset.diffColors = s['diff.colors'];
  root.dataset.chatWidth = s['chat.width'];
  root.style.setProperty('zoom', String(ZOOM[s['appearance.textSize']] ?? 1));
}

/** Clock time for messages and lists, honouring Settings → Chat → time format. */
export function formatTime(ts: number, format: Settings['chat.timeFormat'], lang: Lang) {
  const locale = lang === 'zh' ? 'zh-CN' : lang === 'ja' ? 'ja-JP' : 'en-US';
  const d = new Date(ts);
  const sameDay = new Date().toDateString() === d.toDateString();
  const hour12 = format === 'system' ? undefined : format === '12h';
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12 });
  return sameDay ? time : `${d.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })} ${time}`;
}
