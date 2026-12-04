/**
 * Remote PC E2EE Peer Manager:
 * - Publishes ONLY explicitly shared local agents (`agent.catalog`) to paired remote PCs.
 * - Connects to remote PCs via E2EE pairing link (or 9-digit Device ID + 6-digit PIN lookup),
 *   pulls their shared agents into the local sidebar as `remote:<peerDeviceId>:<agentId>`,
 *   and streams remote turns (`chat.turn.request` -> `chat.turn.delta` -> `chat.turn.done`) over AES-256-GCM.
 */
import { EventEmitter } from 'node:events';
import { BridgeClient } from '../bridge-client.mjs';
import { parsePairingUrl } from '../crypto.mjs';

export class RemotePeerManager extends EventEmitter {
  constructor({ profile, chatStore, getLocalAgents, runLocalAgentTurn, authorizeIncomingTurn = null }) {
    super();
    this.profile = profile;
    this.chatStore = chatStore;
    this.getLocalAgents = getLocalAgents;
    this.runLocalAgentTurn = runLocalAgentTurn;
    this.authorizeIncomingTurn = authorizeIncomingTurn;

    /** @type {BridgeClient | null} */
    this.hostClient = null;
    /** @type {Map<string, { client: BridgeClient, meta: object, agents: Array<object> }>} */
    this.outboundPeers = new Map();
    /** @type {Map<string, { onDelta: Function, resolve: Function, reject: Function, timer: any }>} */
    this.remoteTurnWaiters = new Map();
  }

  /**
   * Starts listening on our OWN room so authorized remote PCs can see our explicitly shared local agents
   * and send E2EE chat turns to them.
   */
  async startHostRoom(relayWsUrl) {
    if (this.hostClient) await this.hostClient.close();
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

    client.on('message', async (payload, envelope) => {
      if (payload.kind === 'sync.request') {
        await this.publishLocalCatalog();
      } else if (payload.kind === 'chat.turn.request') {
        await this._handleIncomingRemoteTurn(payload, envelope);
      }
    });

    await client.connect();
    await this.publishLocalCatalog();
    return client;
  }

  async publishLocalCatalog() {
    if (!this.hostClient?.connected) return;
    const allLocal = await this.getLocalAgents();
    const shared = allLocal
      .filter((a) => a.sharedToRemote && a.authStatus === 'ready')
      .map((a) => ({
        id: a.id,
        handle: a.handle,
        name: a.name,
        provider: a.provider,
        model: a.model || null,
        capabilities: a.capabilities || [],
      }));
    await this.hostClient.sendEncrypted({
      kind: 'agent.catalog',
      deviceId: this.profile.deviceId,
      hostName: this.profile.hostName,
      agents: shared,
    });
  }

  async _handleIncomingRemoteTurn(payload, envelope = {}) {
    const { turnId, agentId, messages, systemPrompt } = payload;
    if (!turnId || !agentId || !Array.isArray(messages)) return;
    const allLocal = await this.getLocalAgents();
    const agent = allLocal.find((a) => a.id === agentId && a.sharedToRemote && a.authStatus === 'ready');
    if (!agent) {
      await this.hostClient.sendEncrypted({
        kind: 'chat.turn.done',
        turnId,
        ok: false,
        error: `Agent "${agentId}" is not shared or not ready on ${this.profile.hostName}.`,
      });
      return;
    }

    if (typeof this.authorizeIncomingTurn === 'function') {
      const latestPrompt = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      const gate = await this.authorizeIncomingTurn({
        agent,
        messages,
        prompt: String(latestPrompt),
        senderId: envelope.senderId || 'remote-peer',
        senderRole: envelope.senderRole || 'agent',
      });
      if (!gate?.approved) {
        await this.hostClient
          ?.sendEncrypted({
            kind: 'chat.turn.done',
            turnId,
            ok: false,
            error: gate?.note
              ? `Blocked by ${this.profile.hostName} approval gate: ${gate.note}`
              : `Blocked by ${this.profile.hostName} approval gate.`,
          })
          .catch(() => {});
        return;
      }
    }

    try {
      const fullText = await this.runLocalAgentTurn({
        agent,
        messages,
        systemPrompt: systemPrompt || '',
        onDelta: (delta) => {
          this.hostClient
            ?.sendEncrypted({ kind: 'chat.turn.delta', turnId, delta })
            .catch(() => {});
        },
      });
      await this.hostClient
        ?.sendEncrypted({
          kind: 'chat.turn.done',
          turnId,
          ok: true,
          content: fullText,
        })
        .catch(() => {});
    } catch (err) {
      await this.hostClient
        ?.sendEncrypted({
          kind: 'chat.turn.done',
          turnId,
          ok: false,
          error: err?.message || String(err),
        })
        .catch(() => {});
    }
  }

