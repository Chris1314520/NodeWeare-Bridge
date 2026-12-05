/**
 * Unified Local AI Agent Discovery & Auth Inspector (inspired by pingdotgg/t3code provider-core).
 *
 * Scans installed local CLIs & Ollama models without leaking raw API keys or OAuth tokens to the UI.
 * Supports bringing your own subscriptions (Claude Code, Codex, Gemini, Cursor, Pi, OpenCode)
 * plus Ollama local models and custom OpenAI-compatible relay endpoints.
 */
import os from 'node:os';
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { getProvidersPath, loadOrCreateProfile } from '../config.mjs';

function whichBinary(name) {
  return new Promise((resolvePath) => {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    execFile(cmd, [name], { timeout: 1500, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolvePath(null);
      const first = stdout.trim().split(/\r?\n/)[0]?.trim();
      resolvePath(first || null);
    });
  });
}

function safeHostname(urlStr) {
  try {
    return new URL(urlStr).hostname;
  } catch {
    return 'custom endpoint';
  }
}

function maskKey(val) {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}***${trimmed.slice(-4)}`;
}

async function probeOllamaModels() {
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(500) });
    if (!res.ok) return { running: false, models: [] };
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    return { running: true, models };
  } catch {
    return { running: false, models: [] };
  }
}

export function loadCustomProviders() {
  const path = getProvidersPath();
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomProvider({ id, name, baseUrl, apiKey, model, handle }) {
  const list = loadCustomProviders();
  const cleanId = String(id || `custom-${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanHandle = String(handle || name || cleanId)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  const entry = {
    id: cleanId,
    handle: cleanHandle || cleanId,
    name: String(name || cleanId).slice(0, 60),
    baseUrl: String(baseUrl || '').trim().replace(/\/+$/, ''),
    apiKey: String(apiKey || '').trim(),
    model: String(model || 'gpt-4o-mini').trim(),
    updatedAt: new Date().toISOString(),
  };
  if (!entry.baseUrl.startsWith('http://') && !entry.baseUrl.startsWith('https://')) {
    throw new Error('Base URL must start with http:// or https://');
  }

  const idx = list.findIndex((p) => p.id === cleanId);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);

  const path = getProvidersPath();
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(list, null, 2), { mode: 0o600 });
  return { ...entry, apiKey: undefined, maskedHint: maskKey(entry.apiKey) };
}

export function deleteCustomProvider(id) {
  const list = loadCustomProviders().filter((p) => p.id !== id);
  const path = getProvidersPath();
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(list, null, 2), { mode: 0o600 });
  return true;
}

/**
 * Re-applies the share flags onto an already-scanned agent list.
 * Toggling sharing is a pure profile change — it must not re-probe 8 CLIs (~1.5 s of `where` calls).
 */
export function applySharing(agents, sharedIds = []) {
  const sharedSet = new Set(sharedIds);
  return agents.map((a) => ({ ...a, sharedToRemote: a.provider !== 'cursor' && a.authStatus !== 'unsupported' && sharedSet.has(a.ref) }));
}

