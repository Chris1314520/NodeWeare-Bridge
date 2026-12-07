/**
 * Remote PC E2EE Peer Manager:
 * - Publishes ONLY explicitly shared local agents (`agent.catalog`) to paired remote PCs.
 * - Connects to remote PCs via E2EE pairing link (or 9-digit Device ID + 6-digit PIN lookup),
 *   pulls their shared agents into the local sidebar as `remote:<peerDeviceId>:<agentId>`,
 *   and streams remote turns (`chat.turn.request` -> `chat.turn.delta` -> `chat.turn.done`) over AES-256-GCM.
 */
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { BridgeClient } from '../bridge-client.mjs';
import { BridgeStore } from '../store.mjs';
import { parsePairingUrl } from '../crypto.mjs';
import { isStaleAction } from '../protocol.mjs';
import { createDeltaCoalescer } from '../util/coalesce.mjs';

const DELTA_FLUSH_MS = 60;
const MAX_REMOTE_REQUEST_JSON_BYTES = 40_000; // Leaves headroom for AES-GCM + base64url under 64 KiB wire cap.
// Shared room credentials are not per-device permissions, so remote callers never get write or shell access.
//   text providers    -> plain chat, as before
//   session providers -> Claude Code / Codex in an enforced READ-ONLY session confined to one folder the
//                        owner explicitly shared (see agents/policy.mjs `readOnly`)
export const TEXT_PROVIDERS = new Set(['simulator', 'ollama', 'openai-compat']);
export const READONLY_SESSION_PROVIDERS = new Set(['claude', 'codex']);
/** Whether a catalog entry from another computer is a kind we accept (no local folder info is sent). */
export const isRemoteCatalogProvider = (provider) => TEXT_PROVIDERS.has(provider) || READONLY_SESSION_PROVIDERS.has(provider);
/** Whether THIS computer may expose a local agent to paired devices. */
export const canShareRemoteAgent = (agent) =>
  TEXT_PROVIDERS.has(agent?.provider) || (READONLY_SESSION_PROVIDERS.has(agent?.provider) && Boolean(agent?.sharedFolder));
/** Text-only agents cannot touch the machine, so room-side (phone) approvals are acceptable for them. */
export const isTextOnlyAgent = (agent) => TEXT_PROVIDERS.has(agent?.provider);
export function boundedReply(value) {
  let text = String(value ?? '');
  if (Buffer.byteLength(JSON.stringify(text), 'utf8') <= 30_000) return text;
  while (Buffer.byteLength(JSON.stringify(text), 'utf8') > 29_000) text = text.slice(0, Math.floor(text.length / 2));
  return `${text}\n[Reply truncated to fit message size]`;
}

export function sanitizeIncomingMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const out = [];
  for (const m of messages.slice(-30)) {
    if (!m || typeof m !== 'object') return null;
    if (m.role !== 'user' && m.role !== 'assistant') return null;
    const content = String(m.content ?? '').slice(0, 16_000);
    const name = typeof m.name === 'string' ? m.name.slice(0, 64) : undefined;
    out.push(name ? { role: m.role, name, content } : { role: m.role, content });
  }
  return out;
}

export function fitTurnPayloadBudget(messages, systemPrompt = '', maxBytes = MAX_REMOTE_REQUEST_JSON_BYTES) {
  let cleanSystem = String(systemPrompt || '').slice(0, 4_000);
  const normalized = (Array.isArray(messages) ? messages : [])
    .slice(-24)
    .map((m) => ({
      role: m?.role === 'assistant' ? 'assistant' : 'user',
      ...(m?.name ? { name: String(m.name).slice(0, 64) } : {}),
      content: String(m?.content ?? ''),
    }));
  const kept = [];
  for (let i = normalized.length - 1; i >= 0; i--) {
    const candidate = [normalized[i], ...kept];
    const size = Buffer.byteLength(JSON.stringify({ messages: candidate, systemPrompt: cleanSystem }), 'utf8');
    if (size <= maxBytes) {
      kept.unshift(normalized[i]);
      continue;
    }
    if (kept.length === 0) {
      let content = normalized[i].content;
      while (
        content.length > 64 &&
        Buffer.byteLength(JSON.stringify({ messages: [{ ...normalized[i], content }], systemPrompt: cleanSystem }), 'utf8') >
          maxBytes
      ) {
        content = content.slice(0, Math.floor(content.length * 0.7));
      }
      kept.unshift({ ...normalized[i], content });
    }
    break;
  }
  return { messages: kept, systemPrompt: cleanSystem };
}

