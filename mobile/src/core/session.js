/**
 * The phone's single reactive session: pairing, the E2EE relay connection, redline approvals,
 * the host's shared agents, and per-agent chat threads. Views read `session` and call actions;
 * they never touch sockets or crypto.
 *
 * Protocol (all AES-256-GCM, see core/crypto.js):
 *   phone -> host : presence, sync.request, approval.decision, away.mode, chat.turn.request, chat.turn.cancel
 *   host  -> phone: agent.catalog, sync.snapshot, approval.request, approval.decision, away.mode,
 *                   task.update, chat.turn.delta, chat.turn.done
 */
import { reactive } from 'vue';
import { createCipher } from './crypto.js';
import { createRelaySocket } from './socket.js';
import { clearPairing, loadPairing, parsePairingLink, savePairing } from './pairing.js';
import { uuidv4 } from './random.js';
import { startDemo, stopDemo } from './demo.js';
import { t } from './i18n.js';

const MAX_THREAD = 60;
const SEEN_CAP = 1500;

function deviceIdentity() {
  let id = uni.getStorageSync('nw_mobile_id');
  if (!id) {
    id = `mobile-${uuidv4().slice(0, 8)}`;
    uni.setStorageSync('nw_mobile_id', id);
  }
  return id;
}

export const session = reactive({
  pair: null, // { roomId, relayWsUrl, origin, fingerprint }
  conn: 'idle', // idle | connecting | live
  demo: false,
  hostName: '',
  deviceId: '',
  awayMode: false,
  agents: [], // [{ id, key, name, provider, model, capabilities }]
  items: {}, // approval / task id -> item
  threads: {}, // agentId -> [{ id, role: 'me'|'agent', text, status, ts }]
  turns: {}, // turnId -> { agentId, msgId }
  lastNewApprovalAt: 0,
  lastSyncAt: 0,
});

const me = { id: deviceIdentity(), role: 'mobile' };
let cipher = null;
let socket = null;
let keyB64 = null;
const seen = new Set();
let saveTimer = null;

// ---------------------------------------------------------------- persistence
function threadsKey() {
  return session.pair ? `nw_threads_${session.pair.roomId}` : null;
}
function persistThreads() {
  const key = threadsKey();
  if (!key || session.demo) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const slim = {};
    for (const [agentId, list] of Object.entries(session.threads)) {
      slim[agentId] = list.filter((m) => m.status !== 'streaming').slice(-MAX_THREAD);
    }
    uni.setStorageSync(key, slim);
  }, 400);
}

// ---------------------------------------------------------------- transport
function send(payload) {
  if (session.demo || !socket || !cipher || session.conn !== 'live') return false;
  try {
    const envelope = cipher.encrypt({ senderId: me.id, senderRole: me.role, payload });
    seen.add(envelope.msgId);
    return socket.send(envelope);
  } catch { return false; }
}

function remember(msgId) {
  if (seen.has(msgId)) return false;
  seen.add(msgId);
  if (seen.size > SEEN_CAP) seen.delete(seen.values().next().value);
  return true;
}

function onFrame(envelope) {
  if (!remember(envelope.msgId)) return;
  let payload;
  try {
    payload = cipher.decrypt(envelope);
  } catch {
    return; // wrong key or tampered: drop silently
  }
  handle(payload, envelope);
}

function onOpen() {
  send({
    kind: 'presence',
    peer: { agentId: me.id, agentName: 'NodeWeare Mobile', role: 'mobile', tool: 'uni-app', capabilities: ['approval.operator', 'chat'], lastSeen: Date.now() },
  });
  send({ kind: 'sync.request' });
}

// ---------------------------------------------------------------- inbound
function upsertItem(item) {
  const prev = session.items[item.id];
  session.items[item.id] = { ...(prev || {}), ...item };
  return !prev;
}

function patchAgentMessage(turnId, patch) {
  const turn = session.turns[turnId];
  if (!turn) return null;
  const list = session.threads[turn.agentId] || [];
  const msg = list.find((m) => m.id === turn.msgId);
  if (msg) Object.assign(msg, typeof patch === 'function' ? patch(msg) : patch);
  return msg;
}