export async function scanLocalAgents({ sharedIds = null } = {}) {
  const home = os.homedir();
  const profile = loadOrCreateProfile();
  const sharedSet = new Set(Array.isArray(sharedIds) ? sharedIds : profile.sharedAgents || []);

  const [claudeBin, codexBin, geminiBin, cursorAgentBin, cursorBin, piBin, opencodeBin, ollamaBin, ollama] =
    await Promise.all([
      whichBinary('claude'),
      whichBinary('codex'),
      whichBinary('gemini'),
      whichBinary('cursor-agent'),
      whichBinary('cursor'),
      whichBinary('pi'),
      whichBinary('opencode'),
      whichBinary('ollama'),
      probeOllamaModels(),
    ]);

  const claudeHasEnv = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  const claudeHasSession =
    existsSync(join(home, '.claude', '.credentials.json')) ||
    existsSync(join(home, '.claude.json')) ||
    existsSync(join(home, '.claude', 'settings.json'));

  const codexHasEnv = Boolean(process.env.OPENAI_API_KEY);
  const codexHasSession = existsSync(join(home, '.codex', 'auth.json'));

  const geminiHasEnv = Boolean(process.env.GEMINI_API_KEY);
  const geminiHasSession =
    existsSync(join(home, '.gemini', 'oauth_creds.json')) || existsSync(join(home, '.gemini', 'settings.json'));

  const agents = [
    {
      ref: 'local:claude',
      id: 'claude',
      handle: 'claude',
      name: 'Claude Code',
      provider: 'claude',
      origin: 'local',
      hostName: profile.hostName,
      installed: Boolean(claudeBin),
      binaryPath: claudeBin,
      authStatus: !claudeBin ? 'not_installed' : claudeHasEnv || claudeHasSession ? 'ready' : 'needs_login',
      authSource: claudeHasEnv
        ? process.env.ANTHROPIC_BASE_URL
          ? `Relay (${safeHostname(process.env.ANTHROPIC_BASE_URL)})`
          : 'ANTHROPIC_API_KEY'
        : claudeHasSession
          ? 'Local CLI Session'
          : null,
      maskedHint: maskKey(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
      loginCommand: 'claude login',
      capabilities: ['code.edit', 'bash.run', 'review', 'mcp'],
      sharedToRemote: sharedSet.has('local:claude'),
    },
    {
      ref: 'local:codex',
      id: 'codex',
      handle: 'codex',
      name: 'Codex CLI',
      provider: 'codex',
      origin: 'local',
      hostName: profile.hostName,
      installed: Boolean(codexBin),
      binaryPath: codexBin,
      authStatus: !codexBin ? 'not_installed' : codexHasEnv || codexHasSession ? 'ready' : 'needs_login',
      authSource: codexHasEnv ? 'OPENAI_API_KEY' : codexHasSession ? '~/.codex/auth.json' : null,
      maskedHint: maskKey(process.env.OPENAI_API_KEY),
      loginCommand: 'codex login',
      capabilities: ['code.edit', 'shell.exec', 'plan', 'mcp'],
      sharedToRemote: sharedSet.has('local:codex'),
    },
    {
      ref: 'local:gemini',
      id: 'gemini',
      handle: 'gemini',
      name: 'Gemini CLI',
      provider: 'gemini',
      origin: 'local',
      hostName: profile.hostName,
      installed: Boolean(geminiBin),
      binaryPath: geminiBin,
      authStatus: !geminiBin ? 'not_installed' : geminiHasEnv || geminiHasSession ? 'ready' : 'needs_login',
      authSource: geminiHasEnv ? 'GEMINI_API_KEY' : geminiHasSession ? '~/.gemini session' : null,
      maskedHint: maskKey(process.env.GEMINI_API_KEY),
      loginCommand: 'gemini',
      capabilities: ['code.edit', 'research', 'mcp'],
      sharedToRemote: sharedSet.has('local:gemini'),
    },
    {
      ref: 'local:cursor',
      id: 'cursor',
      handle: 'cursor',
      name: 'Cursor Agent',
      provider: 'cursor',
      origin: 'local',
      hostName: profile.hostName,
      installed: Boolean(cursorAgentBin || cursorBin),
      binaryPath: cursorAgentBin || cursorBin,
      authStatus: cursorAgentBin || cursorBin ? 'unsupported' : 'not_installed',
      authSource: cursorAgentBin || cursorBin ? 'Detected; runtime not supported by NodeWeare' : null,
      maskedHint: null,
      loginCommand: null,
      capabilities: [],
      sharedToRemote: false,
    },
    {
      ref: 'local:pi',
      id: 'pi',
      handle: 'pi',
      name: 'Pi Agent',
      provider: 'pi',
      origin: 'local',
      hostName: profile.hostName,
      installed: Boolean(piBin),
      binaryPath: piBin,
      authStatus: !piBin ? 'not_installed' : existsSync(join(home, '.pi')) ? 'ready' : 'needs_login',
      authSource: piBin ? 'Local CLI' : null,
      maskedHint: null,
      loginCommand: 'pi',
      capabilities: ['code.edit', 'cli'],
      sharedToRemote: sharedSet.has('local:pi'),
    },
    {
      ref: 'local:opencode',
      id: 'opencode',
      handle: 'opencode',
      name: 'OpenCode',
      provider: 'opencode',
      origin: 'local',
      hostName: profile.hostName,
      installed: Boolean(opencodeBin),
      binaryPath: opencodeBin,
      authStatus: opencodeBin ? 'ready' : 'not_installed',
      authSource: opencodeBin ? 'Local CLI' : null,
      maskedHint: null,
      loginCommand: 'opencode auth login',
      capabilities: ['code.edit', 'cli'],
      sharedToRemote: sharedSet.has('local:opencode'),
    },
    {
      ref: 'local:ollama',
      id: 'ollama',
      handle: 'ollama',
      name: ollama.models.length ? `Ollama (${ollama.models[0]})` : 'Ollama Local',
      provider: 'ollama',
      origin: 'local',
      hostName: profile.hostName,
      installed: Boolean(ollamaBin || ollama.running),
      binaryPath: ollamaBin,
      model: ollama.models[0] || null,
      models: ollama.models,
      authStatus: ollama.running && ollama.models.length > 0 ? 'ready' : ollamaBin ? 'needs_login' : 'not_installed',
      authSource: ollama.running ? `127.0.0.1:11434 (${ollama.models.length} models)` : ollamaBin ? 'Service stopped' : null,
      maskedHint: null,
      loginCommand: 'ollama serve',
      capabilities: ['local.gpu', 'offline', 'chat'],
      sharedToRemote: sharedSet.has('local:ollama'),
    },
  ];

  // Append custom OpenAI-compatible / Relay API providers (never expose raw apiKey!)
  for (const cp of loadCustomProviders()) {
    const ref = `local:${cp.id}`;
    agents.push({
      ref,
      id: cp.id,
      handle: cp.handle,
      name: cp.name,
      provider: 'openai-compat',
      origin: 'local',
      hostName: profile.hostName,
      installed: true,
      model: cp.model,
      baseUrl: cp.baseUrl,
      authStatus: cp.apiKey ? 'ready' : 'needs_login',
      authSource: `${safeHostname(cp.baseUrl)} (${cp.model})`,
      maskedHint: maskKey(cp.apiKey),
      loginCommand: null,
      capabilities: ['chat', 'api.relay', 'group.member'],
      sharedToRemote: sharedSet.has(ref),
    });
  }

  // Always include a clearly labeled local Simulator bot for zero-key testing & demos
  agents.push({
    ref: 'local:sim-coder',
    id: 'sim-coder',
    handle: 'sim-coder',
    name: 'Sim-Coder [Demo]',
    provider: 'simulator',
    origin: 'local',
    hostName: profile.hostName,
    installed: true,
    authStatus: 'ready',
    authSource: 'Built-in Offline Simulator',
    maskedHint: null,
    loginCommand: null,
    capabilities: ['demo', 'handoff', 'approval.test'],
    sharedToRemote: sharedSet.has('local:sim-coder'),
  });

  return agents;
}