export class RemotePeerManager extends EventEmitter {
  constructor({ profile = null, getProfile = null, chatStore, getLocalAgents, runLocalAgentTurn, authorizeIncomingTurn = null, turnStore = null }) {
    super();
    this._getProfile = getProfile || (() => profile);
    this.chatStore = chatStore;
    this.getLocalAgents = getLocalAgents;
    this.runLocalAgentTurn = runLocalAgentTurn;
    this.authorizeIncomingTurn = authorizeIncomingTurn;
    this.turnStore = turnStore || new BridgeStore(':memory:');
    this.turnStore.cancelUnfinished('Host restarted; unfinished remote turn canceled');

    /** @type {BridgeClient | null} */
    this.hostClient = null;
    /** @type {Map<string, { client: BridgeClient, meta: object, agents: Array<object> }>} */
    this.outboundPeers = new Map();
    /** @type {Map<string, { onDelta: Function, resolve: Function, reject: Function, timer: any }>} */
    this.remoteTurnWaiters = new Map();
    /** Turns we are executing for others: turnId -> { controller, senderId } */
    this.incomingTurns = new Map();
    this.incomingOperations = new Set();
  }

  /** Always read live: the host replaces its profile object on every settings change. */
  get profile() {
    return this._getProfile();
  }

  /**
   * Starts listening on our OWN room so authorized remote PCs can see our explicitly shared local agents
   * and send E2EE chat turns to them.
   */
  async startHostRoom(relayWsUrl) {
    await this.stopHostRoom();
    const client = new BridgeClient({
      relayWsUrl,
      roomId: this.profile.roomId,
      keyB64: this.profile.keyB64,
      agentId: `host-${this.profile.deviceId}`,
      agentName: this.profile.hostName,
      role: 'host',
      tool: 'daemon',
      capabilities: ['host.catalog', 'chat.turn'],
    });
    this.hostClient = client;
    client.on('disconnected', () => {
      if (this.hostClient !== client) return;
      for (const turn of this.incomingTurns.values()) turn.controller.abort();
    });

    client.on('message', async (payload, envelope) => {
      if (this.hostClient !== client) return;
      try {
        if (payload.kind === 'sync.request') {
          await this.publishLocalCatalog(payload.requestId);
        } else if (payload.kind === 'chat.turn.request') {
          // Relay history is replayed on reconnect: never re-run an old request.
          if (!isStaleAction(payload, envelope)) {
            const operation = this._handleIncomingRemoteTurn(payload, envelope, client);
            this.incomingOperations.add(operation);
            try { await operation; } catch { /* incomplete records stay reserved */ } finally { this.incomingOperations.delete(operation); }
          }
        } else if (payload.kind === 'chat.turn.cancel') {
          const turn = this.incomingTurns.get(payload.turnId);
          if (turn && turn.senderId === envelope.senderId) turn.controller.abort();
        }
      } catch {
        // Never allow async EventEmitter rejections to crash the host process.
      }
    });

    await client.connect();
    await this.publishLocalCatalog();
    return client;
  }

  async stopHostRoom() {
    const client = this.hostClient;
    this.hostClient = null;
    for (const turn of this.incomingTurns.values()) turn.controller.abort();
    await Promise.allSettled([...this.incomingOperations]);
    if (client) await client.close();
  }

  async publishLocalCatalog(requestId) {
    if (!this.hostClient?.connected) return;
    const allLocal = await this.getLocalAgents();
    const shared = allLocal
      .filter((a) => canShareRemoteAgent(a) && a.sharedToRemote && a.authStatus === 'ready')
      .map((a) => ({
        id: a.id,
        handle: a.handle,
        name: a.name,
        provider: a.provider,
        model: a.model || null,
        capabilities: a.capabilities || [],
        ...(READONLY_SESSION_PROVIDERS.has(a.provider) ? { access: 'read-only' } : {}),
      }));
    await this.hostClient
      .sendEncrypted(
        {
          kind: 'agent.catalog',
          deviceId: this.profile.deviceId,
          hostName: this.profile.hostName,
          agents: shared,
          ...(typeof requestId === 'string' && requestId.length <= 80 ? { requestId } : {}),
        },
        { ephemeral: Boolean(requestId) },
      )
      .catch(() => {});
  }

