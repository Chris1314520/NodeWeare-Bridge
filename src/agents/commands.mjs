/**
 * Slash commands and skills the composer's "/" menu offers, read from each agent's own folders:
 *
 *   Claude Code  ~/.claude/commands/**.md, ~/.claude/skills/<name>/SKILL.md  (+ the project's .claude/)
 *   Codex        ~/.codex/prompts/*.md (used as /prompts:<name>), ~/.codex/skills/<name>/SKILL.md ($name)
 *
 * A Claude coding session expands its own commands, so "/name args" is sent as typed. Everyone else
 * gets the command file's text with $ARGUMENTS filled in (Codex `exec` and chat-only agents do not
 * expand commands themselves).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import { join, relative } from 'node:path';

const MAX_ENTRIES = 400;
const CACHE_MS = 10_000;
const cache = new Map();

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || join(os.homedir(), '.claude');
const codexHome = () => process.env.CODEX_HOME || join(os.homedir(), '.codex');

/** Splits "---\nkey: value\n---\nbody" into fields and body. */
export function parseFrontmatter(text) {
  const m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { fields: {}, body: String(text) };
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (kv) fields[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return { fields, body: m[2] };
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function describe(fields, body) {
  return (fields.description || body.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) || '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** *.md files under dir (two levels deep), as [relative path without .md, absolute path]. */
function markdownFiles(dir, depth = 2) {
  const out = [];
  const walk = (d, level) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory() && level < depth) walk(p, level + 1);
      else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push([relative(dir, p).replace(/\.md$/i, '').split(/[\\/]/).join(':'), p]);
    }
  };
  walk(dir, 1);
  return out;
}

function skillsIn(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'SKILL.md')))
    .map((e) => {
      const path = join(dir, e.name, 'SKILL.md');
      const { fields, body } = parseFrontmatter(readText(path) || '');
      return { name: fields.name || e.name, description: describe(fields, body), path, hidden: fields['user-invocable'] === 'false' };
    })
    .filter((s) => !s.hidden);
}

function claudeEntries(cwd) {
  const out = [];
  const scopes = [['user', claudeHome()], ...(cwd ? [['project', join(cwd, '.claude')]] : [])];
  for (const [scope, home] of scopes) {
    for (const [name, path] of markdownFiles(join(home, 'commands'))) {
      const { fields, body } = parseFrontmatter(readText(path) || '');
      out.push({ name, description: describe(fields, body), kind: 'command', source: 'claude', scope, insert: `/${name} `, path, argumentHint: fields['argument-hint'] || '' });
    }
    for (const s of skillsIn(join(home, 'skills'))) {
      out.push({ name: s.name, description: s.description, kind: 'skill', source: 'claude', scope, insert: `/${s.name} `, path: s.path, argumentHint: '' });
    }
  }
  return out;
}

function codexEntries(cwd) {
  const out = [];
  for (const [name, path] of markdownFiles(join(codexHome(), 'prompts'), 1)) {
    const { fields, body } = parseFrontmatter(readText(path) || '');
    out.push({ name: `prompts:${name}`, description: describe(fields, body), kind: 'prompt', source: 'codex', scope: 'user', insert: `/prompts:${name} `, path, argumentHint: fields['argument-hint'] || '' });
  }
  const skillDirs = [['user', join(codexHome(), 'skills')], ...(cwd ? [['project', join(cwd, '.codex', 'skills')]] : [])];
  for (const [scope, dir] of skillDirs) {
    for (const s of skillsIn(dir)) out.push({ name: s.name, description: s.description, kind: 'skill', source: 'codex', scope, insert: `$${s.name} `, path: s.path, argumentHint: '' });
  }
  return out;
}

/**
 * Commands and skills for an agent of this provider working in `cwd` (cwd may be null).
 * Project entries come first and win over user entries with the same name.
 */
export function listCommands(provider, cwd = null) {
  const key = `${provider}|${cwd || ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.entries;
  const raw = provider === 'claude' ? claudeEntries(cwd) : provider === 'codex' ? codexEntries(cwd) : [];
  const seen = new Set();
  const entries = raw
    .sort((a, b) => (a.scope === b.scope ? a.name.localeCompare(b.name) : a.scope === 'project' ? -1 : 1))
    .filter((e) => (seen.has(`${e.kind}:${e.name}`) ? false : seen.add(`${e.kind}:${e.name}`)))
    .slice(0, MAX_ENTRIES);
  cache.set(key, { at: Date.now(), entries });
  return entries;
}

/** Fills $ARGUMENTS and $1..$9 in a command body. */
export function fillArguments(body, args) {
  const parts = String(args || '').trim().split(/\s+/).filter(Boolean);
  return String(body)
    .replace(/\$ARGUMENTS/g, String(args || '').trim())
    .replace(/\$([1-9])/g, (_m, n) => parts[Number(n) - 1] || '')
    .trim();
}

/**
 * The prompt an agent should actually receive for a typed "/name args", or null to send it as typed.
 * @param {string} content  the message as typed
 * @param {Array} entries   listCommands(...) for the agent
 * @param {{ native: boolean }} opts  native = a Claude coding session (expands commands itself)
 * @returns {null | { name: string, prompt: string | null }}
 */
export function expandCommand(content, entries, { native }) {
  const m = String(content).match(/^\/([\w:.-]+)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const entry = entries.find((e) => e.name === m[1] && e.insert.startsWith('/'));
  if (!entry) return null;
  const args = m[2] || '';
  if (native) return { name: entry.name, prompt: null };
  if (entry.kind === 'skill') return { name: entry.name, prompt: `Use the "${entry.name}" skill for this.${args ? `\n\n${args}` : ''}` };
  const { body } = parseFrontmatter(readText(entry.path) || '');
  const filled = fillArguments(body, args);
  return { name: entry.name, prompt: filled || content };
}
