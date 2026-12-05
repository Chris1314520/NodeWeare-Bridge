/**
 * NodeWeare Host: composes the pieces behind the desktop app.
 *
 *   admin listener (127.0.0.1)  -> desktop UI + guarded /api/* + SSE
 *   public listener (relay)     -> mobile app + E2EE WebSocket relay (tunnel / LAN safe)
 *
 * Domain logic lives in focused modules:
 *   providers/*      local agent discovery + execution
 *   orchestrator/*   conversations, group routing, remote PCs
 *   host/*           HTTP guard, routes, SSE hub, approval gate, phone bridge
 */
import os from 'node:os';
import QRCode from 'qrcode';
import { createLocalRelayServer, startCloudflaredTunnel } from './local-relay.mjs';
import { buildPairingUrl, generatePairingPin, generateRoomId, generateSecretKey, keyFingerprint } from './crypto.mjs';
import { loadOrCreateProfile, saveProfile, updateProfileFields, getLedgerPath } from './config.mjs';
import {
  scanLocalAgents,
  applySharing,
  saveCustomProvider as persistCustomProvider,
  deleteCustomProvider as removeCustomProvider,
} from './providers/scanner.mjs';
import { runProviderTurn, launchProviderInteractiveLogin } from './providers/runner.mjs';
import { getAccount, signInWithGhCli, signInLocalProfile, signOutAccount } from './auth/account.mjs';
import { ChatStore } from './orchestrator/chat-store.mjs';
import { GroupRouter } from './orchestrator/group-router.mjs';
import { RemotePeerManager, canShareRemoteAgent } from './orchestrator/remote-manager.mjs';
import { BridgeStore } from './store.mjs';
import { classifyRisk } from './risk.mjs';
import { HttpError, guardAdminRequest, sendJson } from './host/http.mjs';
import { createEventHub } from './host/event-hub.mjs';
import { createApprovalGate } from './host/approval-gate.mjs';
import { createMobileBridge } from './host/mobile-bridge.mjs';
import { buildRoutes, createRouter } from './host/routes.mjs';

