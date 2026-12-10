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
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import QRCode from 'qrcode';
import { createLocalRelayServer, startCloudflaredTunnel } from './local-relay.mjs';
import { buildPairingUrl, generatePairingPin, generateRoomId, generateSecretKey, keyFingerprint } from './crypto.mjs';
import { loadOrCreateProfile, saveProfile, updateProfileFields, getLedgerPath, getDataDir } from './config.mjs';
import { SettingsStore, getSettingsPath } from './settings/store.mjs';
import { createTurnLimiter } from './agents/turn-limiter.mjs';
import { PersonaStore, getPersonasPath, isPersonaRef, personaAgent, personaIdOf } from './agents/personas.mjs';
import {
  scanLocalAgents,
  applySharing,
  saveCustomProvider as persistCustomProvider,
  deleteCustomProvider as removeCustomProvider,
} from './providers/scanner.mjs';
import { runProviderTurn, launchProviderInteractiveLogin } from './providers/runner.mjs';
import { commitAuthor, getAccount, signInWithGhCli, signInLocalProfile, signOutAccount } from './auth/account.mjs';
import { ChatStore } from './orchestrator/chat-store.mjs';
import { GroupRouter } from './orchestrator/group-router.mjs';
import { createResponderPicker } from './orchestrator/auto-pick.mjs';
import { RemotePeerManager, canShareRemoteAgent, isTextOnlyAgent, READONLY_SESSION_PROVIDERS } from './orchestrator/remote-manager.mjs';
import { canWorkInFolder, runAgentTurn, supportsSessions } from './agents/engine.mjs';
import { expandCommand, listCommands } from './agents/commands.mjs';
import { renderMessage } from './agents/message-parts.mjs';
import { PLAN_INSTRUCTIONS } from './agents/plan-mode.mjs';
import { PERMISSION_MODES, REASON_LABELS, normalizeMode } from './agents/policy.mjs';
import { inspectFolder, createWorktree, removeWorktreeIfClean, listChanges, fileDiff, commitAll } from './workspace/git-workspace.mjs';
import { resolveFileRefs, searchFiles } from './workspace/file-index.mjs';
import { BridgeStore } from './store.mjs';
import { classifyRisk } from './risk.mjs';
import { HttpError, guardAdminRequest, sendJson } from './host/http.mjs';
import { createEventHub } from './host/event-hub.mjs';
import { createApprovalGate } from './host/approval-gate.mjs';
import { createMobileBridge } from './host/mobile-bridge.mjs';
import { createPhoneApprovers } from './host/phone-approvers.mjs';
import { buildRoutes, createRouter } from './host/routes.mjs';
import { AttachmentStore } from './host/attachments.mjs';
import { createLimitResume } from './host/limit-resume.mjs';
import { createWorkbench } from './host/workbench.mjs';
import { createLiveFeed } from './host/live-feed.mjs';
import { buildWorkbenchRoutes } from './host/workbench-routes.mjs';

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

/** Attaches the owner's shared folder (session agents only) and drops sharing the policy can't honour. */
function restrictRemoteSharing(agents, sharedFolders = {}) {
  return agents.map((raw) => {
    const sharedFolder = READONLY_SESSION_PROVIDERS.has(raw.provider) ? sharedFolders[raw.ref] || null : null;
    const agent = { ...raw, sharedFolder };
    return {
      ...agent,
      remoteShareAllowed: isTextOnlyAgent(agent) || READONLY_SESSION_PROVIDERS.has(agent.provider),
      remoteAccess: READONLY_SESSION_PROVIDERS.has(agent.provider) ? 'read-only' : isTextOnlyAgent(agent) ? 'chat' : null,
      sharedToRemote: canShareRemoteAgent(agent) && agent.sharedToRemote,
    };
  });
}

/**
 * Turns requested by OTHER devices (paired PCs, phones). Session agents run read-only, confined to the
 * folder their owner shared; nothing a remote caller sends can edit files or run commands here.
 */
function runRemoteSafeTurn({ agent, messages, systemPrompt, onDelta, signal }) {
  if (supportsSessions(agent)) {
    if (!agent.sharedFolder) return Promise.reject(new Error('This agent has no shared folder.'));
    return runAgentTurn({
      agent,
      messages,
      systemPrompt,
      onDelta,
      signal,
      workspace: { cwd: agent.sharedFolder, readOnly: true, mode: 'supervised' },
    }).then((r) => r.text);
  }
  return runProviderTurn({ agent, messages, systemPrompt, onDelta, signal });
}

const MAX_RECENT_FOLDERS = 8;
const APP_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
})();

