/**
 * Reusable E2EE Bridge Client for AI Agents, Hooks, CLI tools, and Demos.
 * Connects over WebSocket to either the Local Relay or Cloudflare Workers Cloud Relay,
 * encrypts every payload end-to-end with AES-256-GCM, and maintains a local SQLite ledger.
 */
import os from 'node:os';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { encryptEnvelope, decryptEnvelope } from './crypto.mjs';
import { validateDecryptedPayload, assertUuidV4, EPHEMERAL_KINDS, ACTION_KINDS } from './protocol.mjs';
import { classifyRisk } from './risk.mjs';
import { BridgeStore } from './store.mjs';
import { sendRedactedPushAlert } from './notify.mjs';

export class BridgeClient extends EventEmitter {
  constructor({
    relayWsUrl,
    roomId,
    keyB64,
    agentId,
    agentName = agentId,
    role = 'agent',
    tool = 'mcp',
    capabilities = ['task.review', 'approval.gate'],
    dbPath = ':memory:',
    autoReconnect = true,
    notifyUrl = process.env.NWB_NOTIFY_URL || '',
    onAwayModeChange = null,
  }) {
    super();
    this.relayWsUrl = relayWsUrl.replace(/\/+$/, '');
    this.roomId = roomId;
    this.keyB64 = keyB64;
    this.agentId = agentId;
    this.agentName = agentName;
    this.role = role;
    this.tool = tool;
    this.capabilities = capabilities;
    this.store = new BridgeStore(dbPath);
    this.autoReconnect = autoReconnect;
    this.notifyUrl = notifyUrl;
    this.onAwayModeChange = onAwayModeChange;

    /** @type {WebSocket | null} */
    this.ws = null;
    this.connected = false;
    this.closed = false;
    this.awayMode = Boolean(this.store.getSetting('awayMode', false));
    /** @type {Map<string, object>} */
    this.peers = new Map();
    /** @type {Map<string, {resolve: Function, reject: Function, timer: any}>} */
    this.waiters = new Map();
    this._seenMsgIds = new Set();
    this._presenceTimer = null;
    this._reconnectTimer = null;
    this._reconnectAttempt = 0;
  }

  connect() {
    if (this.closed) return Promise.reject(new Error('BridgeClient is closed.'));
    return new Promise((resolveConnect, rejectConnect) => {
      const wsUrl = `${this.relayWsUrl}/ws/${this.roomId}`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let firstOpenSettled = false;

      ws.on('open', async () => {
        try {
          this.connected = true;
          this._reconnectAttempt = 0;
          await this.announcePresence();
          if (this.closed || this.ws !== ws) return;
          await this.sendEncrypted({ kind: 'sync.request' });
          if (this.closed || this.ws !== ws) return;

          if (this._presenceTimer) clearInterval(this._presenceTimer);
          // Lightweight unencrypted ping keeps NAT/WebSocket alive with $0 Cloudflare DO wakeup cost.
          this._presenceTimer = setInterval(() => {
            if (this.connected && this.ws?.readyState === WebSocket.OPEN) {
              this.ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25_000);
          this._presenceTimer.unref();

          this.emit('connected');
          if (!firstOpenSettled) {
            firstOpenSettled = true;
            resolveConnect();
          }
        } catch (err) {
          if (!firstOpenSettled) {
            firstOpenSettled = true;
            rejectConnect(err);
          }
        }
      });

      ws.on('message', (data) => {
        this._handleRawMessage(data).catch((err) => this.emit('error_frame', err));
      });

      ws.on('close', () => {
        if (this._presenceTimer) {
          clearInterval(this._presenceTimer);
          this._presenceTimer = null;
        }
        const wasConnected = this.connected;
        this.connected = false;
        if (wasConnected) this.emit('disconnected');
        if (!this.closed && this.autoReconnect) {
          const delay = Math.min(10_000, 500 * 2 ** this._reconnectAttempt++);
          this._reconnectTimer = setTimeout(() => {
            this.connect().catch(() => {});
          }, delay);
          this._reconnectTimer.unref();
        }
      });

      ws.on('error', (err) => {
        if (!firstOpenSettled) {
          firstOpenSettled = true;
          rejectConnect(err);
        }
      });
    });
  }

  async close() {
    this.closed = true;
    this.autoReconnect = false;
    if (this._presenceTimer) clearInterval(this._presenceTimer);
    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    for (const [, waiter] of this.waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('BridgeClient closed while waiting for response.'));
    }
    this.waiters.clear();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
    this.store.close();
  }

  _rememberMsgId(msgId) {
    this._seenMsgIds.add(msgId);
    if (this._seenMsgIds.size > 2000) {
      const first = this._seenMsgIds.values().next().value;
      this._seenMsgIds.delete(first);
    }
  }

  async sendEncrypted(payload, { ephemeral = false } = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('BridgeClient is not connected to relay.');
    }
    // Action payloads carry an authenticated send time so hosts can refuse stale replays.
    const body = ACTION_KINDS.has(payload?.kind) && !payload.sentAt ? { ...payload, sentAt: Date.now() } : payload;
    const envelope = await encryptEnvelope({
      roomId: this.roomId,
      senderId: this.agentId,
      senderRole: this.role,
      payload: body,
      keyB64: this.keyB64,
    });
    if (ephemeral || EPHEMERAL_KINDS.has(payload?.kind)) envelope.eph = 1;
    this._rememberMsgId(envelope.msgId);
    this.ws.send(JSON.stringify(envelope));
    return envelope;
  }

