/**
 * Single source of truth for the workspace. Pure reducer: server snapshots and SSE events
 * both funnel through here, so the UI can never drift from what the host broadcast.
 */
import type { AccountInfo, AgentInfo, AppInfo, ApprovalItem, Bootstrap, ChatMessage, Conversation, DeviceInfo, RemotePeerInfo, Settings, TurnsStatus } from '../types';
import { cachedSettings } from './settings';
import type { MessageTouches } from './message-loader';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
  /** One reversing action (Undo). Toasts with an action always show and stay a little longer. */
  action?: { label: string; run: () => void };
}

export interface State {
  ready: boolean;
  online: boolean;
  device: DeviceInfo | null;
  account: AccountInfo | null;
  localAgents: AgentInfo[];
  remotePeers: RemotePeerInfo[];
  remoteAgents: AgentInfo[];
  conversations: Conversation[];
  busy: Record<string, true>;
  messages: Record<string, ChatMessage[]>;
  /** Conversations whose first load is still on its way, or failed (never "no messages yet" by mistake). */
  loading: Record<string, 'pending' | 'failed'>;
  approvals: ApprovalItem[];
  /** Recently decided approvals, kept briefly so their card can animate out. */
  settling: Record<string, 'approved' | 'rejected'>;
  activeId: string | null;
  toasts: Toast[];
  recentFolders: string[];
  settings: Settings;
  turns: TurnsStatus;
  app: AppInfo | null;
}

const NO_TURNS: TurnsStatus = { running: 0, queued: 0, active: [], waiting: [] };

export const initialState: State = {
  ready: false,
  online: true,
  device: null,
  account: null,
  localAgents: [],
  remotePeers: [],
  remoteAgents: [],
  conversations: [],
  busy: {},
  messages: {},
  loading: {},
  approvals: [],
  settling: {},
  activeId: null,
  toasts: [],
  recentFolders: [],
  settings: cachedSettings(),
  turns: NO_TURNS,
  app: null,
};

export type Action =
  | { type: 'bootstrap'; data: Bootstrap }
  | { type: 'online'; online: boolean }
  | { type: 'select'; id: string | null }
  | { type: 'messages'; id: string; messages: ChatMessage[]; touched: MessageTouches }
  | { type: 'messages.failed'; id: string }
  | { type: 'messages.retry'; id: string }
  | { type: 'toast'; toast: Toast }
  | { type: 'toast.dismiss'; id: number }
  | { type: 'approval.settled'; id: string }
  | { type: 'settings'; settings: Settings }
  | { type: 'event'; evt: any };

function upsertMessage(list: ChatMessage[] = [], msg: ChatMessage) {
  const idx = list.findIndex((m) => m.id === msg.id);
  if (idx === -1) return [...list, msg];
  const next = list.slice();
  next[idx] = msg;
  return next;
}

function touchConversation(conversations: Conversation[], id: string) {
  const conv = conversations.find((c) => c.id === id);
  if (!conv) return conversations;
  return [{ ...conv, updatedAt: Date.now() }, ...conversations.filter((c) => c.id !== id)];
}