/** First line of the first message, trimmed to a short thread title. */
function titleFrom(text) {
  const line = String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  return line.length > 40 ? `${line.slice(0, 39)}…` : line;
}

export async function createNodeWeareHost({
  host = '127.0.0.1',
  port = 8780,
  relayPort = null,
  useTunnel = false,
  dbPath = null,
  settingsPath = undefined,
  /** personas.json (agent profiles); null = memory only. Defaults like settingsPath. */
  personasPath = undefined,
  onLog = () => {},
  /** Called with true while agents are working and "keep awake" is on (Electron blocks sleep). */
  onKeepAwake = () => {},
} = {}) {
  let profile = loadOrCreateProfile();
  const settings = new SettingsStore({ path: settingsPath !== undefined ? settingsPath : dbPath === ':memory:' ? null : getSettingsPath() });
  const personas = new PersonaStore({ path: personasPath !== undefined ? personasPath : dbPath === ':memory:' ? null : getPersonasPath() });
  const chatStore = new ChatStore(dbPath || getLedgerPath('workspace-chat'));
  chatStore.cancelUnfinished('Host restarted before reply completed.');
  const approvalStore = new BridgeStore(dbPath === ':memory:' ? ':memory:' : getLedgerPath('approvals'));
  approvalStore.cancelUnfinished('Host restarted; unfinished operation canceled');
  const events = createEventHub();
  let groupRouter = null;
  let awake = false;
  const syncKeepAwake = () => {
    const want = Boolean(settings.get('threads.keepAwake')) && (groupRouter?.listBusy().length || 0) > 0;
    if (want === awake) return;
    awake = want;
    try {
      onKeepAwake(want);
    } catch (err) {
      onLog(`[keep-awake] ${err.message}`);
    }
  };
  // The phone's live view taps every event (assigned once the room exists, see live-feed.mjs).
  let liveFeed = null;
  const broadcast = (evt) => {
    events.broadcast(evt);
    if (evt.type === 'conversation.busy') syncKeepAwake();
    liveFeed?.onEvent(evt);
  };
  // Settings -> Threads -> "run at most N at once": local agent turns past the cap wait their turn.
  const turnLimiter = createTurnLimiter({
    getMax: () => settings.get('threads.maxConcurrent'),
    onChange: (status) => broadcast({ type: 'turns.updated', turns: status }),
  });

  /** Installed engines as scanned (Claude Code, Codex, Ollama…), before roles are added. */
  let scannedAgents = restrictRemoteSharing(await scanLocalAgents({ sharedIds: profile.sharedAgents }), profile.sharedFolders);
  /** Every local contact: the engines plus the roles built on them (Settings never shares roles remotely). */
  const composeAgents = () => [
    ...scannedAgents,
    ...personas.list().map((p) => personaAgent(p, scannedAgents.find((a) => a.ref === p.baseRef) || null)),
  ];
  let localAgents = composeAgents();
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
  // Phones that may approve redlines with Face ID; the device card lists them.
  const phoneApprovers = createPhoneApprovers({
    getProfile: () => profile,
    patchProfile,
    approvalGate,
    onChange: () => { deviceInfo().then((device) => broadcast({ type: 'device.updated', device })).catch(() => {}); },
  });

  remoteManager = new RemotePeerManager({
    getProfile: () => profile,
    chatStore,
    turnStore: new BridgeStore(dbPath === ':memory:' ? ':memory:' : getLedgerPath('remote-turns')),
    getLocalAgents: async () => localAgents,
    runLocalAgentTurn: (args) => runRemoteSafeTurn(args),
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
  groupRouter = new GroupRouter({
    chatStore,
    onEvent: broadcast,
    onRateLimited: ({ conversationId, messageId, rateLimit }) => armLimitResume(conversationId, messageId, rateLimit),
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
        allowRoomDecision: isTextOnlyAgent(agentMember),
      }),
    // Claude sessions put every tool call through the redline, so a scary-looking prompt alone needn't block.
    skipPromptGate: (conv, member) =>
      member.origin !== 'remote' && member.provider === 'claude' && Boolean(conv.workspace?.cwd || resolveAgent(member.ref)?.persona?.folder),
    executeAgentTurn: async ({ agentRef, conversation, messages, systemPrompt, onDelta, onTool, onProgress, plan, signal }) => {
      const agent = resolveAgent(agentRef);
      if (!agent) throw new Error(`Agent "${agentRef}" is offline or unavailable.`);
      if (agent.origin === 'remote') {
        // Another PC cannot open our files: attachments and @files travel as text.
        return remoteManager.runRemoteAgentTurn({
          peerDeviceId: agent.peerDeviceId,
          agentId: agent.id,
          messages: messages.map((m) => ({ role: m.role, name: m.name, content: renderMessage(m, 'inline') })),
          systemPrompt: plan ? [systemPrompt, PLAN_INSTRUCTIONS].filter(Boolean).join('\n\n') : systemPrompt,
          onDelta,
          signal,
        });
      }
      if (agent.authStatus !== 'ready') {
        throw new Error(`"${agent.name}" needs login first (${agent.loginCommand || 'configure API key in Agent Manager'}).`);
      }
      // A role's standing instructions come first, then whatever the group mode asks of it.
      const fullPrompt = [agent.persona?.instructions, systemPrompt].filter(Boolean).join('\n\n');
      return turnLimiter.run(() => runLocalTurn({ agent, conversation, messages, systemPrompt: fullPrompt, onDelta, onTool, onProgress, plan, signal }), {
        signal,
        key: agent.ref,
        keyMax: agent.persona?.maxConcurrent || 0,
        info: { conversationId: conversation?.id || null, agentRef: agent.ref, agentName: agent.name },
      });
    },
    // "Auto pick" groups: the lead answers a one-shot dispatcher question (no tools, no session).
    pickResponder: createResponderPicker({
      describe: describeMember,
      ask: ({ member, systemPrompt, messages, signal }) => askOnce({ ref: member.ref, systemPrompt, messages, signal }),
    }),
  });

  /** One line about a member for the dispatcher: its role, or what kind of agent it is. */
  function describeMember(member) {
    const agent = resolveAgent(member.ref);
    const role = agent?.persona?.instructions?.replace(/\s+/g, ' ').slice(0, 160) || '';
    const engine = agent?.persona ? agent.persona.baseName : agent?.name || member.provider;
    const caps = (agent?.capabilities || []).slice(0, 4).join(', ');
    return [member.name, role, engine && `runs on ${engine}`, caps && `skills: ${caps}`].filter(Boolean).join('; ');
  }

  /** A short tool-less question to one agent (used by the dispatcher). */
  async function askOnce({ ref, systemPrompt, messages, signal }) {
    const agent = resolveAgent(ref);
    if (!agent) throw new Error('Agent is offline.');
    if (agent.origin === 'remote') {
      const out = await remoteManager.runRemoteAgentTurn({ peerDeviceId: agent.peerDeviceId, agentId: agent.id, messages, systemPrompt, onDelta: () => {}, signal });
      return typeof out === 'string' ? out : out?.text || '';
    }
    if (agent.authStatus !== 'ready') throw new Error('Agent needs sign-in.');
    return turnLimiter.run(() => runProviderTurn({ agent: engineOf(agent), messages, systemPrompt, onDelta: () => {}, signal }), {
      signal,
      info: { conversationId: null, agentRef: agent.ref, agentName: `${agent.name} · dispatch` },
    });
  }

  /** The installed engine a contact runs on (a role runs on its base agent). */
  function engineOf(agent) {
    if (!agent?.persona) return agent;
    const base = scannedAgents.find((a) => a.ref === agent.persona.baseRef);
    if (!base) throw new Error(`"${agent.name}" runs on ${agent.persona.baseName}, which is not installed.`);
    // Same engine identity (binary, provider id) under the role's display name.
    return { ...base, name: agent.name };
  }

  /**
   * Where and how a local turn works. A task brings its own folder and settings; a role with a folder
   * works there in DMs and groups too (as a coding session), with the role's model and permissions.
   */
  function workSetup(agent, conversation) {
    const p = agent.persona;
    if (conversation?.workspace?.cwd) {
      return {
        cwd: conversation.workspace.cwd,
        mode: conversation.permissionMode,
        model: conversation.model || '',
        effort: conversation.effort || '',
        fallbackModel: p?.fallbackModel || settings.get('agents.fallbackModel'),
      };
    }
    if (p?.folder) {
      return { cwd: p.folder, mode: p.permissionMode, model: p.model, effort: p.effort, fallbackModel: p.fallbackModel || settings.get('agents.fallbackModel') };
    }
    return null;
  }

  /** One local agent turn: a coding session when the conversation has a folder, otherwise a one-shot chat. */
  async function runLocalTurn({ agent, conversation, messages, systemPrompt, onDelta, onTool, onProgress, plan = false, signal }) {
    const engine = engineOf(agent);
    const ws = workSetup(agent, conversation);
    if (ws && canWorkInFolder(engine)) {
      if (!(await inspectFolder(ws.cwd)).exists) throw new Error(`The working folder no longer exists: ${ws.cwd}`);
      // Fresh state: a session id saved by an earlier turn of this same conversation.
      const current = chatStore.getConversation(conversation.id) || conversation;
      const sessions = current.sessions || {};
      // "Go back to before this turn": snapshot the folder first (git folders only).
      const checkpoint = plan ? null : await workbench.checkpointFor(current);
      if (checkpoint) onProgress?.({ checkpoint });
      const journal = {
        before: (toolId, path) => workbench.journal.before(conversation.id, toolId, path),
        after: (toolId) => workbench.journal.after(conversation.id, toolId),
      };
      return runAgentTurn({
        agent: engine,
        messages,
        systemPrompt,
        onDelta,
        onTool,
        onProgress,
        plan,
        signal,
        workspace: { ...ws, resumeId: sessions[agent.ref] || null, journal },
        onSession: (sessionId) => chatStore.setSession(conversation.id, agent.ref, sessionId),
        authorize: ({ toolName, summary, risk, reason }) =>
          approvalGate.request({
            agentName: agent.name,
            hostName: profile.hostName,
            title: `[${agent.name}] ${toolName}: ${summary}`.slice(0, 200),
            summary: conversation.name,
            command: summary,
            // A redline hit carries its own reasons; otherwise explain which permission mode asked.
            risk: risk.requiresApprovalByDefault
              ? risk
              : { level: risk.level === 'LOW' ? 'MEDIUM' : risk.level, reasons: [...(risk.reasons || []), REASON_LABELS[reason] || REASON_LABELS.command] },
            conversationId: conversation.id,
            signal,
            allowRoomDecision: false,
          }),
      });
    }
    return runAgentTurn({ agent: engine, messages, systemPrompt, onDelta, signal, plan });
  }

  /** The project folder a conversation works in: its task folder, or the folder of the role it talks to. */
  function folderOf(conv) {
    if (conv?.workspace?.cwd) return conv.workspace.cwd;
    if (conv?.kind === 'group') return null;
    const agent = conv?.members?.[0] ? resolveAgent(conv.members[0].ref) : null;
    return agent?.persona?.folder || null;
  }

  /** Who answers in a one-to-one chat or task (groups have no single engine). */
  function engineFor(conv) {
    if (!conv || conv.kind === 'group' || !conv.members?.[0]) return null;
    const agent = resolveAgent(conv.members[0].ref);
    if (!agent || agent.origin !== 'local') return null;
    try {
      return engineOf(agent);
    } catch {
      return null;
    }
  }

  // ---------- Quota: continue when it comes back ----------
  const limitResume = createLimitResume({
    enabled: () => settings.get('threads.resumeAfterLimit'),
    lastMessageId: (id) => chatStore.listMessages(id, 1).at(-1)?.id || null,
    isBusy: (id) => groupRouter.listBusy().includes(id),
    resume: (id) => ctx.sendMessage(id, { content: '继续', auto: true }),
  });

  /** Schedule "继续" for a quota stop and record when on the message, so the banner tells the truth. */
  function armLimitResume(conversationId, messageId, rateLimit) {
    const at = limitResume.schedule({ conversationId, messageId, resetsAt: rateLimit?.resetsAt });
    const meta = chatStore.getMessage(messageId)?.meta || {};
    if ((meta.rateLimit?.autoResumeAt ?? null) === at) return;
    const updated = chatStore.updateMessage(messageId, { meta: { ...meta, rateLimit: { ...rateLimit, autoResumeAt: at } } });
    if (updated) broadcast({ type: 'message.updated', message: updated });
  }

  // Timers don't survive a restart: re-arm every conversation still waiting on a quota stop.
  for (const conv of chatStore.listConversations()) {
    const last = chatStore.listMessages(conv.id, 1).at(-1);
    if (last?.status === 'error' && last.meta?.rateLimit?.status === 'rejected' && last.meta.rateLimit.autoResumeAt) {
      armLimitResume(conv.id, last.id, last.meta.rateLimit);
    }
  }

  const attachments = new AttachmentStore(join(getDataDir(), 'attachments'));
  // v4.2 right-hand panels: terminal, files, undo, checkpoints, branches / push / PR (local only).
  const workbench = createWorkbench({ chatStore, groupRouter, broadcast, dataDir: getDataDir(), folderOf });

  // ---------- Phone bridge ----------
  const setAwayMode = (enabled) => {
    patchProfile({ awayMode: enabled });
    broadcast({ type: 'away.updated', enabled });
    remoteManager.hostClient?.sendEncrypted({ kind: 'away.mode', enabled, ts: Date.now() }).catch(() => {});
    return enabled;
  };
  liveFeed = createLiveFeed({
    chatStore,
    groupRouter,
    enabled: () => settings.get('devices.phoneLiveView'),
    send: (payload) => remoteManager.hostClient?.sendEncrypted(payload, { ephemeral: true }),
  });
  const mobileBridge = createMobileBridge({
    liveFeed,
    approvalStore,
    approvalGate,
    phoneApprovers,
    broadcast,
    getProfile: () => profile,
    setAwayMode,
    getLocalAgents: () => localAgents,
    runAgentTurn: (args) => runRemoteSafeTurn(args),
  });

  async function startHostRoom() {
    await remoteManager.startHostRoom(relayWsUrl);
    mobileBridge.attach(remoteManager.hostClient);
  }

  /** @param {object[]} [next] a fresh scan; omitted = re-compose after a role changed */
  async function publishAgents(next = null) {
    if (next) scannedAgents = restrictRemoteSharing(next, profile.sharedFolders);
    localAgents = composeAgents();
    await remoteManager.publishLocalCatalog();
    broadcast({ type: 'providers.updated', localAgents });
    return localAgents;
  }

  /** Side effects of a settings change: wake queued turns, re-check keep-awake, tell every window. */
  function applySettingsChange({ settings: all, changed }) {
    if (changed.includes('threads.maxConcurrent')) turnLimiter.pump();
    if (changed.includes('threads.keepAwake')) syncKeepAwake();
    broadcast({ type: 'settings.updated', settings: all, changed });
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
      homeDir: os.homedir(),
      phoneApprovers: phoneApprovers.list(),
    };
  }

  /**
   * What rides along with a message: attached files, @file references, the expanded text of a slash
   * command (for agents that don't expand commands themselves), plan mode, and whether it was sent
   * automatically (quota came back).
   */
  function composeMessageMeta(conv, input) {
    const content = String(input.content || '').trim();
    const meta = {};
    const atts = attachments.resolve(conv.id, input.attachments);
    if (atts.length) meta.attachments = atts;
    const folder = folderOf(conv);
    const refs = folder ? resolveFileRefs(folder, content) : [];
    if (refs.length) meta.refs = refs;
    const engine = engineFor(conv);
    if (engine && content.startsWith('/')) {
      const native = engine.provider === 'claude' && Boolean(folder);
      const hit = expandCommand(content, listCommands(engine.provider, folder), { native });
      if (hit) {
        meta.command = hit.name;
        if (hit.prompt) meta.prompt = hit.prompt;
      }
    }
    if (input.plan === true) meta.plan = true;
    if (input.auto === true) meta.auto = true;
    return Object.keys(meta).length ? meta : null;
  }

  const ctx = {
    chatStore,
    groupRouter,
    approvalGate,

    // ---------- Composer helpers: attachments, @files, / commands ----------
    saveAttachment(input) {
      const conv = chatStore.getConversation(String(input.conversationId || ''));
      if (!conv) throw new HttpError(404, 'Conversation not found.');
      try {
        const { conversationId: _c, createdAt: _t, ...pub } = attachments.save({ conversationId: conv.id, name: input.name, mime: input.mime, data: input.data });
        return pub;
      } catch (err) {
        throw new HttpError(400, err.message);
      }
    },
    attachmentFile: (id) => attachments.get(id),
    deleteAttachment(id) {
      attachments.remove(id);
    },
    searchFiles(id, query) {
      const conv = chatStore.getConversation(id);
      if (!conv) throw new HttpError(404, 'Conversation not found.');
      const folder = folderOf(conv);
      return { folder, files: folder ? searchFiles(folder, query) : [] };
    },
    commands(id) {
      const conv = chatStore.getConversation(id);
      if (!conv) throw new HttpError(404, 'Conversation not found.');
      const engine = engineFor(conv);
      const folder = folderOf(conv);
      return {
        provider: engine?.provider || null,
        session: Boolean(engine && folder && canWorkInFolder(engine)),
        commands: engine ? listCommands(engine.provider, folder).map(({ path: _p, ...pub }) => pub) : [],
      };
    },

    async snapshot() {
      return {
        device: await deviceInfo(),
        account: getAccount(),
        localAgents,
        remotePeers: remoteManager.listConnectedRemotePeers(),
        remoteAgents: remoteManager.listPulledRemoteAgents(),
        conversations: chatStore.listConversations(),
        busyConversations: groupRouter.listBusy(),
        recentFolders: profile.recentFolders || [],
        permissionModes: PERMISSION_MODES,
        pendingApprovals: approvalStore.list({ kind: 'approval', state: 'pending', limit: 30 }),
        settings: settings.all(),
        turns: turnLimiter.status(),
        app: { version: APP_VERSION, dataDir: getDataDir(), platform: process.platform },
      };
    },

    // ---------- Settings ----------
    getSettings: () => settings.all(),

    patchSettings(partial) {
      let result;
      try {
        result = settings.patch(partial);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      if (result.changed.length) applySettingsChange(result);
      return result.settings;
    },

    resetSettings(scope) {
      const result = settings.reset(scope || null);
      if (result.changed.length) applySettingsChange(result);
      return result.settings;
    },

    /** Recent redline requests and decisions, newest first (the Activity page). */
    activity: (limit = 100) => approvalStore.list({ kind: 'approval', limit: Math.max(1, Math.min(500, Number(limit) || 100)) }),

    turns: () => turnLimiter.status(),

    setAwayMode: (enabled) => setAwayMode(enabled),

    /** Stops a phone from approving redlines (it can still watch and reject). */
    async revokePhoneApprover(keyId) {
      if (!phoneApprovers.revoke(String(keyId))) throw new HttpError(404, 'That phone cannot approve.');
      return deviceInfo();
    },

    /** Rotates room id + key: every paired phone / PC is cut off and must re-scan. */
    async resetPairing() {
      if (resettingPairing) throw new HttpError(409, 'Pairing reset is already in progress.');
      resettingPairing = true;
      try {
        await Promise.all([mobileBridge.clear(), remoteManager.stopHostRoom(), groupRouter.stopAll()]);
        approvalGate.cancelAll('Pairing reset; approval canceled');
        approvalStore.cancelUnfinished('Pairing reset; task canceled');
        // A new key cuts every device off, including phones that could approve: they enroll again.
        patchProfile({ roomId: generateRoomId(), keyB64: generateSecretKey(), pairingPin: generatePairingPin(), phoneApprovers: [] });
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

    async setAgentShared(ref, shared, folder = null) {
      if (isPersonaRef(ref)) throw new HttpError(400, 'Roles stay on this computer and cannot be shared.');
      const agent = scannedAgents.find((a) => a.ref === ref);
      if (!agent) throw new HttpError(404, 'Agent not found.');
      const sharedFolders = { ...(profile.sharedFolders || {}) };
      if (READONLY_SESSION_PROVIDERS.has(agent.provider)) {
        if (shared) {
          const info = await inspectFolder(folder || sharedFolders[ref]);
          if (!info.exists) throw new HttpError(400, 'Pick the folder remote devices may read.');
          sharedFolders[ref] = info.path;
        } else delete sharedFolders[ref];
      }
      if (shared && !canShareRemoteAgent({ ...agent, sharedFolder: sharedFolders[ref] })) {
        throw new HttpError(403, 'Remote use is disabled for this provider.');
      }
      const next = new Set(profile.sharedAgents || []);
      if (shared) next.add(ref);
      else next.delete(ref);
      patchProfile({ sharedAgents: Array.from(next), sharedFolders });
      return publishAgents(applySharing(scannedAgents, profile.sharedAgents));
    },

    // ---------- Agent profiles (roles) ----------
    async savePersona(input) {
      const body = input && typeof input === 'object' ? input : {};
      const folderIn = String(body.folder || '').trim();
      let folder = '';
      if (folderIn) {
        const info = await inspectFolder(folderIn);
        if (!info.exists) throw new HttpError(400, 'That folder does not exist.');
        folder = info.path;
      }
      const before = body.id ? personas.get(String(body.id)) : null;
      let persona;
      try {
        persona = personas.save(
          { ...body, folder },
          {
            baseRefs: scannedAgents.filter((a) => a.origin === 'local' && a.authStatus !== 'unsupported').map((a) => a.ref),
            reservedHandles: scannedAgents.map((a) => a.handle),
          },
        );
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      const agents = await publishAgents();
      if (before && (before.name !== persona.name || before.handle !== persona.handle)) {
        for (const conversation of chatStore.renameMember(`local:persona:${persona.id}`, { name: persona.name, handle: persona.handle })) {
          broadcast({ type: 'conversation.updated', conversation });
        }
      }
      return { persona, localAgents: agents };
    },

    async deletePersona(id) {
      if (!personas.get(id)) throw new HttpError(404, 'Role not found.');
      const ref = `local:persona:${id}`;
      // Its one-to-one chats go with it; groups and tasks keep their history and show it as unavailable.
      for (const conv of chatStore.listConversations()) {
        if (conv.kind !== 'dm' || conv.members[0]?.ref !== ref) continue;
        groupRouter.stop(conv.id);
        chatStore.deleteConversation(conv.id);
        broadcast({ type: 'conversation.deleted', id: conv.id });
      }
      personas.remove(id);
      return publishAgents();
    },

    // ---------- Workspaces & tasks (T3 Code threads / Orca worktrees) ----------
    inspectWorkspace: (path) => inspectFolder(path),

    /**
     * A new conversation always works somewhere: a project folder, or (`computer: true`, the default
     * when no folder is picked) "this computer" — the user's home folder, in place, no worktree.
     */
    async createTask({ name, agentRef, cwd, computer, isolate, permissionMode, model, effort }) {
      const agent = resolveAgent(String(agentRef || settings.get('agents.defaultAgent') || ''));
      if (!agent || agent.origin !== 'local') throw new HttpError(404, 'Pick a local agent.');
      if (!canWorkInFolder(engineOf(agent))) throw new HttpError(400, `${agent.name} cannot work on this computer; pick Claude Code, Codex or a role built on them.`);
      if (agent.authStatus !== 'ready') throw new HttpError(400, `"${agent.name}" needs sign-in first.`);
      const onComputer = computer === true || !String(cwd || '').trim();
      const info = await inspectFolder(onComputer ? os.homedir() : cwd);
      if (!info.exists) throw new HttpError(400, 'That folder does not exist.');
      const useIsolation = onComputer
        ? false
        : isolate === undefined ? Boolean(settings.get('workspace.isolateByDefault') && info.isGit && info.hasCommits) : Boolean(isolate);
      // No title given: name it after the folder for now and let the first message title it (Settings -> auto title).
      const autoTitle = !String(name || '').trim() && settings.get('agents.autoTitle');
      const taskName = String(name || '').trim() || (onComputer ? 'This computer' : basename(info.path)) || 'Task';
      let workspace = { cwd: info.path, root: info.path, isGit: info.isGit, branch: info.branch || null, isolated: false, ...(onComputer ? { computer: true } : {}) };
      if (useIsolation) {
        if (!info.isGit) throw new HttpError(400, 'Only git repositories can be isolated in a worktree.');
        try {
          const wt = await createWorktree({
            repoRoot: info.repoRoot,
            label: taskName,
            baseDir: settings.get('workspace.worktreeDir'),
            branchPrefix: settings.get('workspace.branchPrefix'),
          });
          workspace = { cwd: wt.path, root: wt.repoRoot, isGit: true, branch: wt.branch, baseBranch: wt.baseBranch, isolated: true };
        } catch (err) {
          throw new HttpError(400, err.message);
        }
      }
      let conversation;
      try {
        conversation = chatStore.createTask({
          name: taskName,
          member: memberOf(agent),
          workspace: autoTitle ? { ...workspace, autoTitle: true } : workspace,
          // A role's own model / effort / permissions win over the global defaults.
          permissionMode: normalizeMode(permissionMode || agent.persona?.permissionMode || settings.get('agents.defaultPermission')),
          model: model ?? (agent.persona?.model || settings.get(agent.provider === 'codex' ? 'agents.codexModel' : 'agents.claudeModel')),
          effort: effort ?? (agent.persona?.effort || settings.get('agents.defaultEffort')),
        });
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      if (!onComputer) {
        const recent = [info.path, ...(profile.recentFolders || []).filter((p) => p !== info.path)].slice(0, MAX_RECENT_FOLDERS);
        patchProfile({ recentFolders: recent });
      }
      broadcast({ type: 'conversation.updated', conversation });
      return conversation;
    },

    async changes(id) {
      const conv = chatStore.getConversation(id);
      if (!conv?.workspace?.cwd) throw new HttpError(404, 'This conversation has no workspace.');
      return listChanges(conv.workspace.cwd, { ignoreWhitespace: settings.get('diff.ignoreWhitespace') });
    },

    async diff(id, file) {
      const conv = chatStore.getConversation(id);
      if (!conv?.workspace?.cwd) throw new HttpError(404, 'This conversation has no workspace.');
      try {
        return { diff: await fileDiff(conv.workspace.cwd, String(file || ''), { ignoreWhitespace: settings.get('diff.ignoreWhitespace') }) };
      } catch (err) {
        throw new HttpError(400, err.message);
      }
    },

    async commit(id, message) {
      const conv = chatStore.getConversation(id);
      if (!conv?.workspace?.isGit) throw new HttpError(400, 'This workspace is not a git repository.');
      if (groupRouter.listBusy().includes(id)) throw new HttpError(409, 'Wait for the agent to finish first.');
      try {
        return await commitAll(conv.workspace.cwd, message, { fallbackAuthor: commitAuthor(getAccount()) });
      } catch (err) {
        throw new HttpError(400, err.message);
      }
    },

    /** Forget provider sessions so the next turn starts with a fresh agent context. */
    resetSessions(id) {
      const conv = chatStore.getConversation(id);
      if (!conv) throw new HttpError(404, 'Conversation not found.');
      for (const ref of Object.keys(conv.sessions || {})) chatStore.setSession(id, ref, null);
      const conversation = chatStore.getConversation(id);
      broadcast({ type: 'conversation.updated', conversation });
      return conversation;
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

    /** The standing chat with an agent, or (fresh) a brand-new one titled from its first message. */
    async openDm(agentRef, { fresh = false } = {}) {
      const agent = resolveAgent(agentRef);
      if (!agent) throw new HttpError(404, 'Agent not found.');
      const conversation = fresh ? chatStore.createChat(agent) : chatStore.getOrCreateDm(agent);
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
          rounds: body.rounds || 2,
        });
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      broadcast({ type: 'conversation.updated', conversation });
      return conversation;
    },

    updateConversation(id, patch) {
      const conv = chatStore.getConversation(id);
      if (!conv) throw new HttpError(404, 'Conversation not found.');
      // Member lists come in as refs and are resolved here; the UI never writes member objects directly.
      const { members: _ignored, memberRefs, ...rest } = patch && typeof patch === 'object' ? patch : {};
      const next = { ...rest };
      if (Array.isArray(memberRefs)) {
        if (conv.kind !== 'group') throw new HttpError(400, 'Only group members can be changed.');
        const members = [...new Set(memberRefs.map(String))]
          .slice(0, 32)
          .map((ref) => conv.members.find((m) => m.ref === ref) || (resolveAgent(ref) ? memberOf(resolveAgent(ref)) : null))
          .filter(Boolean);
        if (members.length === 0) throw new HttpError(400, 'A group needs at least one member.');
        next.members = members;
      }
      const conversation = chatStore.updateConversation(id, next);
      broadcast({ type: 'conversation.updated', conversation });
      return conversation;
    },

    async deleteConversation(id) {
      const conv = chatStore.getConversation(id);
      groupRouter.stop(id);
      let worktree = null;
      if (conv?.workspace?.isolated && settings.get('workspace.cleanupOnDelete')) worktree = await removeWorktreeIfClean({ repoRoot: conv.workspace.root, path: conv.workspace.cwd });
      chatStore.deleteConversation(id);
      limitResume.cancel(id);
      attachments.removeForConversation(id);
      workbench.removeForConversation(id);
      broadcast({ type: 'conversation.deleted', id });
      return { worktree };
    },

    sendMessage(conversationId, input) {
      if (resettingPairing) throw new HttpError(409, 'Pairing reset is in progress.');
      const conv = chatStore.getConversation(conversationId);
      if (!conv) throw new HttpError(404, 'Conversation not found.');
      if (groupRouter.listBusy().includes(conversationId)) throw new HttpError(409, 'Agents are still replying. Stop them first.');
      if (!String(input.content || '').trim()) throw new HttpError(400, 'Message cannot be empty.');
      let meta;
      try {
        meta = composeMessageMeta(conv, input);
      } catch (err) {
        throw new HttpError(400, err.message);
      }
      // The user spoke: a pending "continue when quota is back" is no longer wanted.
      if (!input.auto) limitResume.cancel(conversationId);
      if (conv.workspace?.autoTitle || conv.autoTitle) {
        if (conv.workspace?.autoTitle) {
          const { autoTitle, ...workspace } = conv.workspace;
          chatStore.setWorkspace(conversationId, workspace);
        }
        chatStore.clearAutoTitle(conversationId);
        const conversation = chatStore.updateConversation(conversationId, { name: titleFrom(input.content) || conv.name });
        broadcast({ type: 'conversation.updated', conversation });
      }
      const run = groupRouter.handleUserMessage({
        conversationId,
        content: input.content,
        senderName: getAccount()?.name || 'You',
        replyToId: input.replyToId || null,
        meta,
      });
      // HTTP returns right away; progress streams over SSE.
      run.catch((err) => broadcast({ type: 'error', conversationId, error: err?.message || String(err) }));
      return run;
    },
  };

  // ---------- Listeners ----------
  const dispatch = createRouter([...buildRoutes(ctx), ...buildWorkbenchRoutes(workbench.methods)], { onEvents: (req, res) => events.attach(req, res) });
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
    settings,
    turnLimiter,
    getPairUrl: pairUrl,
    async stop() {
      approvalGate.close();
      limitResume.clear();
      workbench.close();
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
