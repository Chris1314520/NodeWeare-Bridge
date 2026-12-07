/**
 * @mentions in group chats: `@handle`, `@name`, the ref tail, or `@all`.
 * Code blocks and inline code are ignored so decorators (@property) or snippets never trigger a handoff.
 */
export function parseMentions(text, members) {
  if (!text || !Array.isArray(members) || members.length === 0) return [];
  const stripped = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
  if (/(^|\s)@all(\s|$|[,.:;!?，。：；！？])/i.test(stripped)) {
    return [...members];
  }

  const lower = stripped.toLowerCase();
  const matched = [];
  const seen = new Set();
  const tokenRe = /(^|[\s(（\[【，,。:：;；!！?？])@([a-zA-Z0-9一-龥._:-]+)/g;
  let m;
  while ((m = tokenRe.exec(lower)) !== null) {
    const token = m[2].replace(/[.,:;!?]+$/, '');
    if (!token) continue;
    const hit = members.find((mem) => {
      const handle = String(mem.handle || '').toLowerCase();
      const name = String(mem.name || '').toLowerCase();
      const refTail = String(mem.ref || '').split(':').pop().toLowerCase();
      return handle === token || refTail === token || name === token;
    });
    if (hit && !seen.has(hit.ref)) {
      seen.add(hit.ref);
      matched.push(hit);
    }
  }
  return matched;
}