function applyEvent(state: State, evt: any): State {
  switch (evt.type) {
    case 'providers.updated':
      return { ...state, localAgents: evt.localAgents || [] };
    case 'peers.updated':
      return { ...state, remotePeers: evt.remotePeers || [], remoteAgents: evt.remoteAgents || [] };
    case 'account.updated':
      return { ...state, account: evt.account };
    case 'device.updated':
      return { ...state, device: evt.device || state.device };
    case 'away.updated':
      return state.device ? { ...state, device: { ...state.device, awayMode: Boolean(evt.enabled) } } : state;
    case 'conversation.updated':
      return { ...state, conversations: [evt.conversation, ...state.conversations.filter((c) => c.id !== evt.conversation.id)] };
    case 'conversation.deleted': {
      const { [evt.id]: _gone, ...messages } = state.messages;
      return {
        ...state,
        messages,
        conversations: state.conversations.filter((c) => c.id !== evt.id),
        activeId: state.activeId === evt.id ? null : state.activeId,
      };
    }
    case 'conversation.busy': {
      const busy = { ...state.busy };
      if (evt.busy) busy[evt.conversationId] = true;
      else delete busy[evt.conversationId];
      return { ...state, busy };
    }
    case 'message.created': {
      const m: ChatMessage = evt.message;
      if (!state.messages[m.conversationId]) return { ...state, conversations: touchConversation(state.conversations, m.conversationId) };
      return {
        ...state,
        messages: { ...state.messages, [m.conversationId]: upsertMessage(state.messages[m.conversationId], m) },
        conversations: touchConversation(state.conversations, m.conversationId),
      };
    }
    case 'message.updated': {
      const m: ChatMessage = evt.message;
      if (!m || !state.messages[m.conversationId]) return state;
      return { ...state, messages: { ...state.messages, [m.conversationId]: upsertMessage(state.messages[m.conversationId], m) } };
    }
    case 'message.delta': {
      const list = state.messages[evt.conversationId];
      if (!list) return state;
      const idx = list.findIndex((m) => m.id === evt.messageId);
      if (idx === -1 || list[idx].status !== 'streaming') return state;
      const next = list.slice();
      next[idx] = { ...next[idx], content: next[idx].content + evt.delta, status: 'streaming' };
      return { ...state, messages: { ...state.messages, [evt.conversationId]: next } };
    }
    case 'message.tool': {
      const list = state.messages[evt.conversationId];
      if (!list) return state;
      const idx = list.findIndex((m) => m.id === evt.messageId);
      if (idx === -1) return state;
      const msg = list[idx];
      const tools = [...(msg.meta?.tools || [])];
      const at = tools.findIndex((tl) => tl.id === evt.tool.id);
      if (at === -1) tools.push(evt.tool);
      else tools[at] = { ...tools[at], ...evt.tool };
      const next = list.slice();
      next[idx] = { ...msg, meta: { ...(msg.meta || {}), tools } };
      return { ...state, messages: { ...state.messages, [evt.conversationId]: next } };
    }
    case 'message.progress': {
      // To-dos, sub-agents, compactions and quota of a reply still streaming (meta beside its text).
      const list = state.messages[evt.conversationId];
      if (!list) return state;
      const idx = list.findIndex((m) => m.id === evt.messageId);
      if (idx === -1) return state;
      const next = list.slice();
      next[idx] = { ...list[idx], meta: { ...(list[idx].meta || {}), ...(evt.progress || {}) } };
      return { ...state, messages: { ...state.messages, [evt.conversationId]: next } };
    }
    case 'settings.updated':
      return evt.settings ? { ...state, settings: evt.settings } : state;
    case 'turns.updated':
      return { ...state, turns: evt.turns || NO_TURNS };
    case 'approval.created':
      return { ...state, approvals: [...state.approvals.filter((a) => a.id !== evt.item.id), evt.item] };
    case 'approval.updated': {
      if (!state.approvals.some((a) => a.id === evt.item.id)) return state;
      return { ...state, settling: { ...state.settling, [evt.item.id]: evt.item.state === 'approved' ? 'approved' : 'rejected' } };
    }
    default:
      return state;
  }
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'bootstrap': {
      const d = action.data;
      const busy: Record<string, true> = {};
      for (const id of d.busyConversations || []) busy[id] = true;
      const activeId = state.activeId && d.conversations.some((c) => c.id === state.activeId) ? state.activeId : null;
      return {
        ...state,
        ready: true,
        device: d.device,
        account: d.account,
        localAgents: d.localAgents || [],
        remotePeers: d.remotePeers || [],
        remoteAgents: d.remoteAgents || [],
        conversations: d.conversations || [],
        recentFolders: d.recentFolders || [],
        approvals: (d.pendingApprovals || []).slice().reverse(),
        settling: {},
        busy,
        activeId,
        settings: d.settings || state.settings,
        turns: d.turns || state.turns,
        app: d.app || state.app,
      };
    }
    case 'settings':
      return { ...state, settings: action.settings };
    case 'online':
      return { ...state, online: action.online };
    case 'select':
      if (!action.id || state.messages[action.id]) return { ...state, activeId: action.id };
      return {
        ...state,
        activeId: action.id,
        messages: { ...state.messages, [action.id]: [] },
        loading: { ...state.loading, [action.id]: 'pending' },
      };
    case 'messages.retry':
      return { ...state, loading: { ...state.loading, [action.id]: 'pending' } };
    case 'messages.failed':
      // Only a conversation with nothing to show yet needs a failure state; a stale cache stays readable.
      return state.loading[action.id] ? { ...state, loading: { ...state.loading, [action.id]: 'failed' } } : state;
    case 'messages': {
      // Merge, don't replace: keep live streamed content for in-flight rows and SSE messages that arrived mid-fetch.
      const existingById = new Map((state.messages[action.id] || []).map((m) => [m.id, m]));
      const fetchedIds = new Set<string>();
      const normalized = action.messages.map((m) => {
        fetchedIds.add(m.id);
        const cur = existingById.get(m.id);
        if (cur) {
          const touch = action.touched.get(m.id);
          // An in-flight GET cannot replace a just-observed row with an active placeholder. A
          // host terminal, however, can be newer than an active SSE frame (not all frames persist).
          if (touch && (m.status === 'streaming' || m.status === 'awaiting_approval')) return cur;
          // For conflicting terminal rows, keep the full event observed since this GET began.
          // A later reload with no such conflict can edit or reopen the same ID.
          if (touch === 'row' && cur.status !== 'streaming' && cur.status !== 'awaiting_approval') return cur;
          // The host doesn't persist every text delta. Keep a longer live prefix without discarding
          // newly fetched metadata; a genuinely different snapshot is not an append-only prefix.
          if (m.status === 'streaming' && cur.status === 'streaming' && cur.content.length > m.content.length && cur.content.startsWith(m.content)) {
            return { ...m, content: cur.content };
          }
        }
        return m;
      });
      const liveOnly = (state.messages[action.id] || []).filter((m) => !fetchedIds.has(m.id));
      const merged = [...normalized, ...liveOnly].sort((x, y) => x.createdAt - y.createdAt);
      const { [action.id]: _loaded, ...loading } = state.loading;
      return { ...state, loading, messages: { ...state.messages, [action.id]: merged } };
    }
    case 'toast':
      return { ...state, toasts: [...state.toasts.slice(-2), action.toast] };
    case 'toast.dismiss':
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) };
    case 'approval.settled': {
      const { [action.id]: _done, ...settling } = state.settling;
      return { ...state, settling, approvals: state.approvals.filter((a) => a.id !== action.id) };
    }
    case 'event':
      return applyEvent(state, action.evt);
    default:
      return state;
  }
}
