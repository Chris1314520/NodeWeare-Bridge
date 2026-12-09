import type { ChatMessage } from '../types';

export type HistoryPage = { messages: ChatMessage[]; nextBefore: string | null };
type Load = (before: string | null, signal: AbortSignal) => Promise<HistoryPage>;

// Pages arrive newest first, but their rows are already chronological. A missing or looping
// cursor is a failed operation, never permission to copy/export an incomplete conversation.
async function* pages(load: Load, before: string | null, signal: AbortSignal, prior: Iterable<string> = []) {
  const seen = new Set(prior);
  if (before !== null) seen.add(before);
  for (;;) {
    signal.throwIfAborted();
    const page = await load(before, signal);
    signal.throwIfAborted();
    if (!Array.isArray(page?.messages) || (page.nextBefore !== null &&
        (typeof page.nextBefore !== 'string' || !page.nextBefore || seen.has(page.nextBefore)))) {
      throw new Error('Invalid conversation history page.');
    }
    yield page;
    if (page.nextBefore === null) return;
    before = page.nextBefore;
    seen.add(before);
  }
}

export async function findHistoryPage(load: Load, before: string | null, signal: AbortSignal, prior: Iterable<string> = []): Promise<HistoryPage> {
  for await (const page of pages(load, before, signal, prior)) {
    if (page.messages.length || page.nextBefore === null) return page;
  }
  throw new Error('Incomplete conversation history.');
}

export async function historyText(load: Load, signal: AbortSignal, mode: 'copy' | 'export', name: string): Promise<string> {
  const chunks: string[] = [];
  for await (const page of pages(load, null, signal)) {
    if (page.messages.length) chunks.push(page.messages.map((m) => mode === 'copy' ? `${m.senderName}:\n${m.content}`
      : `## ${m.senderName} · ${new Date(m.createdAt).toISOString()} · ${m.status}\n\n${m.content}`).join('\n\n'));
  }
  if (mode === 'export') chunks.push(`# ${name}`);
  return chunks.reverse().join('\n\n');
}