/** Prefer physical RFC1918 Wi-Fi/Ethernet NICs over WSL/Docker/Hyper-V virtual adapters. */
function lanAddress() {
  const candidates = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    const virtual = /vethernet|wsl|docker|vmware|virtualbox|tailscale|utun|tun|tap|mihomo|clash|loopback/i.test(name);
    for (const ni of list || []) {
      if (ni.family !== 'IPv4' || ni.internal || ni.address.startsWith('169.254.')) continue;
      let score = virtual ? 0 : 100;
      if (ni.address.startsWith('192.168.')) score += 30;
      else if (ni.address.startsWith('10.')) score += 20;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ni.address)) score += 10;
      candidates.push({ address: ni.address, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || '127.0.0.1';
}

function memberOf(agent) {
  return {
    ref: agent.ref,
    handle: agent.handle,
    name: agent.name,
    origin: agent.origin,
    hostName: agent.hostName,
    provider: agent.provider,
  };
}

function restrictRemoteSharing(agents) {
  return agents.map((agent) => ({
    ...agent,
    remoteShareAllowed: canShareRemoteAgent(agent),
    sharedToRemote: canShareRemoteAgent(agent) && agent.sharedToRemote,
  }));
}

export async function createNodeWeareHost({
  host = '127.0.0.1',
  port = 8780,
  relayPort = null,
  useTunnel = false,
  dbPath = null,
  onLog = () => {},
} = {}) {
  let profile = loadOrCreateProfile();
  const chatStore = new ChatStore(dbPath || getLedgerPath('workspace-chat'));
  chatStore.cancelUnfinished('Host restarted before reply completed.');
  const approvalStore = new BridgeStore(dbPath === ':memory:' ? ':memory:' : getLedgerPath('approvals'));
  approvalStore.cancelUnfinished('Host restarted; unfinished operation canceled');
  const events = createEventHub();
  const broadcast = (evt) => events.broadcast(evt);

  let localAgents = restrictRemoteSharing(await scanLocalAgents({ sharedIds: profile.sharedAgents }));
  let publicOrigin = `http://127.0.0.1:${port}`;
  let relayWsUrl = null;
  let tunnel = null;
  let demoPeer = null;
  let demoPeerPromise = null;
  let qrCache = { url: '', dataUrl: '' };
  let resettingPairing = false;

  const patchProfile = (fields) => {
    profile = updateProfileFields(fields);
    return profile;
  };

  // ---------- Approval gate + remote PCs ----------
  let remoteManager = null;
  const approvalGate = createApprovalGate({
    approvalStore,
    broadcast,
    getHostClient: () => remoteManager?.hostClient,
    getProfile: () => profile,
  });

  remoteManager = new RemotePeerManager({
    getProfile: () => profile,
    chatStore,
    turnStore: new BridgeStore(dbPath === ':memory:' ? ':memory:' : getLedgerPath('remote-turns')),
    getLocalAgents: async () => localAgents,
    runLocalAgentTurn: (args) => runProviderTurn(args),
    authorizeIncomingTurn: async ({ agent, prompt, senderId, signal }) => {
      if (!canShareRemoteAgent(agent)) return { approved: false, note: 'Remote tool execution is not permitted.' };
      const risk = classifyRisk({ command: prompt, action: prompt });
      // Shared room key cannot authenticate operator identity; never exempt claimed 'mobile' role from Away Guard
      // or allow room-side self-approval of incoming remote turns.
      const awayGuard = Boolean(profile.awayMode);
      if (!risk.requiresApprovalByDefault && !awayGuard) return { approved: true, note: '' };
      return approvalGate.request({
        agentName: `${agent.name} (Remote Request)`,
        hostName: profile.hostName,
        title: `[${agent.name}] ${risk.level} remote task requires host approval`,
        summary: `Remote caller "${senderId}" requested execution on ${profile.hostName}.`,
        command: prompt,
        signal,
        allowRoomDecision: false,
        risk: risk.level === 'LOW'
          ? { level: 'MEDIUM', reasons: [{ label: 'Away Guard active on host', labelZh: '宿主机离席拦截已开启' }] }
          : risk,
      });
    },
  });
  remoteManager.on('peers_changed', () => {
    broadcast({
      type: 'peers.updated',
      remotePeers: remoteManager.listConnectedRemotePeers(),
      remoteAgents: remoteManager.listPulledRemoteAgents(),
    });
  });

  const resolveAgent = (ref) => {
    if (ref.startsWith('local:')) return localAgents.find((a) => a.ref === ref) || null;
    if (ref.startsWith('remote:')) return remoteManager.listPulledRemoteAgents().find((a) => a.ref === ref) || null;
    return null;
  };

  // ---------- Group chat ----------
  const groupRouter = new GroupRouter({
    chatStore,
    onEvent: broadcast,
    requestApprovalGate: ({ conversationId, agentMember, prompt, risk, signal }) =>
      approvalGate.request({
        agentName: agentMember.name,
        hostName: agentMember.hostName || profile.hostName,
        title: `[${agentMember.name}] ${risk.level} directive intercepted`,
        summary: `Triggered in chat by ${agentMember.name}`,
        command: prompt,
        risk,
        conversationId,
        signal,
        allowRoomDecision: canShareRemoteAgent(agentMember),
      }),
    executeAgentTurn: async ({ agentRef, messages, systemPrompt, onDelta, signal }) => {
      const agent = resolveAgent(agentRef);
      if (!agent) throw new Error(`Agent "${agentRef}" is offline or unavailable.`);
      if (agent.origin === 'remote') {
        return remoteManager.runRemoteAgentTurn({
          peerDeviceId: agent.peerDeviceId,
          agentId: agent.id,
          messages,
          systemPrompt,
          onDelta,
          signal,
        });
      }
      if (agent.authStatus !== 'ready') {
        throw new Error(`"${agent.name}" needs login first (${agent.loginCommand || 'configure API key in Agent Manager'}).`);
      }
      return runProviderTurn({ agent, messages, systemPrompt, onDelta, signal });
    },
  });

  // ---------- Phone bridge ----------
  const setAwayMode = (enabled) => {
    patchProfile({ awayMode: enabled });
    broadcast({ type: 'away.updated', enabled });
    remoteManager.hostClient?.sendEncrypted({ kind: 'away.mode', enabled, ts: Date.now() }).catch(() => {});
    return enabled;
  };
  const mobileBridge = createMobileBridge({
    approvalStore,
    approvalGate,
    broadcast,
    getProfile: () => profile,
    setAwayMode,
    getLocalAgents: () => localAgents,
    runAgentTurn: (args) => runProviderTurn(args),
  });

  async function startHostRoom() {
    await remoteManager.startHostRoom(relayWsUrl);
    mobileBridge.attach(remoteManager.hostClient);
  }

  async function publishAgents(next) {
    localAgents = restrictRemoteSharing(next);
    await remoteManager.publishLocalCatalog();
    broadcast({ type: 'providers.updated', localAgents });
    return localAgents;
  }

  // ---------- Host context consumed by the route table ----------
  const pairUrl = () => buildPairingUrl({ webOrigin: publicOrigin, relayWsUrl: null, roomId: profile.roomId, keyB64: profile.keyB64 });

  async function deviceInfo() {
    const url = pairUrl();
    if (qrCache.url !== url) qrCache = { url, dataUrl: await QRCode.toDataURL(url, { width: 360, margin: 1 }) };
    return {
      deviceId: profile.deviceId,
      hostName: profile.hostName,
      fingerprint: keyFingerprint(profile.keyB64),
      publicOrigin,
      mobileUrl: `${publicOrigin}/m/`,
      pairUrl: url,
      qrDataUrl: qrCache.dataUrl,
      awayMode: Boolean(profile.awayMode),
      tunnel: Boolean(tunnel),
    };
  }

  const ctx = {
    chatStore,
    groupRouter,
    approvalGate,

    async snapshot() {
      return {
        device: await deviceInfo(),
        account: getAccount(),
        localAgents,
        remotePeers: remoteManager.listConnectedRemotePeers(),
        remoteAgents: remoteManager.listPulledRemoteAgents(),
        conversations: chatStore.listConversations(),
        busyConversations: groupRouter.listBusy(),
        pendingApprovals: approvalStore.list({ kind: 'approval', state: 'pending', limit: 30 }),
      };
    },

    setAwayMode: (enabled) => setAwayMode(enabled),

    /** Rotates room id + key: every paired phone / PC is cut off and must re-scan. */
    async resetPairing() {
      if (resettingPairing) throw new HttpError(409, 'Pairing reset is already in progress.');
      resettingPairing = true;
      try {
        await Promise.all([mobileBridge.clear(), remoteManager.stopHostRoom(), groupRouter.stopAll()]);
        approvalGate.cancelAll('Pairing reset; approval canceled');
        approvalStore.cancelUnfinished('Pairing reset; task canceled');
        patchProfile({ roomId: generateRoomId(), keyB64: generateSecretKey(), pairingPin: generatePairingPin() });
        await startHostRoom();
        const device = await deviceInfo();
        broadcast({ type: 'device.updated', device });
        return device;
      } finally {
        resettingPairing = false;
      }
    },

    rescanAgents: async () => {
      const scanned = await scanLocalAgents({ sharedIds: profile.sharedAgents });
      // Re-apply latest sharedIds in case user toggled sharing while scan was in flight.
      return publishAgents(applySharing(scanned, profile.sharedAgents));
    },

    async setAgentShared(ref, shared) {
      const agent = localAgents.find((a) => a.ref === ref);
      if (!agent) throw new HttpError(404, 'Agent not found.');
      if (shared && !canShareRemoteAgent(agent)) throw new HttpError(403, 'Remote use is disabled for this tool-capable provider.');
      const next = new Set(profile.sharedAgents || []);
      if (shared) next.add(ref);
      else next.delete(ref);
      patchProfile({ sharedAgents: Array.from(next) });
      return publishAgents(applySharing(localAgents, profile.sharedAgents));
    },

    async saveCustomProvider(input) {
      let provider;
      try {
        provider = persistCustomProvider(input);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      return { provider, localAgents: await publishAgents(await scanLocalAgents({ sharedIds: profile.sharedAgents })) };
    },

    async deleteCustomProvider(id) {
      removeCustomProvider(id);
      return publishAgents(await scanLocalAgents({ sharedIds: profile.sharedAgents }));
    },

    launchLogin(ref) {
      const agent = localAgents.find((a) => a.ref === ref);
      if (!agent?.loginCommand) throw new HttpError(400, 'No CLI login command for this agent.');
      return launchProviderInteractiveLogin(agent.loginCommand);
    },

    async signInGh() {
      const account = await signInWithGhCli().catch((err) => {
        throw new HttpError(400, `GitHub CLI sign-in failed: ${err.message}`);
      });
      broadcast({ type: 'account.updated', account });
      return account;
    },
    signInLocal(name) {
      let account;
      try {
        account = signInLocalProfile(name);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      broadcast({ type: 'account.updated', account });
      return account;
    },
    signOut() {
      signOutAccount();
      broadcast({ type: 'account.updated', account: null });
    },

    async connectRemote(body) {
      let peer;
      try {
        peer = await remoteManager.connectRemotePeer({
          pairingUrl: body.pairingUrl || null,
          relayWsUrl: body.relayWsUrl || null,
          roomId: body.roomId || null,
          keyB64: body.keyB64 || null,
          peerDeviceId: body.peerDeviceId || null,
          hostName: body.hostName || null,
        });
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      return { peer, remotePeers: remoteManager.listConnectedRemotePeers(), remoteAgents: remoteManager.listPulledRemoteAgents() };
    },

    /** Spins up a real loopback E2EE "remote PC" so single-PC users can try remote agents. */
    async spawnDemoPeer() {
      if (!demoPeer && !demoPeerPromise) {
        demoPeerPromise = (async () => {
          const simProfile = { deviceId: '774-209-881', hostName: 'Remote-GPU-4090 (Demo)', roomId: generateRoomId(), keyB64: generateSecretKey() };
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
          const created = new RemotePeerManager({
            profile: simProfile,
            chatStore: new ChatStore(':memory:'),
            getLocalAgents: async () => simAgents,
            runLocalAgentTurn: (args) => runProviderTurn(args),
          });
          await created.startHostRoom(relayWsUrl);
          demoPeer = created;
          await remoteManager.connectRemotePeer({
            relayWsUrl,
            roomId: simProfile.roomId,
            keyB64: simProfile.keyB64,
            peerDeviceId: simProfile.deviceId,
            hostName: simProfile.hostName,
            persist: false,
          });
          await new Promise((r) => setTimeout(r, 150));
        })().finally(() => {
          demoPeerPromise = null;
        });
      }
      if (demoPeerPromise) await demoPeerPromise;
      return { remotePeers: remoteManager.listConnectedRemotePeers(), remoteAgents: remoteManager.listPulledRemoteAgents() };
    },

    async disconnectRemote(peerId) {
      await remoteManager.disconnectRemotePeer(peerId);
      return { remotePeers: remoteManager.listConnectedRemotePeers() };
    },

    async openDm(agentRef) {
      const agent = resolveAgent(agentRef);
      if (!agent) throw new HttpError(404, 'Agent not found.');
      const conversation = chatStore.getOrCreateDm(agent);
      broadcast({ type: 'conversation.updated', conversation });
      return conversation;
    },

    async createGroup(body) {
      const refs = Array.isArray(body.memberRefs) ? body.memberRefs : [];
      const members = refs.map((ref) => resolveAgent(String(ref))).filter(Boolean).map(memberOf);
      let conversation;
      try {
        conversation = chatStore.createGroup({
          name: body.name,
          members,
          mode: body.mode || 'directed',
          leadRef: body.leadRef || members[0]?.ref,
          maxAutoHops: body.maxAutoHops || 3,
        });
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      broadcast({ type: 'conversation.updated', conversation });
      return conversation;
    },

    updateConversation(id, patch) {
      if (!chatStore.getConversation(id)) throw new HttpError(404, 'Conversation not found.');
      const conversation = chatStore.updateConversation(id, patch);
      broadcast({ type: 'conversation.updated', conversation });
      return conversation;
    },

    deleteConversation(id) {
      groupRouter.stop(id);
      chatStore.deleteConversation(id);
      broadcast({ type: 'conversation.deleted', id });
    },

    sendMessage(conversationId, input) {
      if (resettingPairing) throw new HttpError(409, 'Pairing reset is in progress.');
      if (!chatStore.getConversation(conversationId)) throw new HttpError(404, 'Conversation not found.');
      if (groupRouter.listBusy().includes(conversationId)) throw new HttpError(409, 'Agents are still replying. Stop them first.');
      if (!String(input.content || '').trim()) throw new HttpError(400, 'Message cannot be empty.');
      const run = groupRouter.handleUserMessage({
        conversationId,
        content: input.content,
        senderName: getAccount()?.name || 'You',
        replyToId: input.replyToId || null,
      });
      // HTTP returns right away; progress streams over SSE.
      run.catch((err) => broadcast({ type: 'error', conversationId, error: err?.message || String(err) }));
      return run;
    },
  };

  // ---------- Listeners ----------
  const dispatch = createRouter(buildRoutes(ctx), { onEvents: (req, res) => events.attach(req, res) });
  const apiHandler = (req, res, url) => {
    guardAdminRequest(req);
    return dispatch(req, res, url, sendJson);
  };

  const adminServer = createLocalRelayServer({ host: '127.0.0.1', port, apiHandler, publicOnly: false, onLog });
  const boundPort = (await adminServer.start()).port;

  const relayServer = createLocalRelayServer({
    host,
    port: relayPort ?? (port === 0 ? 0 : boundPort + 1),
    publicOnly: true,
    onLog,
  });
  let boundRelayPort;
  try {
    boundRelayPort = (await relayServer.start()).port;
  } catch (err) {
    await adminServer.stop();
    chatStore.close();
    approvalStore.close();
    throw err;
  }

  relayWsUrl = `ws://127.0.0.1:${boundRelayPort}`;
  const exposedOnLan = host === '0.0.0.0' || host === '::';
  const localFallbackOrigin = `http://${exposedOnLan ? lanAddress() : '127.0.0.1'}:${boundRelayPort}`;
  publicOrigin = localFallbackOrigin;
  profile.relayWsUrl = relayWsUrl;
  saveProfile(profile);

  await startHostRoom();
  remoteManager.restoreSavedPeers();

  if (useTunnel) {
    try {
      // Only the public relay port is tunnelled — the admin API never leaves 127.0.0.1.
      tunnel = await startCloudflaredTunnel(boundRelayPort, {
        onExit: (code) => {
          tunnel = null;
          publicOrigin = localFallbackOrigin;
          onLog(`[tunnel] cloudflared exited (code=${code}); reverted to ${publicOrigin}`);
          deviceInfo().then((device) => broadcast({ type: 'device.updated', device })).catch(() => {});
        },
      });
      publicOrigin = tunnel.publicUrl;
      patchProfile({ publicUrl: publicOrigin });
    } catch (err) {
      onLog(`[tunnel] fallback to local origin: ${err.message}`);
    }
  }

  return {
    port: boundPort,
    relayPort: boundRelayPort,
    get publicOrigin() {
      return publicOrigin;
    },
    get profile() {
      return profile;
    },
    chatStore,
    approvalStore,
    remoteManager,
    groupRouter,
    getPairUrl: pairUrl,
    async stop() {
      approvalGate.close();
      await Promise.all([mobileBridge.clear(), groupRouter.stopAll(), remoteManager.close()]);
      approvalStore.cancelUnfinished('Host shut down; unfinished operation canceled');
      events.close();
      if (demoPeer) await demoPeer.close();
      if (tunnel) tunnel.stop();
      await relayServer.stop();
      await adminServer.stop();
      chatStore.close();
      approvalStore.close();
    },
  };
}
