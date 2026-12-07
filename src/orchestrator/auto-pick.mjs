/**
 * "Auto pick" group mode: the group lead decides which ONE member should answer (Grok Bot / OpenMausBot
 * style "the right bot answers"). The lead gets a short one-shot dispatcher prompt — no tools, no session —
 * and replies with an @handle. If that fails or is unclear, a keyword match against each member's
 * role decides, and the lead answers as the last resort.
 */
import { parseMentions } from './mention.mjs';

export const DISPATCHER_TAG = 'NODEWEARE DISPATCHER';

/**
 * @param {{ lead: object, members: object[], describe: (member: object) => string }} args
 */
export function buildPickPrompt({ lead, members, describe }) {
  const roster = members.map((m) => `- @${m.handle} — ${describe(m) || m.name}`).join('\n');
  return [
    `${DISPATCHER_TAG}: you are @${lead.handle}, the dispatcher of a group chat.`,
    `Decide which ONE member is best suited to answer the human's latest message. You may pick yourself.`,
    `Members:\n${roster}`,
    `Reply with ONLY the @handle, then " - " and a reason of at most 12 words. Example: "@${members[0]?.handle || lead.handle} - knows this code".`,
    `Do not answer the message itself.`,
  ].join('\n\n');
}

/** First member the dispatcher named, plus whatever short reason followed it. */
export function parsePick(text, members) {
  const hit = parseMentions(text, members)[0];
  if (!hit) return null;
  const reason = String(text)
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.toLowerCase().includes(`@${hit.handle.toLowerCase()}`))
    ?.replace(/^.*?@[^\s]+\s*[-–—:：]?\s*/, '')
    .slice(0, 80) || '';
  return { member: hit, reason };
}

/** Lowercase ASCII words (3+ letters) and CJK character pairs — enough to compare short Chinese / English texts. */
function keywords(text) {
  const out = new Set();
  const lower = String(text || '').toLowerCase();
  for (const w of lower.match(/[a-z][a-z0-9+#.-]{2,}/g) || []) out.add(w);
  for (const run of lower.match(/[一-龥]+/g) || []) {
    if (run.length === 1) out.add(run);
    for (let i = 0; i + 1 < run.length; i += 1) out.add(run.slice(i, i + 2));
  }
  return out;
}

/**
 * Member whose name / handle / role shares the most keywords with the message.
 * @returns {object|null} null when nobody matches or the best score is tied
 */
export function keywordPick(text, members, describe) {
  const want = keywords(text);
  if (!want.size) return null;
  const scored = members.map((m) => {
    const have = keywords(`${m.handle} ${m.name} ${describe(m)}`);
    let score = 0;
    for (const k of want) if (have.has(k)) score += 1;
    return { m, score };
  });
  scored.sort((a, b) => b.score - a.score);
  if (!scored[0] || scored[0].score === 0) return null;
  if (scored[1] && scored[1].score === scored[0].score) return null;
  return scored[0].m;
}

/**
 * Builds the pickResponder used by GroupRouter.
 * @param {{
 *   describe: (member: object) => string,
 *   ask: (args: { member: object, systemPrompt: string, messages: Array<{role: string, name: string, content: string}>, signal: AbortSignal }) => Promise<string>,
 * }} deps ask runs the lead once, without tools
 */
export function createResponderPicker({ describe, ask }) {
  return async function pickResponder({ lead, members, message, signal }) {
    if (members.length === 1) return { ref: members[0].ref, reason: '', how: 'only' };
    try {
      const text = await ask({
        member: lead,
        systemPrompt: buildPickPrompt({ lead, members, describe }),
        messages: [{ role: 'user', name: message.senderName || 'You', content: message.content }],
        signal,
      });
      const pick = parsePick(text, members);
      if (pick) return { ref: pick.member.ref, reason: pick.reason, how: 'lead' };
    } catch (err) {
      if (signal?.aborted) throw err;
      // dispatcher unavailable (offline, needs login…): fall through to keywords
    }
    const byWords = keywordPick(message.content, members, describe);
    if (byWords) return { ref: byWords.ref, reason: '', how: 'keywords' };
    return { ref: lead.ref, reason: '', how: 'fallback' };
  };
}
