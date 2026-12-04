/**
 * Unified NodeWeare v2.0 Host Server.
 * Powers the ToDesk-style Desktop App, Web Console, Mobile PWA, Local Agent Scanner,
 * DM + Group Chat Orchestrator, Remote PC Agent Pulling, and Inline Redline Approvals on ONE port.
 */
import QRCode from 'qrcode';
import { createLocalRelayServer, startCloudflaredTunnel } from './local-relay.mjs';
import {
  buildPairingUrl,
  generatePairingPin,
  generateRoomId,
  generateSecretKey,
  keyFingerprint,
} from './crypto.mjs';
import { loadOrCreateProfile, saveProfile, updateProfileFields, getLedgerPath } from './config.mjs';
import { scanLocalAgents, saveCustomProvider, deleteCustomProvider } from './providers/scanner.mjs';
import { runProviderTurn, launchProviderInteractiveLogin } from './providers/runner.mjs';
import { getAccount, signInWithGhCli, signInLocalProfile, signOutAccount } from './auth/account.mjs';
import { ChatStore } from './orchestrator/chat-store.mjs';
import { GroupRouter } from './orchestrator/group-router.mjs';
import { RemotePeerManager } from './orchestrator/remote-manager.mjs';
import { BridgeStore } from './store.mjs';
import { classifyRisk } from './risk.mjs';
import { MAX_ENVELOPE_BYTES } from './protocol.mjs';