export function handle(payload, envelope = {}) {
  switch (payload.kind) {
    case 'agent.catalog':
      session.hostName = payload.hostName || session.hostName;
      session.deviceId = payload.deviceId || session.deviceId;
      session.agents = (payload.agents || []).map((a) => ({ ...a, key: a.id }));
      break;
    case 'sync.snapshot':
      if (!session.demo && envelope.senderRole !== 'host') break;
      session.lastSyncAt = Date.now();
      for (const item of payload.items || []) upsertItem(item);
      if (typeof payload.awayMode === 'boolean') session.awayMode = payload.awayMode;
      break;
    case 'approval.request':
      if (payload.item && payload.item.id) {
        const isNew = upsertItem(payload.item);
        if (isNew && payload.item.state === 'pending') {
          session.lastNewApprovalAt = Date.now();
          try {
            payload.item.riskLevel === 'CRITICAL' ? uni.vibrateLong({}) : uni.vibrateShort({});
          } catch {
            // no vibration motor / permission
          }
        }
      }
      break;
    case 'approval.decision':
      if (envelope.senderRole === 'host' && session.items[payload.taskId]) {
        upsertItem({ id: payload.taskId, state: payload.state, decisionNote: payload.decisionNote ?? null, updatedAt: Date.now() });
      }
      break;
    case 'task.update':
      if (session.items[payload.taskId]) {
        upsertItem({ id: payload.taskId, state: payload.state, result: payload.result ?? null, decisionNote: payload.decisionNote ?? null, updatedAt: Date.now() });
      }
      break;
    case 'away.mode':
      if (envelope.senderRole === 'host') session.awayMode = Boolean(payload.enabled);
      break;
    case 'chat.turn.delta':
      patchAgentMessage(payload.turnId, (m) => ({ text: m.text + (payload.delta || '') }));
      break;
    case 'chat.turn.done': {
      const msg = patchAgentMessage(payload.turnId, (m) => {
        if (payload.ok) return { text: payload.content || m.text, status: 'done' };
        const aborted = /aborted/i.test(payload.error || '');
        return { status: aborted ? 'stopped' : 'error', text: aborted ? m.text : payload.error || 'Agent failed' };
      });
      delete session.turns[payload.turnId];
      if (msg) persistThreads();
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------- lifecycle
function connect() {
  if (socket) socket.close();
  if (saveTimer) clearTimeout(saveTimer);
  seen.clear();
  const pair = loadPairing();
  if (!pair) return;
  keyB64 = pair.keyB64;
  cipher = createCipher({ roomId: pair.roomId, keyB64 });
  session.pair = { roomId: pair.roomId, relayWsUrl: pair.relayWsUrl, origin: pair.origin, fingerprint: pair.fingerprint };
  session.lastSyncAt = 0;
  session.turns = {};
  session.threads = uni.getStorageSync(`nw_threads_${pair.roomId}`) || {};
  socket = createRelaySocket({
    url: `${pair.relayWsUrl.replace(/\/+$/, '')}/ws/${pair.roomId}`,
    onOpen,
    onFrame,
    onState: (s) => (session.conn = s),
  });
}

export const actions = {
  /** Called once from App.vue. Picks up an H5 pairing fragment if the page was opened from a QR code. */
  boot({ demo = false } = {}) {
    const link = typeof window !== 'undefined' ? window.__NW_PAIR_LINK__ : null;
    if (link) {
      try {
        savePairing(parsePairingLink(link));
      } catch {
        // malformed fragment: fall through to whatever was stored
      }
    }
    if (demo && !loadPairing()) return actions.enterDemo();
    connect();
  },

  /** @returns {boolean} whether the link was valid */
  pair(link) {
    let parsed;
    try {
      parsed = parsePairingLink(link);
    } catch {
      return false;
    }
    if (session.demo) actions.exitDemo();
    savePairing(parsed);
    session.items = {};
    session.agents = [];
    connect();
    return true;
  },

  unpair() {
    if (socket) socket.close();
    socket = null;
    cipher = null;
    keyB64 = null;
    if (session.pair) uni.removeStorageSync(`nw_threads_${session.pair.roomId}`);
    clearPairing();
    if (saveTimer) clearTimeout(saveTimer);
    Object.assign(session, { pair: null, conn: 'idle', hostName: '', deviceId: '', agents: [], items: {}, threads: {}, turns: {}, awayMode: false, lastSyncAt: 0 });
  },

  /** App returned to the foreground: reconnect now instead of waiting for backoff. */
  resume() {
    if (socket && session.conn !== 'live') socket.kick();
    else if (session.conn === 'live') send({ kind: 'sync.request' });
  },

  reconnect() {
    if (socket) socket.kick();
    else connect();
  },
  refresh() {
    return session.demo || send({ kind: 'sync.request' });
  },

  decide(id, approved, note = '') {
    const item = session.items[id];
    if (!item || item.state !== 'pending') return false;
    if (!session.demo && approved && item.payload?.desktopOnly) return false;
    const state = approved ? 'approved' : 'rejected';
    if (session.demo) {
      upsertItem({ id, state, decisionNote: note || null, updatedAt: Date.now() });
      return true;
    }
    const sent = send({ kind: 'approval.decision', taskId: id, state, decisionNote: note || null, decidedBy: me.id, ts: Date.now() });
    if (sent) setTimeout(() => actions.refresh(), 800);
    return sent;
  },

  setAway(enabled) {
    if (session.demo) { session.awayMode = enabled; return true; }
    if (!enabled) return false;
    const sent = send({ kind: 'away.mode', enabled: true, ts: Date.now() });
    if (sent) setTimeout(() => actions.refresh(), 800);
    return sent;
  },

  /** Starts an E2EE chat turn with a shared agent; replies stream into the thread. */
  chat(agentId, text) {
    const content = String(text || '').trim();
    if (!content || (!session.demo && session.conn !== 'live')) return false;
    const list = session.threads[agentId] || (session.threads[agentId] = []);
    if (list.some((m) => m.status === 'streaming')) return false;
    const history = list
      .filter((m) => m.status === 'done' && m.text)
      .slice(-12)
      .map((m) => ({ role: m.role === 'me' ? 'user' : 'assistant', name: m.role === 'me' ? 'Phone' : undefined, content: m.text }));
    history.push({ role: 'user', name: 'Phone', content });

    const turnId = uuidv4();
    const agentMsg = { id: uuidv4(), role: 'agent', text: '', status: 'streaming', ts: Date.now() };
    list.push({ id: uuidv4(), role: 'me', text: content, status: 'done', ts: Date.now() }, agentMsg);
    session.turns[turnId] = { agentId, msgId: agentMsg.id };

    if (session.demo) {
      startDemo(turnId, agentId, content, handle);
      return true;
    }
    const ok = send({ kind: 'chat.turn.request', turnId, agentId, messages: history, systemPrompt: 'The user is on their phone. Keep replies short and scannable.' });
    if (!ok) handle({ kind: 'chat.turn.done', turnId, ok: false, error: 'Not connected to your computer.' });
    persistThreads();
    return true;
  },

  stopChat(agentId) {
    for (const [turnId, turn] of Object.entries(session.turns)) {
      if (turn.agentId !== agentId) continue;
      if (session.demo) stopDemo(turnId, handle);
      else {
        if (!send({ kind: 'chat.turn.cancel', turnId })) {
          uni.showToast({ title: t('notConnected'), icon: 'none' });
          continue;
        }
        // Never label a task stopped until the host confirms.
        setTimeout(() => {
          if (session.turns[turnId]) uni.showToast({ title: t('cancelUnconfirmed'), icon: 'none' });
        }, 4000);
      }
    }
  },

  clearChat(agentId) {
    if ((session.threads[agentId] || []).some((m) => m.status === 'streaming')) return false;
    session.threads[agentId] = [];
    persistThreads();
    return true;
  },

  enterDemo() {
    if (socket) socket.close();
    socket = null;
    Object.assign(session, { demo: true, conn: 'live', pair: null, threads: {}, turns: {}, items: {} });
    startDemo(null, null, null, handle);
  },

  exitDemo() {
    stopDemo(null, handle);
    Object.assign(session, { demo: false, conn: 'idle', hostName: '', deviceId: '', agents: [], items: {}, threads: {}, turns: {} });
    connect();
  },
};

export function pendingApprovals() {
  return Object.values(session.items)
    .filter((i) => i.kind === 'approval' && i.state === 'pending')
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export function handledItems(limit = 20) {
  return Object.values(session.items)
    .filter((i) => !(i.kind === 'approval' && i.state === 'pending'))
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
    .slice(0, limit);
}