  async announcePresence() {
    const info = {
      agentId: this.agentId,
      agentName: this.agentName,
      role: this.role,
      tool: this.tool,
      host: os.hostname(),
      platform: process.platform,
      capabilities: this.capabilities,
      awayMode: this.awayMode,
      lastSeen: Date.now(),
    };
    this.peers.set(this.agentId, info);
    await this.sendEncrypted({ kind: 'presence', peer: info });
  }

  listPeers({ includeSelf = true, staleMs = 45_000 } = {}) {
    const cutoff = Date.now() - staleMs;
    const out = [];
    for (const [id, peer] of this.peers) {
      if (!includeSelf && id === this.agentId) continue;
      if (peer.lastSeen >= cutoff || id === this.agentId) {
        out.push({ ...peer, self: id === this.agentId });
      }
    }
    return out;
  }

  /**
   * Pushes a risk-classified approval card to the mobile PWA and waits until
   * approved, rejected, or timeout. Idempotent by taskId (UUIDv4).
   */
  async requestApproval({
    taskId = globalThis.crypto.randomUUID(),
    title,
    summary = '',
    command = '',
    diff = '',
    files = [],
    requestedRisk = null,
    timeoutMs = 180_000,
    wait = true,
  }) {
    assertUuidV4(taskId, 'taskId');
    const risk = classifyRisk({ command, action: `${title}\n${summary}`, files, requestedLevel: requestedRisk });
    const payload = {
      summary,
      command,
      diff: diff.slice(0, 4000),
      files: Array.isArray(files) ? files.slice(0, 20) : [],
      risk,
      agentName: this.agentName,
      tool: this.tool,
      host: os.hostname(),
    };

    const { item } = this.store.upsertItem({
      id: taskId,
      kind: 'approval',
      senderId: this.agentId,
      targetPeer: 'mobile',
      title,
      riskLevel: risk.level,
      payload,
    });

    await this.sendEncrypted({
      kind: 'approval.request',
      item,
    });

    if (item.state === 'pending' && this.notifyUrl) {
      sendRedactedPushAlert(this.notifyUrl, {
        riskLevel: risk.level,
        agentName: this.agentName,
      }).catch(() => {});
    }

    if (!wait) return item;
    if (item.state === 'approved' || item.state === 'rejected' || item.state === 'canceled') {
      return item;
    }

    return this._waitForItem(taskId, timeoutMs);
  }

