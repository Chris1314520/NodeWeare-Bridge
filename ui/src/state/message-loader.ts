import type { ChatMessage } from '../types';

type Touch = 'row' | 'part';
export type MessageTouches = ReadonlyMap<string, Touch>;

/**
 * A GET can cross SSE events or another GET. Track only the newest pending load for each chat
 * and only message IDs changed during that load. Never keep a permanent "final" flag on a row.
 */
export function createMessageLoader(
  fetchPage: (id: string) => Promise<{ messages: ChatMessage[] }>,
  receive: (id: string, messages: ChatMessage[], touched: MessageTouches) => void,
  /** The newest load for this chat failed (not called for superseded loads). */
  fail: (id: string) => void = () => {},
) {
  const pending = new Map<string, Map<string, Touch>>();
  return {
    async load(id: string) {
      const touched = new Map<string, Touch>();
      pending.set(id, touched);
      try {
        const page = await fetchPage(id).catch(() => null);
        if (pending.get(id) === touched) {
          if (page) receive(id, page.messages, touched);
          else fail(id);
        }
      } finally {
        if (pending.get(id) === touched) pending.delete(id);
      }
    },
    observe(evt: { type: string; id?: string; message?: ChatMessage; conversationId?: string; messageId?: string }) {
      if (!pending.size) return;
      if (evt.type === 'conversation.deleted') {
        if (evt.id) pending.delete(evt.id);
      } else if (evt.type === 'message.created' || evt.type === 'message.updated') {
        if (evt.message) pending.get(evt.message.conversationId)?.set(evt.message.id, 'row');
      } else if (evt.type === 'message.delta' || evt.type === 'message.tool' || evt.type === 'message.progress') {
        const touches = evt.conversationId && pending.get(evt.conversationId);
        if (touches && evt.messageId && !touches.has(evt.messageId)) touches.set(evt.messageId, 'part');
      }
    },
    clear() { pending.clear(); },
  };
}
