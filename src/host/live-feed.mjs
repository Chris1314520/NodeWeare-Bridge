/**
 * Live view for the paired phone: watch what the agents on this computer are doing, as it happens.
 *
 * Phone -> host (all end-to-end encrypted in the host room, never stored by the relay):
 *   live.request { requestId }                  -> live.list  (every conversation, busy ones first)
 *   live.open    { conversationId, requestId }  -> live.thread (recent messages), then live.message
 *                                                  updates for that conversation for ~90 s (the phone
 *                                                  re-opens while the screen stays up)
 *   live.stop    { conversationId, sentAt }     -> stops the agents there (like Esc on the desktop)
 *
 * The phone can watch and stop — never send work or approve anything (one shared room key cannot tell a
 * phone from a PC, see docs). Updates are compact snapshots, throttled, each frame well under 64 KiB.
 */
import { basename } from 'node:path';

const WATCH_MS = 90_000;
const PHONE_IDLE_MS = 10 * 60_000;
const LIST_THROTTLE_MS = 1500;
const MESSAGE_THROTTLE_MS = 700;
const MAX_CONVERSATIONS = 40;
const THREAD_MESSAGES = 24;
const FRAME_BUDGET = 36_000;
const TEXT_TAIL = 4000;

const clip = (s, n) => {
  const str = String(s ?? '');
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
};
const tail = (s, n) => {
  const str = String(s ?? '');
  return str.length > n ? `…${str.slice(-(n - 1))}` : str;
};
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** What the phone shows for one message: text tail, tool steps, to-dos, sub-agents, quota. */
export function compactMessage(m) {
  const meta = m.meta || {};
  const tools = Array.isArray(meta.tools) ? meta.tools : [];
  const todos = Array.isArray(meta.todos) ? meta.todos : [];
  return {
    id: m.id,
    sender: clip(m.senderName, 80),
    senderType: m.senderType,
    status: m.status,
    at: m.createdAt,
    text: tail(m.content, TEXT_TAIL),
    tools: tools.slice(-12).map((t) => ({ id: clip(t.id, 80), name: clip(t.name, 40), summary: clip(t.summary, 160), status: clip(t.status, 16) })),
    toolCount: tools.length,
    todos: todos.slice(0, 20).map((t) => ({ text: clip(t.status === 'in_progress' && t.activeForm ? t.activeForm : t.content, 160), status: clip(t.status, 16) })),
    subagents: (Array.isArray(meta.subagents) ? meta.subagents : []).slice(-5).map((a) => ({ text: clip(a.description, 120), status: clip(a.status, 16), steps: Number(a.toolUses) || 0 })),
    plan: Boolean(meta.plan),
    quota: meta.rateLimit?.status === 'rejected' ? { resetsAt: meta.rateLimit.resetsAt ?? null, autoResumeAt: meta.rateLimit.autoResumeAt ?? null } : null,
    attachments: Array.isArray(meta.attachments) ? meta.attachments.length : 0,
    changes: changedFiles(tools),
  };
}

const EDIT_NAMES = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const CODEX_CHANGE = /^(add|create|delete|remove|update|rename|move) (.+)$/;
const MAX_CHANGES = 30;

/**
 * The files a turn changed, from its edit tools (all of them, not just the last few steps), for the
 * phone's read-only "Changed files" list. Codex reports several "<kind> <path>" in one summary.
 */
export function changedFiles(tools) {
  const files = new Map();
  for (const t of Array.isArray(tools) ? tools : []) {
    if (t?.kind !== 'edit' && !EDIT_NAMES.has(t?.name)) continue;
    const summary = String(t.summary ?? '').trim();
    if (!summary) continue;
    const parts = summary.split(', ').map((x) => x.match(CODEX_CHANGE));
    const entries = parts.every(Boolean)
      ? parts.map((m) => ({ path: m[2], op: ['add', 'create'].includes(m[1]) ? 'add' : ['delete', 'remove'].includes(m[1]) ? 'delete' : 'edit' }))
      : [{ path: summary, op: t.name === 'Write' ? 'write' : 'edit' }];
    for (const e of entries) {
      const path = clip(e.path, 200);
      const prev = files.get(path);
      files.delete(path);
      files.set(path, { path, op: prev?.op === 'add' ? 'add' : e.op, status: clip(t.status, 16) });
    }
  }
  return [...files.values()].slice(-MAX_CHANGES);
}

/** One row of the phone's conversation list. */
export function compactConversation(conv, busy) {
  const ws = conv.workspace;
  const where = !ws ? (conv.kind === 'group' ? 'group' : 'chat') : ws.computer ? 'computer' : 'folder';
  return {
    id: conv.id,
    title: clip(conv.name, 120),
    kind: conv.kind,
    agents: (conv.members || []).slice(0, 6).map((m) => clip(m.name, 60)),
    where,
    folder: where === 'folder' ? clip(basename(ws.isolated ? ws.root || ws.cwd : ws.cwd), 80) : null,
    branch: ws?.isolated ? clip(ws.branch, 80) : null,
    busy: Boolean(busy),
    updatedAt: conv.updatedAt,
    preview: conv.preview ? clip(conv.preview.content, 120) : '',
  };
}