  /**
   * Connects to a remote PC using either a direct E2EE pairing link (`https://.../app.html#room=...&key=...`)
   * or explicit `{ relayWsUrl, roomId, keyB64, peerDeviceId, hostName }`.
   */
  async connectRemotePeer({ pairingUrl = null, relayWsUrl = null, roomId = null, keyB64 = null, peerDeviceId = null, hostName = null }) {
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
      },
      agents: [],
    };
    this.outboundPeers.set(peerId, entry);

    client.on('message', (payload) => {
      if (payload.kind === 'agent.catalog') {
        entry.meta.hostName = payload.hostName || entry.meta.hostName;
        const catalogDeviceId = payload.deviceId || peerId;
        entry.agents = (payload.agents || []).map((a) => ({
          ref: `remote:${peerId}:${a.id}`,
          id: a.id,
          handle: `${a.handle}-${peerId.slice(-3)}`,
          name: `${a.name} (${entry.meta.hostName})`,
          shortName: a.name,
          provider: a.provider,
          model: a.model || null,
          origin: 'remote',
          peerDeviceId: peerId,
          remoteDeviceId: catalogDeviceId,
          hostName: entry.meta.hostName,
          authStatus: 'ready',
          capabilities: a.capabilities || [],
        }));
        this.chatStore.upsertRemotePeer({
          peerDeviceId: peerId,
          hostName: entry.meta.hostName,
          relayWsUrl: targetRelay,
          roomId: targetRoom,
          keyB64: targetKey,
          agents: entry.agents,
        });
        this.emit('peers_changed');
      } else if (payload.kind === 'chat.turn.delta') {
        const w = this.remoteTurnWaiters.get(payload.turnId);
        if (w && payload.delta) w.onDelta(payload.delta);
      } else if (payload.kind === 'chat.turn.done') {
        const w = this.remoteTurnWaiters.get(payload.turnId);
        if (w) {
          clearTimeout(w.timer);
          this.remoteTurnWaiters.delete(payload.turnId);
          if (payload.ok) w.resolve(payload.content || '');
          else w.reject(new Error(payload.error || 'Remote agent failed.'));
        }
      }
    });

    await client.connect();
    await client.sendEncrypted({ kind: 'sync.request' });

    this.chatStore.upsertRemotePeer({
      peerDeviceId: peerId,
      hostName: entry.meta.hostName,
      relayWsUrl: targetRelay,
      roomId: targetRoom,
      keyB64: targetKey,
      agents: entry.agents,
    });
    this.emit('peers_changed');
    return entry.meta;
  }

  async disconnectRemotePeer(peerDeviceId) {
    const entry = this.outboundPeers.get(peerDeviceId);
    if (entry) {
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

  async runRemoteAgentTurn({ peerDeviceId, agentId, messages, systemPrompt = '', onDelta = () => {}, timeoutMs = 120_000 }) {
    const entry = this.outboundPeers.get(peerDeviceId);
    if (!entry || !entry.client.connected) {
      throw new Error(`Remote PC "${peerDeviceId}" is offline.`);
    }
    const turnId = crypto.randomUUID();
    return new Promise(async (resolveTurn, rejectTurn) => {
      const timer = setTimeout(() => {
        this.remoteTurnWaiters.delete(turnId);
        rejectTurn(new Error(`Remote agent "${agentId}" timed out after ${Math.round(timeoutMs / 1000)}s.`));
      }, timeoutMs);
      this.remoteTurnWaiters.set(turnId, { onDelta, resolve: resolveTurn, reject: rejectTurn, timer });
      try {
        await entry.client.sendEncrypted({
          kind: 'chat.turn.request',
          turnId,
          agentId,
          messages,
          systemPrompt,
        });
      } catch (err) {
        clearTimeout(timer);
        this.remoteTurnWaiters.delete(turnId);
        rejectTurn(err);
      }
    });
  }

  async close() {
    for (const [, w] of this.remoteTurnWaiters) {
      clearTimeout(w.timer);
      w.reject(new Error('RemotePeerManager shut down.'));
    }
    this.remoteTurnWaiters.clear();
    for (const [, entry] of this.outboundPeers) {
      await entry.client.close();
    }
    this.outboundPeers.clear();
    if (this.hostClient) {
      await this.hostClient.close();
      this.hostClient = null;
    }
  }
}