  async _handleIncomingRemoteTurn(payload, envelope = {}, client = this.hostClient) {
    const { turnId, agentId } = payload;
    const cleanMessages = sanitizeIncomingMessages(payload.messages);
    const cleanSystemPrompt = typeof payload.systemPrompt === 'string' ? payload.systemPrompt.slice(0, 4_000) : '';
    if (!turnId || !agentId || !cleanMessages || !['mobile', 'agent'].includes(envelope.senderRole)) return;
    if (this.incomingTurns.has(turnId)) return;
    const send = (update) => client?.sendEncrypted({ kind: 'chat.turn.done', turnId, ...update }).catch(() => {});
    try {
      const { item, deduplicated } = this.turnStore.upsertItem({
        id: turnId,
        kind: 'task',
        senderId: envelope.senderId,
        targetPeer: agentId,
        title: 'Remote chat turn',
        payload: { digest: createHash('sha256').update(JSON.stringify([cleanMessages, cleanSystemPrompt])).digest('hex') },
      });
      if (deduplicated) {
        if (item.state === 'pending' || item.state === 'running') return;
        if (item.state === 'completed') return send({ ok: false, error: 'Remote turn already completed; no duplicate execution.' });
        return send({ ok: false, error: item.decisionNote || 'Remote turn already resolved.' });
      }
    } catch {
      return;
    }

    const controller = new AbortController();
    this.incomingTurns.set(turnId, { controller, senderId: envelope.senderId });
    // One E2EE frame per ~60 ms instead of one per token.
    const deltas = createDeltaCoalescer((delta) => {
      if (!controller.signal.aborted) client?.sendEncrypted({ kind: 'chat.turn.delta', turnId, delta: boundedReply(delta) }).catch(() => {});
    }, DELTA_FLUSH_MS);

    try {
      const allLocal = await this.getLocalAgents();
      const agent = allLocal.find((a) => a.id === agentId && canShareRemoteAgent(a) && a.sharedToRemote && a.authStatus === 'ready');
      if (!agent) throw new Error('Agent is not available for remote use.');
      if (controller.signal.aborted || this.hostClient !== client) throw new Error('Agent turn aborted by user.');
      if (typeof this.authorizeIncomingTurn === 'function') {
        // Inspect systemPrompt AND every incoming message so earlier turns or system prompts cannot bypass risk checks.
        const fullPrompt = [cleanSystemPrompt, ...cleanMessages.map((m) => m.content)].filter(Boolean).join('\n');
        const gate = await this.authorizeIncomingTurn({
          agent,
          messages: cleanMessages,
          prompt: fullPrompt,
          senderId: envelope.senderId,
          senderRole: envelope.senderRole,
          signal: controller.signal,
        });
        if (!gate?.approved) throw new Error(gate?.note ? `Blocked by host approval gate: ${gate.note}` : 'Blocked by host approval gate.');
      }
      if (controller.signal.aborted || this.hostClient !== client) throw new Error('Agent turn aborted by user.');
      this.turnStore.resolveItem(turnId, { state: 'running' });
      const fullText = await this.runLocalAgentTurn({
        agent,
        messages: cleanMessages,
        systemPrompt: cleanSystemPrompt,
        signal: controller.signal,
        onDelta: (delta) => deltas.push(delta),
      });
      deltas.flush();
      if (controller.signal.aborted) throw new Error('Agent turn aborted by user.');
      try {
        this.turnStore.resolveItem(turnId, { state: 'completed' });
      } catch { /* already terminal from concurrent reset */ }
      await send({ ok: true, content: boundedReply(fullText) });
    } catch (err) {
      deltas.flush();
      const note = controller.signal.aborted ? 'Agent turn aborted by user.' : boundedReply(err?.message || String(err));
      try {
        this.turnStore.resolveItem(turnId, { state: controller.signal.aborted ? 'canceled' : 'failed', decisionNote: note });
      } catch { /* already terminal from concurrent reset */ }
      await send({ ok: false, error: note });
    } finally {
      this.incomingTurns.delete(turnId);
    }
  }