async function readJson(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_ENVELOPE_BYTES) throw new Error('Request body too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

export async function createNodeWeareHost({
  host = '127.0.0.1',
  port = 8780,
  relayPort = null,
  useTunnel = false,
  dbPath = null,
  onLog = () => {},
} = {}) {
  let profile = loadOrCreateProfile({ relayWsUrl: `ws://127.0.0.1:${relayPort ?? (port === 0 ? 0 : port + 1)}` });
  const chatStore = new ChatStore(dbPath || getLedgerPath('workspace-chat'));
  const approvalStore = new BridgeStore(dbPath === ':memory:' ? ':memory:' : getLedgerPath('approvals'));
  /** @type {Set<import('node:http').ServerResponse>} */
  const sseClients = new Set();
  /** @type {Map<string, { resolve: Function, timer: any }>} */
  const approvalWaiters = new Map();
  /** @type {Map<string, object>} */
  const observedPeers = new Map();

  let cachedLocalAgents = await scanLocalAgents({ sharedIds: profile.sharedAgents });
  let publicOrigin = `http://127.0.0.1:${port}`;
  let tunnel = null;
  let simRemotePeer = null;

  function broadcastEvent(evt) {
    const line = `data: ${JSON.stringify(evt)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(line);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function requestHostApproval({ senderId, agentName, hostName, title, summary, command, diff = null, risk, conversationId = null }) {
    const id = crypto.randomUUID();
    const { item } = approvalStore.upsertItem({
      id,
      kind: 'approval',
      senderId: senderId || 'host-gate',
      targetPeer: 'operator',
      title,
      riskLevel: risk.level,
      payload: {
        conversationId,
        agentName,
        host: hostName || profile.hostName,
        command: String(command || '').slice(0, 1000),
        diff,
        summary,
        risk,
      },
    });
    broadcastEvent({ type: 'approval.created', item });
    remoteManager.hostClient?.sendEncrypted({ kind: 'approval.request', item }).catch(() => {});

    return new Promise((resolveGate) => {
      const timer = setTimeout(() => {
        approvalWaiters.delete(id);
        try {
          approvalStore.resolveItem(id, { state: 'rejected', decisionNote: 'Timed out waiting for approval' });
        } catch {}
        resolveGate({ approved: false, note: 'Timed out waiting for approval', approvalId: id });
      }, 180_000);
      approvalWaiters.set(id, { resolve: resolveGate, timer });
    });
  }

  const remoteManager = new RemotePeerManager({
    profile,
    chatStore,
    getLocalAgents: async () => cachedLocalAgents,
    runLocalAgentTurn: ({ agent, messages, systemPrompt, onDelta }) =>
      runProviderTurn({ agent, messages, systemPrompt, onDelta }),
    authorizeIncomingTurn: async ({ agent, prompt, senderId, senderRole }) => {
      const risk = classifyRisk({ command: prompt, action: prompt });
      const needsGate =
        risk.level === 'HIGH' ||
        risk.level === 'CRITICAL' ||
        (Boolean(profile.awayMode) && senderRole !== 'mobile');
      if (!needsGate) return { approved: true, note: '' };
      return requestHostApproval({
        senderId: `host-${profile.deviceId}`,
        agentName: `${agent.name} (Remote Request)`,
        hostName: profile.hostName,
        title: `[${agent.name}] ${risk.level} remote task requires host approval`,
        summary: `Remote caller "${senderId}" requested execution on ${profile.hostName}.`,
        command: prompt,
        risk: risk.level === 'LOW'
          ? { level: 'MEDIUM', reasons: [{ label: 'Away Guard active on host', labelZh: '宿主机离席拦截已开启' }] }
          : risk,
      });
    },
  });

  remoteManager.on('peers_changed', () => {
    broadcastEvent({
      type: 'peers.updated',
      remotePeers: remoteManager.listConnectedRemotePeers(),
      remoteAgents: remoteManager.listPulledRemoteAgents(),
    });
  });

  async function resolveAgentByRef(agentRef) {
    if (agentRef.startsWith('local:')) {
      return cachedLocalAgents.find((a) => a.ref === agentRef) || null;
    }
    if (agentRef.startsWith('remote:')) {
      return remoteManager.listPulledRemoteAgents().find((a) => a.ref === agentRef) || null;
    }
    return null;
  }

  const groupRouter = new GroupRouter({
    chatStore,
    onEvent: broadcastEvent,
    requestApprovalGate: async ({ conversationId, agentMember, prompt, risk }) =>
      requestHostApproval({
        senderId: `host-${profile.deviceId}`,
        agentName: agentMember.name,
        hostName: agentMember.hostName || profile.hostName,
        title: `[${agentMember.name}] ${risk.level} directive intercepted`,
        summary: `Triggered in chat by ${agentMember.name}`,
        command: prompt,
        risk,
        conversationId,
      }),
    executeAgentTurn: async ({ agentRef, messages, systemPrompt, onDelta }) => {
      const agent = await resolveAgentByRef(agentRef);
      if (!agent) throw new Error(`Agent "${agentRef}" is offline or unavailable.`);
      if (agent.origin === 'remote') {
        return remoteManager.runRemoteAgentTurn({
          peerDeviceId: agent.peerDeviceId,
          agentId: agent.id,
          messages,
          systemPrompt,
          onDelta,
        });
      }
      if (agent.authStatus !== 'ready') {
        throw new Error(`"${agent.name}" needs login first (${agent.loginCommand || 'configure API key in Agent Manager'}).`);
      }
      return runProviderTurn({ agent, messages, systemPrompt, onDelta });
    },
  });

  function buildPairUrl() {
    return buildPairingUrl({
      webOrigin: publicOrigin,
      relayWsUrl: null,
      roomId: profile.roomId,
      keyB64: profile.keyB64,
    });
  }

  function decidePendingApproval(id, { approved, note = '', broadcastToRoom = true }) {
    const state = approved ? 'approved' : 'rejected';
    const updated = approvalStore.resolveItem(id, { state, decisionNote: note || null });
    broadcastEvent({ type: 'approval.updated', item: updated });
    if (broadcastToRoom) {
      remoteManager.hostClient
        ?.sendEncrypted({
          kind: 'approval.decision',
          taskId: id,
          state,
          decisionNote: note || null,
          decidedBy: `host-${profile.deviceId}`,
          ts: Date.now(),
        })
        .catch(() => {});
    }
    const waiter = approvalWaiters.get(id);
    if (waiter) {
      clearTimeout(waiter.timer);
      approvalWaiters.delete(id);
      waiter.resolve({ approved, note: note || '', approvalId: id });
    }
    return updated;
  }

  async function apiHandler(req, res, url) {
    const { pathname } = url;

    // 1) Server-Sent Events live stream
    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return true;
    }

    // 2) Full Desktop Bootstrap
    if (pathname === '/api/bootstrap' && req.method === 'GET') {
      const pairUrl = buildPairUrl();
      const qrDataUrl = await QRCode.toDataURL(pairUrl, { width: 180, margin: 1 });
      return sendJson(res, 200, {
        ok: true,
        device: {
          deviceId: profile.deviceId,
          hostName: profile.hostName,
          pairingPin: profile.pairingPin,
          fingerprint: keyFingerprint(profile.keyB64),
          publicOrigin,
          mobileUrl: `${publicOrigin}/app.html`,
          mobileDemoUrl: `${publicOrigin}/mobile-demo.html`,
          pairUrl,
          qrDataUrl,
          awayMode: Boolean(profile.awayMode),
        },
        account: getAccount(),
        localAgents: cachedLocalAgents,
        remotePeers: remoteManager.listConnectedRemotePeers(),
        remoteAgents: remoteManager.listPulledRemoteAgents(),
        conversations: chatStore.listConversations(),
        pendingApprovals: approvalStore.list({ kind: 'approval', state: 'pending', limit: 30 }),
      });
    }

    // 3) Rotate 6-digit pairing PIN
    if (pathname === '/api/pin/rotate' && req.method === 'POST') {
      profile = updateProfileFields({ pairingPin: generatePairingPin() });
      broadcastEvent({ type: 'device.updated', pairingPin: profile.pairingPin });
      return sendJson(res, 200, { ok: true, pairingPin: profile.pairingPin });
    }

    // 4) Toggle Away Guard
    if (pathname === '/api/away' && req.method === 'POST') {
      const body = await readJson(req);
      profile = updateProfileFields({ awayMode: Boolean(body.enabled) });
      broadcastEvent({ type: 'away.updated', enabled: profile.awayMode });
      remoteManager.hostClient
        ?.sendEncrypted({ kind: 'away.mode', enabled: profile.awayMode, ts: Date.now() })
        .catch(() => {});
      return sendJson(res, 200, { ok: true, awayMode: profile.awayMode });
    }

    // 5) Local Agent Discovery, Sharing, Custom Provider & Login (t3code style)
    if (pathname === '/api/providers/scan' && req.method === 'POST') {
      cachedLocalAgents = await scanLocalAgents();
      await remoteManager.publishLocalCatalog();
      broadcastEvent({ type: 'providers.updated', localAgents: cachedLocalAgents });
      return sendJson(res, 200, { ok: true, localAgents: cachedLocalAgents });
    }

    if (pathname === '/api/providers/share' && req.method === 'POST') {
      const body = await readJson(req);
      const ref = String(body.ref || '');
      const shared = Boolean(body.shared);
      const nextSet = new Set(profile.sharedAgents || []);
      if (shared) nextSet.add(ref);
      else nextSet.delete(ref);
      profile = updateProfileFields({ sharedAgents: Array.from(nextSet) });
      cachedLocalAgents = await scanLocalAgents({ sharedIds: profile.sharedAgents });
      await remoteManager.publishLocalCatalog();
      broadcastEvent({ type: 'providers.updated', localAgents: cachedLocalAgents });
      return sendJson(res, 200, { ok: true, localAgents: cachedLocalAgents });
    }

    if (pathname === '/api/providers/custom' && req.method === 'POST') {
      const body = await readJson(req);
      const saved = saveCustomProvider(body);
      cachedLocalAgents = await scanLocalAgents();
      await remoteManager.publishLocalCatalog();
      broadcastEvent({ type: 'providers.updated', localAgents: cachedLocalAgents });
      return sendJson(res, 200, { ok: true, provider: saved, localAgents: cachedLocalAgents });
    }

    if (pathname.startsWith('/api/providers/custom/') && req.method === 'DELETE') {
      const id = pathname.slice('/api/providers/custom/'.length);
      deleteCustomProvider(id);
      cachedLocalAgents = await scanLocalAgents();
      await remoteManager.publishLocalCatalog();
      broadcastEvent({ type: 'providers.updated', localAgents: cachedLocalAgents });
      return sendJson(res, 200, { ok: true, localAgents: cachedLocalAgents });
    }

    if (pathname === '/api/providers/login' && req.method === 'POST') {
      const body = await readJson(req);
      const agent = cachedLocalAgents.find((a) => a.ref === body.ref);
      if (!agent?.loginCommand) return sendJson(res, 400, { ok: false, error: 'No CLI login command for this agent.' });
      const resLaunch = launchProviderInteractiveLogin(agent.loginCommand);
      return sendJson(res, 200, { ok: true, ...resLaunch });
    }

    // 6) Account Login / Sign-Out
    if (pathname === '/api/auth/login-gh' && req.method === 'POST') {
      const account = await signInWithGhCli();
      broadcastEvent({ type: 'account.updated', account });
      return sendJson(res, 200, { ok: true, account });
    }

    if (pathname === '/api/auth/login-local' && req.method === 'POST') {
      const body = await readJson(req);
      const account = signInLocalProfile(body.name);
      broadcastEvent({ type: 'account.updated', account });
      return sendJson(res, 200, { ok: true, account });
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      signOutAccount();
      broadcastEvent({ type: 'account.updated', account: null });
      return sendJson(res, 200, { ok: true });
    }

    // 7) Remote PC Connection & Local 1-PC Demo Remote Peer
    if (pathname === '/api/remote/connect' && req.method === 'POST') {
      const body = await readJson(req);
      const meta = await remoteManager.connectRemotePeer({
        pairingUrl: body.pairingUrl || null,
        relayWsUrl: body.relayWsUrl || null,
        roomId: body.roomId || null,
        keyB64: body.keyB64 || null,
        peerDeviceId: body.peerDeviceId || null,
        hostName: body.hostName || null,
      });
      return sendJson(res, 200, {
        ok: true,
        peer: meta,
        remotePeers: remoteManager.listConnectedRemotePeers(),
        remoteAgents: remoteManager.listPulledRemoteAgents(),
      });
    }

    if (pathname === '/api/remote/demo-peer' && req.method === 'POST') {
      // Spins up a real loopback E2EE Remote PC peer so single-PC users can test pulling a Remote GPU Agent!
      if (!simRemotePeer) {
        const simRoom = generateRoomId();
        const simKey = generateSecretKey();
        const simProfile = {
          deviceId: '774-209-881',
          hostName: 'Remote-GPU-4090 (Demo)',
          roomId: simRoom,
          keyB64: simKey,
        };
        const simAgents = [
          {
            id: 'gpu-reviewer',
            handle: 'gpu-4090',
            name: 'Remote GPU Reviewer [Demo]',
            provider: 'simulator',
            origin: 'local',
            hostName: simProfile.hostName,
            authStatus: 'ready',
            capabilities: ['gpu.bench', 'security.review'],
            sharedToRemote: true,
          },
        ];
        simRemotePeer = new RemotePeerManager({
          profile: simProfile,
          chatStore: new ChatStore(':memory:'),
          getLocalAgents: async () => simAgents,
          runLocalAgentTurn: ({ agent, messages, systemPrompt, onDelta }) =>
            runProviderTurn({ agent, messages, systemPrompt, onDelta }),
        });
        await simRemotePeer.startHostRoom(`ws://127.0.0.1:${boundRelayPort}`);
        await remoteManager.connectRemotePeer({
          relayWsUrl: `ws://127.0.0.1:${boundRelayPort}`,
          roomId: simRoom,
          keyB64: simKey,
          peerDeviceId: simProfile.deviceId,
          hostName: simProfile.hostName,
        });
        await new Promise((r) => setTimeout(r, 150));
      }
      return sendJson(res, 200, {
        ok: true,
        remotePeers: remoteManager.listConnectedRemotePeers(),
        remoteAgents: remoteManager.listPulledRemoteAgents(),
      });
    }

    if (pathname.startsWith('/api/remote/') && req.method === 'DELETE') {
      const peerId = decodeURIComponent(pathname.slice('/api/remote/'.length));
      await remoteManager.disconnectRemotePeer(peerId);
      return sendJson(res, 200, { ok: true, remotePeers: remoteManager.listConnectedRemotePeers() });
    }

    // 8) Conversations (DM & Group) + Messages
    if (pathname === '/api/conversations' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, conversations: chatStore.listConversations() });
    }

    if (pathname === '/api/conversations/dm' && req.method === 'POST') {
      const body = await readJson(req);
      const agent = await resolveAgentByRef(String(body.agentRef || ''));
      if (!agent) return sendJson(res, 404, { ok: false, error: 'Agent not found.' });
      const conv = chatStore.getOrCreateDm(agent);
      broadcastEvent({ type: 'conversation.updated', conversation: conv });
      return sendJson(res, 200, { ok: true, conversation: conv });
    }

    if (pathname === '/api/conversations/group' && req.method === 'POST') {
      const body = await readJson(req);
      const memberRefs = Array.isArray(body.memberRefs) ? body.memberRefs : [];
      const members = [];
      for (const ref of memberRefs) {
        const a = await resolveAgentByRef(ref);
        if (a) {
          members.push({
            ref: a.ref,
            handle: a.handle,
            name: a.name,
            origin: a.origin,
            hostName: a.hostName,
            provider: a.provider,
          });
        }
      }
      const conv = chatStore.createGroup({
        name: body.name,
        members,
        mode: body.mode || 'directed',
        leadRef: body.leadRef || members[0]?.ref,
        maxAutoHops: body.maxAutoHops || 3,
      });
      broadcastEvent({ type: 'conversation.updated', conversation: conv });
      return sendJson(res, 200, { ok: true, conversation: conv });
    }

    const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/);
    if (convMatch && req.method === 'PATCH') {
      const body = await readJson(req);
      const conv = chatStore.updateConversation(decodeURIComponent(convMatch[1]), body);
      broadcastEvent({ type: 'conversation.updated', conversation: conv });
      return sendJson(res, 200, { ok: true, conversation: conv });
    }
    if (convMatch && req.method === 'DELETE') {
      chatStore.deleteConversation(decodeURIComponent(convMatch[1]));
      broadcastEvent({ type: 'conversation.deleted', id: decodeURIComponent(convMatch[1]) });
      return sendJson(res, 200, { ok: true });
    }

    const msgMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
    if (msgMatch && req.method === 'GET') {
      const cid = decodeURIComponent(msgMatch[1]);
      return sendJson(res, 200, { ok: true, messages: chatStore.listMessages(cid) });
    }
    if (msgMatch && req.method === 'POST') {
      const cid = decodeURIComponent(msgMatch[1]);
      const body = await readJson(req);
      const acct = getAccount();
      // Execute router asynchronously so HTTP returns quickly while SSE streams deltas live
      const resultPromise = groupRouter.handleUserMessage({
        conversationId: cid,
        content: body.content,
        senderName: acct?.name || 'You',
        replyToId: body.replyToId || null,
      });
      if (body.wait === true) {
        const resObj = await resultPromise;
        return sendJson(res, 200, { ok: true, ...resObj, messages: chatStore.listMessages(cid) });
      }
      resultPromise.catch((err) => broadcastEvent({ type: 'error', error: err?.message || String(err) }));
      return sendJson(res, 202, { ok: true, accepted: true });
    }

    // 9) Inline Redline Approvals
    const apprMatch = pathname.match(/^\/api\/approvals\/([^/]+)\/decide$/);
    if (apprMatch && req.method === 'POST') {
      const body = await readJson(req);
      const updated = decidePendingApproval(decodeURIComponent(apprMatch[1]), {
        approved: Boolean(body.approved),
        note: body.note || '',
      });
      return sendJson(res, 200, { ok: true, item: updated });
    }

    return false;
  }

  // Physically isolate Desktop Admin API (127.0.0.1 loopback only) from Public E2EE Relay + Mobile PWA.
  const adminServer = createLocalRelayServer({ host: '127.0.0.1', port, apiHandler, publicOnly: false, onLog });
  const boundAdmin = await adminServer.start();
  const boundPort = boundAdmin.port;

  const targetRelayPort = relayPort ?? (port === 0 ? 0 : boundPort + 1);
  const relayServer = createLocalRelayServer({
    host,
    port: targetRelayPort,
    apiHandler: null,
    publicOnly: true,
    onLog,
  });
  const boundRelay = await relayServer.start();
  const boundRelayPort = boundRelay.port;

  publicOrigin = `http://127.0.0.1:${boundRelayPort}`;
  profile.relayWsUrl = `ws://127.0.0.1:${boundRelayPort}`;
  saveProfile(profile);

  await remoteManager.startHostRoom(`ws://127.0.0.1:${boundRelayPort}`);

  // Bridge Mobile PWA E2EE events (sync snapshots, approvals, away mode, direct task dispatch) with Host!
  remoteManager.hostClient.on('message', async (payload, envelope) => {
    if (payload.kind === 'presence' && payload.peer?.agentId && payload.peer.role !== 'mobile' && payload.peer.tool !== 'daemon') {
      observedPeers.set(payload.peer.agentId, { ...payload.peer, lastSeen: Date.now() });
    } else if (payload.kind === 'sync.request') {
      await remoteManager.hostClient
        ?.sendEncrypted({
          kind: 'sync.snapshot',
          peers: Array.from(observedPeers.values()),
          items: approvalStore.list({ limit: 40 }),
          awayMode: Boolean(profile.awayMode),
        })
        .catch(() => {});
    } else if (payload.kind === 'approval.decision' && envelope.senderRole === 'mobile' && payload.taskId) {
      if (approvalWaiters.has(payload.taskId) || approvalStore.get(payload.taskId)?.state === 'pending') {
        decidePendingApproval(payload.taskId, {
          approved: payload.state === 'approved',
          note: payload.decisionNote || '',
          broadcastToRoom: false,
        });
      }
    } else if (payload.kind === 'away.mode' && envelope.senderRole === 'mobile') {
      profile = updateProfileFields({ awayMode: Boolean(payload.enabled) });
      broadcastEvent({ type: 'away.updated', enabled: profile.awayMode });
    } else if (payload.kind === 'task.submit' && payload.item?.id && payload.item?.targetPeer) {
      const targetId = String(payload.item.targetPeer);
      const localAgent = cachedLocalAgents.find(
        (a) => (a.id === targetId || a.ref === targetId) && a.sharedToRemote && a.authStatus === 'ready',
      );
      if (!localAgent) return;
      approvalStore.upsertItem({
        id: payload.item.id,
        kind: 'task',
        senderId: payload.item.senderId || envelope.senderId,
        targetPeer: `host-${profile.deviceId}`,
        title: payload.item.title || `Task for ${localAgent.name}`,
        riskLevel: payload.item.riskLevel || 'LOW',
        payload: payload.item.payload || {},
      });
      const prompt = String(payload.item.payload?.instructions || payload.item.title || '');
      const risk = classifyRisk({ command: prompt, action: prompt });
      if (risk.level === 'HIGH' || risk.level === 'CRITICAL') {
        const gate = await requestHostApproval({
          senderId: `host-${profile.deviceId}`,
          agentName: localAgent.name,
          hostName: profile.hostName,
          title: `[${localAgent.name}] ${risk.level} mobile task requires confirmation`,
          summary: 'Dispatched from paired Mobile PWA.',
          command: prompt,
          risk,
        });
        if (!gate.approved) {
          approvalStore.resolveItem(payload.item.id, { state: 'rejected', decisionNote: gate.note || 'Rejected' });
          await remoteManager.hostClient.sendEncrypted({
            kind: 'task.update',
            taskId: payload.item.id,
            state: 'rejected',
            decisionNote: gate.note || 'Blocked by approval gate',
          });
          return;
        }
      }
      await remoteManager.hostClient.sendEncrypted({
        kind: 'task.update',
        taskId: payload.item.id,
        state: 'running',
      });
      try {
        const output = await runProviderTurn({
          agent: localAgent,
          messages: [{ role: 'user', content: prompt }],
          systemPrompt: `You are ${localAgent.name} on ${profile.hostName}, executing a mobile-dispatched task concisely.`,
        });
        approvalStore.resolveItem(payload.item.id, { state: 'completed', result: { output } });
        await remoteManager.hostClient.sendEncrypted({
          kind: 'task.update',
          taskId: payload.item.id,
          state: 'completed',
          result: { output },
        });
      } catch (err) {
        approvalStore.resolveItem(payload.item.id, { state: 'failed', decisionNote: err?.message || String(err) });
        await remoteManager.hostClient.sendEncrypted({
          kind: 'task.update',
          taskId: payload.item.id,
          state: 'failed',
          decisionNote: err?.message || String(err),
        });
      }
    }
  });

  if (useTunnel) {
    try {
      // ONLY tunnel the publicOnly relay port — Desktop Admin API stays strictly on 127.0.0.1!
      tunnel = await startCloudflaredTunnel(boundRelayPort);
      publicOrigin = tunnel.publicUrl;
      profile = updateProfileFields({ publicUrl: publicOrigin });
    } catch (err) {
      onLog(`[tunnel] fallback to local origin: ${err.message}`);
    }
  }

  return {
    port: boundPort,
    relayPort: boundRelayPort,
    publicOrigin,
    profile,
    chatStore,
    approvalStore,
    remoteManager,
    groupRouter,
    getPairUrl: buildPairUrl,
    async stop() {
      for (const [, w] of approvalWaiters) {
        clearTimeout(w.timer);
        w.resolve({ approved: false, note: 'Host shutting down' });
      }
      approvalWaiters.clear();
      for (const res of sseClients) {
        try {
          res.end();
        } catch {}
      }
      sseClients.clear();
      if (simRemotePeer) await simRemotePeer.close();
      await remoteManager.close();
      if (tunnel) tunnel.stop();
      await relayServer.stop();
      await adminServer.stop();
      chatStore.close();
      approvalStore.close();
    },
  };
}