  /**
   * Delegates a bounded, UUIDv4-idempotent JSON task to another connected agent peer.
   */
  async delegateTask({
    taskId = globalThis.crypto.randomUUID(),
    targetPeer,
    capability = 'task.review',
    title,
    instructions,
    context = {},
    requireMobileApproval = false,
    timeoutMs = 180_000,
    wait = true,
  }) {
    assertUuidV4(taskId, 'taskId');
    if (requireMobileApproval) {
      const approvalId = globalThis.crypto.randomUUID();
      const decision = await this.requestApproval({
        taskId: approvalId,
        title: `[Cross-Agent] ${this.agentName} -> ${targetPeer}: ${title}`,
        summary: instructions,
        requestedRisk: 'MEDIUM',
        timeoutMs,
        wait: true,
      });
      if (decision.state !== 'approved') {
        return {
          id: taskId,
          state: 'rejected',
          decisionNote: decision.decisionNote || 'Rejected on mobile approval gate.',
        };
      }
    }

    const payload = {
      capability,
      instructions,
      context,
      senderName: this.agentName,
      senderHost: os.hostname(),
    };
    const { item } = this.store.upsertItem({
      id: taskId,
      kind: 'task',
      senderId: this.agentId,
      targetPeer,
      title,
      riskLevel: 'LOW',
      payload,
    });

    await this.sendEncrypted({
      kind: 'task.submit',
      item,
    });

    if (!wait) return item;
    if (['completed', 'failed', 'rejected', 'canceled'].includes(item.state)) {
      return item;
    }
    return this._waitForItem(taskId, timeoutMs);
  }

  pollInbox({ onlyPending = true } = {}) {
    return this.store.list({
      kind: 'task',
      targetPeer: this.agentId,
      state: onlyPending ? 'pending' : null,
    });
  }

  async decideApproval(taskId, { approved, note = '' }) {
    if (this.role !== 'mobile') {
      throw new Error('Only mobile operator role may decide approvals.');
    }
    const state = approved ? 'approved' : 'rejected';
    const updated = this.store.resolveItem(taskId, { state, decisionNote: note || null });
    await this.sendEncrypted({
      kind: 'approval.decision',
      taskId,
      state,
      decisionNote: note || null,
      decidedBy: this.agentId,
      ts: Date.now(),
    });
    return updated;
  }

  async completeTask(taskId, { ok = true, output = '', data = null, note = null }) {
    const state = ok ? 'completed' : 'failed';
    const result = { ok, output, data, completedBy: this.agentId, completedAt: Date.now() };
    const updated = this.store.resolveItem(taskId, { state, decisionNote: note, result });
    await this.sendEncrypted({
      kind: 'task.update',
      taskId,
      state,
      decisionNote: note,
      result,
    });
    return updated;
  }

  async cancelTask(taskId, reason = 'Canceled by sender') {
    const updated = this.store.resolveItem(taskId, { state: 'canceled', decisionNote: reason });
    await this.sendEncrypted({
      kind: 'task.cancel',
      taskId,
      reason,
    });
    return updated;
  }

  _waitForItem(taskId, timeoutMs) {
    return new Promise((resolveWait, rejectWait) => {
      const timer = setTimeout(() => {
        this.waiters.delete(taskId);
        rejectWait(new Error(`Timed out waiting for response on task ${taskId} after ${timeoutMs}ms.`));
      }, timeoutMs);
      this.waiters.set(taskId, { resolve: resolveWait, reject: rejectWait, timer });
    });
  }

  _resolveWaiter(item) {
    const waiter = this.waiters.get(item.id);
    if (waiter) {
      clearTimeout(waiter.timer);
      this.waiters.delete(item.id);
      waiter.resolve(item);
    }
  }