  /**
   * Connects to a remote PC using either a direct E2EE pairing link (`https://.../app.html#room=...&key=...`)
   * or explicit `{ relayWsUrl, roomId, keyB64, peerDeviceId, hostName }`.
   */
  async connectRemotePeer({
    pairingUrl = null,
    relayWsUrl = null,
    roomId = null,
    keyB64 = null,
    peerDeviceId = null,
    hostName = null,
    persist = true,
    initialAgents = [],
    waitForConnect = true,
  }) {
    let targetRelay = relayWsUrl;
    let targetRoom = roomId;
    let targetKey = keyB64;

    if (pairingUrl) {
      const parsed = parsePairingUrl(pairingUrl);
      const u = new URL(pairingUrl);
      const wsProto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      targetRelay = parsed.relayWsUrl || `${wsProto}//${u.host}`;
      targetRoom = parsed.roomId;
      targetKey = parsed.keyB64;
    }
    if (!targetRelay || !targetRoom || !targetKey) {
      throw new Error('Provide a valid pairing URL or relayWsUrl + roomId + keyB64.');
    }

    const peerId = peerDeviceId || `peer-${targetRoom.slice(3, 11)}`;
    if (this.outboundPeers.has(peerId)) {
      await this.disconnectRemotePeer(peerId);
    }

    const client = new BridgeClient({
      relayWsUrl: targetRelay,
      roomId: targetRoom,
      keyB64: targetKey,
      agentId: `client-${this.profile.deviceId}`,
      agentName: this.profile.hostName,
      role: 'agent',
      tool: 'remote-puller',
      capabilities: ['remote.pull'],
    });

    const entry = {
      client,
      meta: {
        peerDeviceId: peerId,
        hostName: hostName || `Remote (${peerId})`,
        relayWsUrl: targetRelay,
        roomId: targetRoom,
        keyB64: targetKey,
        persist,
      },
      agents: Array.isArray(initialAgents) ? initialAgents : [],
    };
    this.outboundPeers.set(peerId, entry);
    client.on('connected', () => {
      this.emit('peers_changed');
    });
    client.on('disconnected', () => {
      for (const w of [...this.remoteTurnWaiters.values()]) {
        if (w.client === client) w.reject(new Error('Remote PC disconnected.'));
      }
      this.emit('peers_changed');
    });

    client.on('message', (payload) => {
      if (payload.kind === 'agent.catalog') {
        entry.meta.hostName = String(payload.hostName || entry.meta.hostName).slice(0, 128);
        const catalogDeviceId = String(payload.deviceId || peerId).slice(0, 64);
        entry.agents = (Array.isArray(payload.agents) ? payload.agents : [])
          .filter((a) => a && typeof a.id === 'string' && isRemoteCatalogProvider(a.provider))
          .slice(0, 64)
          .map((a) => {
            const cleanId = a.id.slice(0, 64);
            const cleanHandle = String(a.handle || cleanId).slice(0, 64);
            const cleanName = String(a.name || cleanId).slice(0, 96);
            return {
              ref: `remote:${peerId}:${cleanId}`,
              id: cleanId,
              handle: `${cleanHandle}-${peerId.slice(-3)}`,
              name: `${cleanName} (${entry.meta.hostName})`,
              shortName: cleanName,
              provider: a.provider,
              model: typeof a.model === 'string' ? a.model.slice(0, 96) : null,
              origin: 'remote',
              peerDeviceId: peerId,
              remoteDeviceId: catalogDeviceId,
              hostName: entry.meta.hostName,
              authStatus: 'ready',
              capabilities: Array.isArray(a.capabilities) ? a.capabilities.slice(0, 16).map((c) => String(c).slice(0, 48)) : [],
              ...(READONLY_SESSION_PROVIDERS.has(a.provider) ? { access: 'read-only' } : {}),
            };
          });
        if (entry.meta.persist) {
          this.chatStore.upsertRemotePeer({
            peerDeviceId: peerId,
            hostName: entry.meta.hostName,
            relayWsUrl: targetRelay,
            roomId: targetRoom,
            keyB64: targetKey,
            agents: entry.agents,
          });
        }
        this.emit('peers_changed');
      } else if (payload.kind === 'chat.turn.delta') {
        const w = this.remoteTurnWaiters.get(payload.turnId);
        if (w?.client === client && payload.delta) w.onDelta(payload.delta);
      } else if (payload.kind === 'chat.turn.done') {
        const w = this.remoteTurnWaiters.get(payload.turnId);
        if (w?.client === client) {
          if (payload.ok) w.resolve(payload.content || '');
          else w.reject(new Error(payload.error || 'Remote agent failed.'));
        }
      }
    });

    if (waitForConnect) {
      await client.connect();
    } else {
      client.connect().catch(() => {});
    }

    if (persist) {
      this.chatStore.upsertRemotePeer({
        peerDeviceId: peerId,
        hostName: entry.meta.hostName,
        relayWsUrl: targetRelay,
        roomId: targetRoom,
        keyB64: targetKey,
        agents: entry.agents,
      });
    }
    this.emit('peers_changed');
    return entry.meta;
  }

