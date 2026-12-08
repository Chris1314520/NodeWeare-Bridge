/**
 * What a user message carries besides its text — attachments and @file references — rendered for
 * the kind of agent that will read it:
 *
 *   'paths'  coding sessions (Claude / Codex) get file paths and open the files with their own tools
 *   'inline' chat-only agents (API, Ollama, simulator) get small text files pasted in; images are named
 *
 * History entries look like { role, name, content, attachments?, refs? } where
 *   attachments: [{ name, path, mime, size, kind: 'image' | 'text' | 'file' }]
 *   refs:        absolute paths of files the user referenced with @
 */
import { readFileSync } from 'node:fs';

const INLINE_FILE_LIMIT = 48 * 1024;
const INLINE_TOTAL_LIMIT = 96 * 1024;

function readTextSafe(path, limit) {
  try {
    const buf = readFileSync(path);
    const text = buf.subarray(0, limit).toString('utf8');
    return buf.length > limit ? `${text}\n…(truncated, ${buf.length} bytes in total)` : text;
  } catch {
    return null;
  }
}

/** The extra lines for one message (empty string when it has none). */
export function messageExtras(m, mode = 'paths') {
  const atts = Array.isArray(m?.attachments) ? m.attachments : [];
  const refs = Array.isArray(m?.refs) ? m.refs : [];
  if (!atts.length && !refs.length) return '';
  const parts = [];
  if (mode === 'paths') {
    if (atts.length) parts.push(['[Attached files — open them with your tools]', ...atts.map((a) => `- ${a.path} (${a.name})`)].join('\n'));
    if (refs.length) parts.push(['[Files the user referenced]', ...refs.map((p) => `- ${p}`)].join('\n'));
    return parts.join('\n\n');
  }
  let budget = INLINE_TOTAL_LIMIT;
  for (const file of [...atts, ...refs.map((p) => ({ name: p, path: p, kind: 'text' }))]) {
    if (file.kind === 'text' && budget > 0) {
      const text = readTextSafe(file.path, Math.min(INLINE_FILE_LIMIT, budget));
      if (text !== null) {
        budget -= text.length;
        parts.push(`[File: ${file.name}]\n\`\`\`\n${text}\n\`\`\``);
        continue;
      }
    }
    parts.push(file.kind === 'image' ? `[Image attached: ${file.name} — you cannot view images, say so if it matters]` : `[File attached: ${file.name}]`);
  }
  return parts.join('\n\n');
}

/** Message text with its extras appended. */
export function renderMessage(m, mode = 'paths') {
  const extras = messageExtras(m, mode);
  return extras ? `${m.content || ''}\n\n${extras}`.trim() : m.content || '';
}

/** Image attachments on the newest user messages (Codex takes them as `--image`). */
export function recentImages(messages, max = 8) {
  const out = [];
  for (let i = messages.length - 1; i >= 0 && out.length < max; i -= 1) {
    const m = messages[i];
    if (m.role === 'assistant') break;
    for (const a of m.attachments || []) if (a.kind === 'image' && a.path) out.push(a.path);
  }
  return out.slice(0, max);
}