  async _handleRawMessage(data) {
    const text = typeof data === 'string' ? data : data.toString('utf8');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    if (parsed.type !== 'cipher') return;
    if (this._seenMsgIds.has(parsed.msgId)) return;
    this._rememberMsgId(parsed.msgId);

    const payload = validateDecryptedPayload(await decryptEnvelope(parsed, this.keyB64));
    const existingPeer = this.peers.get(parsed.senderId);
    if (existingPeer) existingPeer.lastSeen = Date.now();
    this.emit('message', payload, parsed);

    switch (payload.kind) {
      case 'presence': {
        if (payload.peer?.agentId) {
          if (!this.peers.has(payload.peer.agentId) && this.peers.size >= 128) {
            this.peers.delete(this.peers.keys().next().value);
          }
          this.peers.set(payload.peer.agentId, { ...payload.peer, lastSeen: Date.now() });
          this.emit('peer', payload.peer);
        }
        break;
      }
      case 'away.mode': {
        if (parsed.senderRole !== 'mobile') break;
        this.awayMode = Boolean(payload.enabled);
        this.store.setSetting('awayMode', this.awayMode);
        if (typeof this.onAwayModeChange === 'function') {
          this.onAwayModeChange(this.awayMode);
        }
        this.emit('awayMode', this.awayMode);
        break;
      }
      case 'sync.request': {
        if (this.role === 'agent') {
          await this.sendEncrypted({
            kind: 'sync.snapshot',
            peers: this.listPeers({ includeSelf: true }),
            items: this.store.list({ limit: 50 }),
            awayMode: this.awayMode,
          });
        }
        break;
      }
      case 'approval.request': {
        if (payload.item?.id && payload.item.senderId === parsed.senderId) {
          try {
            const { item } = this.store.upsertItem({
              id: payload.item.id,
              kind: 'approval',
              senderId: parsed.senderId,
              targetPeer: payload.item.targetPeer || 'mobile',
              title: payload.item.title,
              riskLevel: payload.item.riskLevel || 'LOW',
              payload: payload.item.payload,
            });
            this.emit('approval.request', item);
          } catch {
            // ignore duplicate conflict from replay
          }
        }
        break;
      }
      case 'approval.decision': {
        // Strict role boundary: only a 'mobile' peer can approve or reject redline gates.
        if (parsed.senderRole !== 'mobile') break;
        if (payload.taskId && (payload.state === 'approved' || payload.state === 'rejected')) {
          const existing = this.store.get(payload.taskId);
          if (existing) {
            const updated = this.store.resolveItem(payload.taskId, {
              state: payload.state,
              decisionNote: payload.decisionNote ?? null,
            });
            this.emit('approval.decision', updated);
            this._resolveWaiter(updated);
          }
        }
        break;
      }
      case 'task.submit': {
        if (payload.item?.id && payload.item.senderId === parsed.senderId) {
          try {
            const { item, deduplicated } = this.store.upsertItem({
              id: payload.item.id,
              kind: 'task',
              senderId: parsed.senderId,
              targetPeer: payload.item.targetPeer,
              title: payload.item.title,
              riskLevel: payload.item.riskLevel || 'LOW',
              payload: payload.item.payload,
            });
            if (!deduplicated) this.emit('task.submit', item);
          } catch {
            // ignore conflict on replay
          }
        }
        break;
      }
      case 'task.update': {
        if (payload.taskId) {
          const existing = this.store.get(payload.taskId);
          // Only the designated targetPeer may complete/fail a delegated task.
          if (existing && existing.targetPeer === parsed.senderId) {
            const updated = this.store.resolveItem(payload.taskId, {
              state: payload.state,
              decisionNote: payload.decisionNote ?? null,
              result: payload.result ?? null,
            });
            this.emit('task.update', updated);
            this._resolveWaiter(updated);
          }
        }
        break;
      }
      case 'task.cancel': {
        if (payload.taskId) {
          const existing = this.store.get(payload.taskId);
          // Only original task sender or mobile operator may cancel.
          if (
            existing &&
            existing.state === 'pending' &&
            (parsed.senderId === existing.senderId || parsed.senderRole === 'mobile')
          ) {
            const updated = this.store.resolveItem(payload.taskId, {
              state: 'canceled',
              decisionNote: payload.reason || 'Canceled',
            });
            this.emit('task.cancel', updated);
            this._resolveWaiter(updated);
          }
        }
        break;
      }
      default:
        break;
    }
  }
}