  /** Reconnect persisted remote PCs after a host restart (non-blocking so offline peers don't delay startup). */
  restoreSavedPeers() {
    if (!this.chatStore?.listRemotePeers) return;
    for (const saved of this.chatStore.listRemotePeers()) {
      if (!saved.relayWsUrl || !saved.roomId || !saved.keyB64) continue;
      if (saved.peerDeviceId === '774-209-881') continue; // never resurrect ephemeral demo peer
      this.connectRemotePeer({
        relayWsUrl: saved.relayWsUrl,
        roomId: saved.roomId,
        keyB64: saved.keyB64,
        peerDeviceId: saved.peerDeviceId,
        hostName: saved.hostName,
        initialAgents: saved.agents || [],
        persist: true,
        waitForConnect: false,
      }).catch(() => {});
    }
  }

  async disconnectRemotePeer(peerDeviceId) {
    const entry = this.outboundPeers.get(peerDeviceId);
    if (entry) {
      for (const w of [...this.remoteTurnWaiters.values()]) {
        if (w.client === entry.client) w.reject(new Error('Remote PC disconnected.'));
      }
      await entry.client.close();
      this.outboundPeers.delete(peerDeviceId);
    }
    this.chatStore.deleteRemotePeer(peerDeviceId);
    this.emit('peers_changed');
  }

  listPulledRemoteAgents() {
    const out = [];
    for (const [, entry] of this.outboundPeers) {
      out.push(...entry.agents);
    }
    return out;
  }

  listConnectedRemotePeers() {
    return Array.from(this.outboundPeers.values()).map((e) => ({
      peerDeviceId: e.meta.peerDeviceId,
      hostName: e.meta.hostName,
      roomId: e.meta.roomId,
      connected: e.client.connected,
      agentCount: e.agents.length,
      agents: e.agents,
    }));
  }

  async runRemoteAgentTurn({
    peerDeviceId,
    agentId,
    messages,
    systemPrompt = '',
    onDelta = () => {},
    signal = null,
    timeoutMs = 300_000,
  }) {
    const entry = this.outboundPeers.get(peerDeviceId);
    if (!entry || !entry.client.connected) {
      throw new Error(`Remote PC "${peerDeviceId}" is offline.`);
    }
    if (signal?.aborted) throw new Error('Agent turn aborted by user.');
    const turnId = crypto.randomUUID();
    const cancelRemote = () => entry.client.sendEncrypted({ kind: 'chat.turn.cancel', turnId }).catch(() => {});

    return new Promise((resolveTurn, rejectTurn) => {
      let timer = null;
      const settle = () => {
        clearTimeout(timer);
        this.remoteTurnWaiters.delete(turnId);
        signal?.removeEventListener('abort', onAbort);
      };
      const fail = (err) => {
        settle();
        rejectTurn(err);
      };
      const onAbort = () => {
        cancelRemote();
        fail(new Error('Agent turn aborted by user.'));
      };
      timer = setTimeout(() => {
        cancelRemote();
        fail(new Error(`Remote agent "${agentId}" timed out after ${Math.round(timeoutMs / 1000)}s.`));
      }, timeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });

      this.remoteTurnWaiters.set(turnId, {
        client: entry.client,
        onDelta,
        resolve: (text) => {
          settle();
          resolveTurn(text);
        },
        reject: fail,
      });
      const budgeted = fitTurnPayloadBudget(messages, systemPrompt);
      entry.client
        .sendEncrypted({ kind: 'chat.turn.request', turnId, agentId, messages: budgeted.messages, systemPrompt: budgeted.systemPrompt })
        .catch(fail);
    });
  }

  async close() {
    for (const [, w] of [...this.remoteTurnWaiters]) {
      w.reject(new Error('RemotePeerManager shut down.'));
    }
    this.remoteTurnWaiters.clear();
    await this.stopHostRoom();
    for (const [, entry] of this.outboundPeers) {
      await entry.client.close();
    }
    this.outboundPeers.clear();
    this.turnStore.close();
  }
}