/** Splits items into frames that each stay under the budget. */
function frames(items, size = (x) => JSON.stringify(x).length) {
  const out = [];
  let cur = [];
  let used = 0;
  for (const item of items) {
    const n = size(item);
    if (n > FRAME_BUDGET) continue;
    if (cur.length && used + n > FRAME_BUDGET) {
      out.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(item);
    used += n;
  }
  out.push(cur);
  return out;
}

/**
 * @param {{
 *   chatStore: object, groupRouter: object,
 *   enabled: () => boolean,
 *   send: (payload: object) => Promise<unknown>,   encrypted, ephemeral send into the host room
 *   now?: () => number,
 * }} deps
 */
export function createLiveFeed({ chatStore, groupRouter, enabled, send, now = Date.now }) {
  /** conversationId -> watch expiry */
  const watching = new Map();
  /** messageId -> timer, for throttled message snapshots */
  const pendingMessages = new Map();
  let listTimer = null;
  let lastPhoneAt = 0;

  const phoneAround = () => now() - lastPhoneAt < PHONE_IDLE_MS;
  const isWatched = (id) => {
    const until = watching.get(id);
    if (!until) return false;
    if (until < now()) {
      watching.delete(id);
      return false;
    }
    return true;
  };
  const out = (payload) => Promise.resolve(send(payload)).catch(() => {});

  function listPayload() {
    const busyIds = groupRouter.listBusy();
    const busy = new Set(busyIds);
    return chatStore.listLiveConversations(busyIds, MAX_CONVERSATIONS)
      .map((c) => compactConversation(c, busy.has(c.id)));
  }

  async function sendList(requestId = null) {
    if (!enabled()) return out({ kind: 'live.list', disabled: true, conversations: [], ...(requestId ? { requestId } : {}) });
    const parts = frames(listPayload());
    for (let i = 0; i < parts.length; i += 1) {
      await out({ kind: 'live.list', conversations: parts[i], part: i, done: i === parts.length - 1, ...(requestId ? { requestId } : {}) });
    }
  }

  async function sendThread(conversationId, requestId) {
    const conv = chatStore.getConversation(conversationId);
    if (!conv) return out({ kind: 'live.thread', conversationId, missing: true, messages: [], done: true, requestId });
    const busy = groupRouter.listBusy().includes(conversationId);
    const messages = chatStore
      .listMessages(conversationId, THREAD_MESSAGES)
      .filter((m) => m.senderType !== 'system' || m.content)
      .map(compactMessage);
    const parts = frames(messages);
    for (let i = 0; i < parts.length; i += 1) {
      await out({
        kind: 'live.thread',
        conversationId,
        requestId,
        conversation: compactConversation(conv, busy),
        messages: parts[i],
        part: i,
        done: i === parts.length - 1,
      });
    }
  }

  function scheduleList() {
    if (!phoneAround() || listTimer) return;
    listTimer = setTimeout(() => {
      listTimer = null;
      sendList().catch(() => {});
    }, LIST_THROTTLE_MS);
    listTimer.unref?.();
  }

  function scheduleMessage(conversationId, messageId) {
    if (!messageId || !isWatched(conversationId) || pendingMessages.has(messageId)) return;
    const timer = setTimeout(() => {
      pendingMessages.delete(messageId);
      const m = chatStore.getMessage(messageId);
      if (!m || !isWatched(conversationId) || !enabled()) return;
      const payload = { kind: 'live.message', conversationId, message: compactMessage(m) };
      if (JSON.stringify(payload).length <= FRAME_BUDGET) out(payload);
    }, MESSAGE_THROTTLE_MS);
    timer.unref?.();
    pendingMessages.set(messageId, timer);
  }

  return {
    /** Every host event passes through here (see host-server broadcast). */
    onEvent(evt) {
      if (!evt || !phoneAround()) return;
      switch (evt.type) {
        case 'conversation.busy':
        case 'conversation.updated':
          scheduleList();
          break;
        case 'conversation.deleted':
          watching.delete(evt.id);
          scheduleList();
          if (enabled()) out({ kind: 'live.removed', conversationId: evt.id });
          break;
        case 'message.created':
        case 'message.updated':
          if (evt.message) {
            scheduleMessage(evt.message.conversationId, evt.message.id);
            if (evt.type === 'message.created') scheduleList();
          }
          break;
        case 'message.delta':
        case 'message.tool':
        case 'message.progress':
          scheduleMessage(evt.conversationId, evt.messageId);
          break;
        default:
          break;
      }
    },

    /** A decrypted live.* payload from a paired phone. Returns true when it was one of ours. */
    async handle(payload, envelope) {
      if (!String(payload?.kind || '').startsWith('live.')) return false;
      if (envelope?.senderRole !== 'mobile') return true;
      lastPhoneAt = now();
      const requestId = typeof payload.requestId === 'string' && payload.requestId.length <= 80 ? payload.requestId : null;
      const id = typeof payload.conversationId === 'string' && ID_RE.test(payload.conversationId) ? payload.conversationId : null;
      switch (payload.kind) {
        case 'live.request':
          await sendList(requestId);
          break;
        case 'live.open':
          if (!id) break;
          if (!enabled()) {
            await out({ kind: 'live.thread', conversationId: id, requestId, disabled: true, messages: [], done: true });
            break;
          }
          watching.set(id, now() + WATCH_MS);
          if (requestId) await sendThread(id, requestId);
          break;
        case 'live.close':
          if (id) watching.delete(id);
          break;
        case 'live.stop':
          if (id && enabled()) {
            const stopped = groupRouter.stop(id);
            await out({ kind: 'live.ack', action: 'stop', conversationId: id, stopped: Boolean(stopped) });
            scheduleList();
          }
          break;
        default:
          break;
      }
      return true;
    },

    clear() {
      watching.clear();
      for (const t of pendingMessages.values()) clearTimeout(t);
      pendingMessages.clear();
      if (listTimer) clearTimeout(listTimer);
      listTimer = null;
    },
  };
}
