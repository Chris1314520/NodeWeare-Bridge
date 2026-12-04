import {
  isSecureCryptoAvailable,
  keyFingerprint,
  encryptEnvelope,
  decryptEnvelope,
  parsePairingInput,
} from './crypto-browser.js';

const STORAGE_PAIR = 'nwb_pair_v1';
const STORAGE_LANG = 'nwb_lang_v1';

const I18N = {
  zh: {
    live: '已加密',
    connecting: '连接中',
    offline: '未配对',
    liveFull: 'E2EE 端到端加密已连通',
    connectingFull: '正在重连加密中继...',
    offlineFull: '尚未配对电脑端',
    awayShort: '离席',
    awayShortOn: '离席开',
    tabInbox: '收件箱',
    tabDevices: '设备',
    tabConnect: '连接',
    pendingTitle: '待处理审批',
    historyTitle: '最近记录与派单',
    emptyPending: '当前没有卡住的 Agent 请求',
    emptyPendingSub: '当电脑上的 Agent 触发高危命令、或远程主机请求执行敏感操作时，会第一时间加密推到这里。',
    btnSimCard: '预览示例审批卡',
    btnGoConnect: '前往配对电脑',
    diffPreview: '展开改动 Diff 预览',
    notePlaceholder: '可选：填写给 Agent 的补充备注或限制',
    quickNotes: ['先跑测试再提交', '禁止 force push', '仅修改当前文件', '改用 dry-run'],
    btnReject: '拒绝并拦截',
    btnApprove: '批准放行',
    devicesTitle: '已连接电脑与共享 Agent',
    noDevices: '暂未收到电脑共享的 Agent',
    noDevicesSub: '先在「连接」页完成配对，并在电脑端勾选允许远程拉入的 Agent（如 Sim-Coder / Claude / Codex），就会按电脑分组出现在这里。',
    sharedBadge: '共享 Agent',
    mcpBadge: 'MCP 节点',
    onlineReady: '在线 · 可派单',
    selectedBadge: '已选中',
    modeDispatch: '派发任务',
    modeChat: '实时直聊',
    dispatchPlaceholder: '输入要派发给该 Agent 的任务说明...',
    chatPlaceholder: '直接向该 Agent 提问或下达指令（E2EE 流式返回）...',
    btnSendTask: '加密派发任务',
    btnSendChat: '加密发送',
    chatEmpty: '点击发送即可通过 AES-256-GCM 与电脑上的该 Agent 直接对话。',
    streaming: '流式生成中...',
    connectStatusTitle: '端到端加密连接状态',
    fingerprintLabel: 'E2EE 密钥指纹（核对防中间人）',
    copyFp: '复制指纹',
    copiedFp: '已复制指纹',
    awayTitle: '离席拦截（Away Guard）',
    awayDesc: '开启后，电脑端收到远端任务或无人值守敏感操作时，会先冻结并推送到手机确认。',
    pairCardTitle: '扫码或粘贴配对邀请',
    pairCardDesc: '扫描桌面端二维码，或粘贴「复制链接」得到的邀请地址。密钥仅留在本地浏览器。',
    pairPlaceholder: 'https://xxx.trycloudflare.com/app.html#room=...&key=...',
    btnScanQr: '摄像头扫码配对',
    btnStopScan: '关闭摄像头',
    btnPairSave: '保存并加密连接',
    btnUnpair: '解除配对并清除密钥',
    btnUnpairConfirm: '再次点击确认清除本机密钥',
    qrFallback: '当前浏览器不支持内置二维码识别，请直接用手机系统相机扫描电脑屏幕二维码（会自动打开配对链接），或在下方粘贴链接。',
    qrNeedCamera: '无法访问摄像头，请检查权限或直接在下方粘贴配对链接。',
    insecureWarn: '当前处于非 HTTPS 环境，浏览器已禁用 WebCrypto 加密。请在电脑端运行 nw-bridge up --tunnel 生成免费 HTTPS 链接扫码。',
    demoTitle: '离线单文件演示 & 主屏幕安装',
    demoDesc: '可把单文件演示直接发到手机体验审批，或在手机浏览器菜单点击「添加到主屏幕」作为 App 使用。',
    openDemoLink: '打开离线演示版 ↗',
    approved: '已批准',
    rejected: '已拒绝',
    running: '运行中',
    completed: '已完成',
    failed: '失败',
    canceled: '已取消',
    pending: '待处理',
    toastApproved: '已加密发送：批准放行',
    toastRejected: '已加密发送：拒绝并拦截',
    toastTaskSent: '已加密派发任务，可在收件箱查看进度',
    toastPaired: '已保存配对信息并建立加密连接',
    toastUnpaired: '已解除配对并擦除本地密钥',
  },
  en: {
    live: 'E2EE',
    connecting: 'Syncing',
    offline: 'Offline',
    liveFull: 'E2EE Encrypted & Connected',
    connectingFull: 'Reconnecting to E2EE relay...',
    offlineFull: 'Not paired with a PC yet',
    awayShort: 'Away',
    awayShortOn: 'Away ON',
    tabInbox: 'Inbox',
    tabDevices: 'Devices',
    tabConnect: 'Connect',
    pendingTitle: 'Pending Approvals',
    historyTitle: 'Recent Activity',
    emptyPending: 'No pending agent requests',
    emptyPendingSub: 'High-risk commands or unattended remote tasks appear here immediately over E2EE.',
    btnSimCard: 'Preview Sample Approval',
    btnGoConnect: 'Connect a PC',
    diffPreview: 'Inspect Diff Preview',
    notePlaceholder: 'Optional note or constraint for the agent',
    quickNotes: ['Run tests first', 'No force push', 'Keep changes scoped', 'Use dry-run'],
    btnReject: 'Reject',
    btnApprove: 'Approve',
    devicesTitle: 'Computers & Shared Agents',
    noDevices: 'No shared PC agents online yet',
    noDevicesSub: 'Pair your PC in the Connect tab and share at least one agent on desktop to see it grouped by computer here.',
    sharedBadge: 'Shared',
    mcpBadge: 'MCP Peer',
    onlineReady: 'Online · Ready',
    selectedBadge: 'Selected',
    modeDispatch: 'Dispatch Task',
    modeChat: 'Direct Chat',
    dispatchPlaceholder: 'Describe the task to dispatch to this agent...',
    chatPlaceholder: 'Message this PC agent directly (E2EE streaming)...',
    btnSendTask: 'Send Encrypted Task',
    btnSendChat: 'Send',
    chatEmpty: 'Messages stream directly to the selected computer over AES-256-GCM.',
    streaming: 'Streaming...',
    connectStatusTitle: 'E2EE Connection',
    fingerprintLabel: 'Key Fingerprint (verify against PC)',
    copyFp: 'Copy',
    copiedFp: 'Fingerprint copied',
    awayTitle: 'Away Guard',
    awayDesc: 'When enabled, incoming remote tasks on your PC pause until approved from your phone.',
    pairCardTitle: 'Scan QR or Paste Invitation',
    pairCardDesc: 'Scan the desktop QR code or paste the pairing link. The E2EE key never leaves this device.',
    pairPlaceholder: 'https://xxx.trycloudflare.com/app.html#room=...&key=...',
    btnScanQr: 'Scan QR with Camera',
    btnStopScan: 'Stop Camera',
    btnPairSave: 'Save & Connect',
    btnUnpair: 'Unpair & Wipe Local Key',
    btnUnpairConfirm: 'Tap again to confirm wiping local key',
    qrFallback: 'In-browser QR detection is unavailable here. Scan the desktop QR directly with your phone camera app, or paste the invitation link below.',
    qrNeedCamera: 'Camera access unavailable. Paste the invitation link below instead.',
    insecureWarn: 'Non-HTTPS context detected: browser WebCrypto E2EE is unavailable. Run `nw-bridge up --tunnel` on PC for instant HTTPS QR pairing.',
    demoTitle: 'Offline Demo & Home Screen App',
    demoDesc: 'Try the standalone single-file demo anytime, or tap Share -> Add to Home Screen to install as a PWA.',
    openDemoLink: 'Open Offline Demo ↗',
    approved: 'Approved',
    rejected: 'Rejected',
    running: 'Running',
    completed: 'Completed',
    failed: 'Failed',
    canceled: 'Canceled',
    pending: 'Pending',
    toastApproved: 'Encrypted approval sent',
    toastRejected: 'Encrypted block sent',
    toastTaskSent: 'Encrypted task dispatched',
    toastPaired: 'Pairing saved — connecting over E2EE',
    toastUnpaired: 'Unpaired and local key wiped',
  },
};

const state = {
  lang: localStorage.getItem(STORAGE_LANG) || (navigator.language?.startsWith('zh') ? 'zh' : 'en'),
  tab: 'inbox', // inbox | devices | connect
  pair: null,
  fingerprint: '',
  conn: 'offline', // offline | connecting | live
  awayMode: false,
  mobileId: `mobile-${Math.random().toString(16).slice(2, 8)}`,
  ws: null,
  seenMsgIds: new Set(),
  items: new Map(), // approvals & dispatched tasks
  peers: new Map(), // MCP presence peers
  catalogs: new Map(), // hostDeviceId -> { deviceId, hostName, hostAgentId, agents: [] }
  selectedAgentKey: null, // "catalog:<deviceId>:<agentId>" or "peer:<agentId>"
  deviceMode: 'dispatch', // dispatch | chat
  chatThreads: new Map(), // agentKey -> [{ id, role: 'me'|'agent', text, streaming, error }]
  activeTurns: new Map(), // turnId -> { agentKey, msgId }
  draftNotes: new Map(),
  draftDeviceInput: '',
  draftPairUrl: '',
  openDiffs: new Set(),
  unpairArm: false,
  scanningQr: false,
  qrNotice: '',
  qrStream: null,
  qrTimer: null,
  reconnectAttempt: 0,
  reconnectTimer: null,
  pingTimer: null,
  toastTimer: null,
};

function t(key) {
  return (I18N[state.lang] || I18N.zh)[key] || key;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg) {
  const el = document.getElementById('m-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function playTactileAlert(level) {
  try {
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    if (navigator.vibrate) {
      navigator.vibrate(level === 'CRITICAL' ? [60, 40, 90] : [35]);
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = level === 'CRITICAL' ? 680 : 520;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // autoplay policy before first gesture — safe to ignore
  }
}

function formatDiffHtml(diff) {
  if (!diff) return '';
  return diff
    .split('\n')
    .map((line) => {
      const safe = escapeHtml(line);
      if (line.startsWith('+') && !line.startsWith('+++')) return `<span class="diff-add">${safe}</span>`;
      if (line.startsWith('-') && !line.startsWith('---')) return `<span class="diff-del">${safe}</span>`;
      if (line.startsWith('@@') || line.startsWith('---') || line.startsWith('+++')) {
        return `<span class="diff-meta">${safe}</span>`;
      }
      return `<span>${safe}</span>\n`;
    })
    .join('');
}

function hydratePairingFromHashOrStorage() {
  if (location.hash && location.hash.includes('room=') && location.hash.includes('key=')) {
    try {
      const parsed = parsePairingInput(location.href);
      localStorage.setItem(STORAGE_PAIR, JSON.stringify(parsed));
      // Immediately scrub E2EE secret key from address bar to prevent screenshot leakage
      history.replaceState(null, '', `${location.pathname}${location.search}`);
      state.pair = parsed;
      return;
    } catch {
      // fall through
    }
  }
  const saved = localStorage.getItem(STORAGE_PAIR);
  if (saved) {
    try {
      state.pair = JSON.parse(saved);
    } catch {
      state.pair = null;
    }
  }
}

async function sendEncrypted(payload) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN || !state.pair) return false;
  const env = await encryptEnvelope({
    roomId: state.pair.roomId,
    senderId: state.mobileId,
    senderRole: 'mobile',
    payload,
    keyB64: state.pair.keyB64,
  });
  state.seenMsgIds.add(env.msgId);
  state.ws.send(JSON.stringify(env));
  return true;
}

async function connectRelay() {
  if (!state.pair || !isSecureCryptoAvailable()) {
    render();
    return;
  }
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  if (state.ws) {
    try {
      state.ws.close();
    } catch {
      // ignore
    }
  }
  state.fingerprint = await keyFingerprint(state.pair.keyB64);
  state.conn = 'connecting';
  render();

  const wsUrl = `${state.pair.relayWsUrl.replace(/\/+$/, '')}/ws/${state.pair.roomId}`;
  const ws = new WebSocket(wsUrl);
  state.ws = ws;

  ws.onopen = async () => {
    state.conn = 'live';
    state.reconnectAttempt = 0;
    if (state.pingTimer) clearInterval(state.pingTimer);
    state.pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 25_000);

    await sendEncrypted({
      kind: 'presence',
      peer: {
        agentId: state.mobileId,
        agentName: 'Mobile Console (PWA)',
        role: 'mobile',
        tool: 'pwa',
        host: 'Phone',
        capabilities: ['approval.operator'],
        lastSeen: Date.now(),
      },
    });
    await sendEncrypted({ kind: 'sync.request' });
    render();
  };

  ws.onmessage = async (event) => {
    let parsed;
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }
    if (parsed.type !== 'cipher' || state.seenMsgIds.has(parsed.msgId)) return;
    state.seenMsgIds.add(parsed.msgId);

    try {
      const payload = await decryptEnvelope(parsed, state.pair.keyB64);
      handleDecrypted(payload, parsed);
    } catch {
      // wrong key or tampered envelope — drop silently
    }
  };

  ws.onclose = () => {
    if (state.pingTimer) {
      clearInterval(state.pingTimer);
      state.pingTimer = null;
    }
    if (state.ws !== ws) return;
    state.conn = state.pair ? 'connecting' : 'offline';
    render();
    if (state.pair) {
      const delay = Math.min(8000, 600 * 2 ** state.reconnectAttempt++);
      state.reconnectTimer = setTimeout(() => connectRelay(), delay);
    }
  };
}

function listAllTargets() {
  const groups = new Map();

  for (const [, cat] of state.catalogs) {
    const key = cat.hostName || cat.deviceId || 'PC';
    if (!groups.has(key)) {
      groups.set(key, { hostName: key, deviceId: cat.deviceId || '', agents: [] });
    }
    const g = groups.get(key);
    for (const a of cat.agents || []) {
      g.agents.push({
        key: `catalog:${cat.deviceId}:${a.id}`,
        kind: 'catalog',
        id: a.id,
        name: a.name,
        provider: a.provider || 'agent',
        hostName: key,
        deviceId: cat.deviceId,
        hostAgentId: cat.hostAgentId,
        capabilities: a.capabilities || [],
        supportsChat: true,
      });
    }
  }

  for (const [, p] of state.peers) {
    const key = p.host || 'PC';
    if (!groups.has(key)) {
      groups.set(key, { hostName: key, deviceId: '', agents: [] });
    }
    const g = groups.get(key);
    g.agents.push({
      key: `peer:${p.agentId}`,
      kind: 'peer',
      id: p.agentId,
      name: p.agentName || p.agentId,
      provider: p.tool || 'mcp',
      hostName: key,
      deviceId: '',
      hostAgentId: p.agentId,
      capabilities: p.capabilities || [],
      supportsChat: false,
    });
  }

  return Array.from(groups.values());
}

function findSelectedTarget(groups) {
  const flat = groups.flatMap((g) => g.agents);
  if (flat.length === 0) return null;
  const found = flat.find((a) => a.key === state.selectedAgentKey);
  if (found) return found;
  state.selectedAgentKey = flat[0].key;
  return flat[0];
}

function handleDecrypted(payload, envelope = {}) {
  switch (payload.kind) {
    case 'presence':
      if (payload.peer?.agentId && payload.peer.role !== 'mobile' && payload.peer.tool !== 'daemon') {
        state.peers.set(payload.peer.agentId, { ...payload.peer, lastSeen: Date.now() });
      }
      break;
    case 'agent.catalog': {
      const devId = payload.deviceId || envelope.senderId || 'host';
      state.catalogs.set(devId, {
        deviceId: devId,
        hostName: payload.hostName || 'PC Host',
        hostAgentId: envelope.senderId || `host-${devId}`,
        agents: Array.isArray(payload.agents) ? payload.agents : [],
        updatedAt: Date.now(),
      });
      break;
    }
    case 'away.mode':
      if (envelope.senderRole === 'mobile' || envelope.senderRole === 'host') {
        state.awayMode = Boolean(payload.enabled);
      }
      break;
    case 'sync.snapshot':
      if (Array.isArray(payload.peers)) {
        for (const p of payload.peers) {
          if (p.role !== 'mobile' && p.tool !== 'daemon') {
            state.peers.set(p.agentId, { ...p, lastSeen: Date.now() });
          }
        }
      }
      if (Array.isArray(payload.items)) {
        for (const item of payload.items) state.items.set(item.id, item);
      }
      if (typeof payload.awayMode === 'boolean') state.awayMode = payload.awayMode;
      break;
    case 'approval.request':
      if (
        payload.item?.id &&
        (!envelope.senderId || payload.item.senderId === envelope.senderId || envelope.senderRole === 'host')
      ) {
        const isNew = !state.items.has(payload.item.id);
        state.items.set(payload.item.id, payload.item);
        if (isNew && payload.item.state === 'pending') {
          playTactileAlert(payload.item.riskLevel);
        }
      }
      break;
    case 'approval.decision':
      if (
        (envelope.senderRole === 'mobile' || envelope.senderRole === 'host') &&
        payload.taskId &&
        state.items.has(payload.taskId)
      ) {
        const cur = state.items.get(payload.taskId);
        state.items.set(payload.taskId, {
          ...cur,
          state: payload.state,
          decisionNote: payload.decisionNote ?? cur.decisionNote,
          updatedAt: Date.now(),
        });
      }
      break;
    case 'task.submit':
      if (payload.item?.id) state.items.set(payload.item.id, payload.item);
      break;
    case 'task.update':
      if (payload.taskId && state.items.has(payload.taskId)) {
        const cur = state.items.get(payload.taskId);
        const authorized =
          !envelope.senderId ||
          cur.targetPeer === envelope.senderId ||
          cur.hostAgentId === envelope.senderId ||
          envelope.senderRole === 'host';
        if (authorized) {
          state.items.set(payload.taskId, {
            ...cur,
            state: payload.state,
            result: payload.result ?? cur.result,
            decisionNote: payload.decisionNote ?? cur.decisionNote,
            updatedAt: Date.now(),
          });
        }
      }
      break;
    case 'task.cancel':
      if (payload.taskId && state.items.has(payload.taskId)) {
        const cur = state.items.get(payload.taskId);
        state.items.set(payload.taskId, { ...cur, state: 'canceled', updatedAt: Date.now() });
      }
      break;
    case 'chat.turn.delta': {
      const turn = state.activeTurns.get(payload.turnId);
      if (turn && payload.delta) {
        const list = state.chatThreads.get(turn.agentKey) || [];
        const msg = list.find((m) => m.id === turn.msgId);
        if (msg) msg.text += payload.delta;
      }
      break;
    }
    case 'chat.turn.done': {
      const turn = state.activeTurns.get(payload.turnId);
      if (turn) {
        state.activeTurns.delete(payload.turnId);
        const list = state.chatThreads.get(turn.agentKey) || [];
        const msg = list.find((m) => m.id === turn.msgId);
        if (msg) {
          msg.streaming = false;
          if (payload.ok) msg.text = payload.content || msg.text || '(done)';
          else {
            msg.error = true;
            msg.text = payload.error || 'Agent execution failed.';
          }
        }
      }
      break;
    }
    default:
      break;
  }
  render();
}

async function decide(taskId, approved) {
  const item = state.items.get(taskId);
  if (!item || item.state !== 'pending') return;
  const noteInput = document.querySelector(`[data-note-for="${taskId}"]`);
  const note = noteInput ? noteInput.value.trim() : state.draftNotes.get(taskId) || '';
  const nextState = approved ? 'approved' : 'rejected';

  state.draftNotes.delete(taskId);
  state.items.set(taskId, {
    ...item,
    state: nextState,
    decisionNote: note || null,
    updatedAt: Date.now(),
  });
  render();
  showToast(approved ? t('toastApproved') : t('toastRejected'));

  if (!item._simulated) {
    await sendEncrypted({
      kind: 'approval.decision',
      taskId,
      state: nextState,
      decisionNote: note || null,
      decidedBy: state.mobileId,
      ts: Date.now(),
    });
  }
}

function injectSimulatedCard() {
  const id = crypto.randomUUID ? crypto.randomUUID() : `sim-${Date.now()}`;
  state.items.set(id, {
    id,
    kind: 'approval',
    senderId: 'codex-local',
    title:
      state.lang === 'zh'
        ? '强制推送 main 分支并清理生产缓存目录'
        : 'Force-push main branch & purge prod build cache',
    riskLevel: 'CRITICAL',
    state: 'pending',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    _simulated: true,
    payload: {
      agentName: 'Codex CLI · Demo',
      host: 'Laptop-Win11',
      summary:
        state.lang === 'zh'
          ? '本机 Agent 完成鉴权模块重构，请求执行 force push 并递归删除构建缓存。可展开 Diff、填备注后测试批准或拒绝。'
          : 'Local agent finished auth refactor and requested force-push + recursive delete. Inspect diff, add note, and test Approve/Reject.',
      command: 'git push --force origin main && rm -rf ./dist/prod-cache',
      diff: '--- a/src/auth.ts\n+++ b/src/auth.ts\n@@ -12,2 +12,3 @@\n-  return legacyVerify(jwt);\n+  return verifyEd25519(jwt, { strict: true });',
      risk: {
        level: 'CRITICAL',
        reasons: [
          { label: 'Force push or hard git reset', labelZh: 'Git 强制推送或硬重置' },
          { label: 'Recursive / force file deletion', labelZh: '递归或强制删除文件' },
        ],
      },
    },
  });
  playTactileAlert('CRITICAL');
  render();
}

function stopQrScanner() {
  state.scanningQr = false;
  if (state.qrTimer) {
    clearInterval(state.qrTimer);
    state.qrTimer = null;
  }
  if (state.qrStream) {
    for (const track of state.qrStream.getTracks()) track.stop();
    state.qrStream = null;
  }
}

async function startQrScanner() {
  state.qrNotice = '';
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    state.qrNotice = t('qrFallback');
    render();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    state.qrStream = stream;
    state.scanningQr = true;
    render();
    const video = document.getElementById('m-qr-video');
    if (video) {
      video.srcObject = stream;
      await video.play().catch(() => {});
    }
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    state.qrTimer = setInterval(async () => {
      if (!video || video.readyState < 2) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length > 0 && codes[0].rawValue) {
          const parsed = parsePairingInput(codes[0].rawValue);
          stopQrScanner();
          localStorage.setItem(STORAGE_PAIR, JSON.stringify(parsed));
          state.pair = parsed;
          const pairEl = document.getElementById('pair-url-input');
      if (pairEl) pairEl.value = '';
      state.draftPairUrl = '';
          showToast(t('toastPaired'));
          connectRelay();
        }
      } catch {
        // keep scanning
      }
    }, 350);
  } catch {
    stopQrScanner();
    state.qrNotice = t('qrNeedCamera');
    render();
  }
}

function renderInboxTab() {
  const all = Array.from(state.items.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const pending = all.filter((i) => i.kind === 'approval' && i.state === 'pending');
  const history = all.filter((i) => !(i.kind === 'approval' && i.state === 'pending')).slice(0, 25);

  let html = `
    <div class="m-section-head">
      <span class="m-section-title">${escapeHtml(t('pendingTitle'))} (${pending.length})</span>
      ${pending.length === 0 ? '' : `<span class="m-pill crimson">${pending.length}</span>`}
    </div>
  `;

  if (pending.length === 0) {
    html += `
      <div class="m-empty">
        <div style="font-size:15px;font-weight:700;color:var(--text)">${escapeHtml(t('emptyPending'))}</div>
        <div style="font-size:12.5px;max-width:300px">${escapeHtml(t('emptyPendingSub'))}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px">
          <button class="m-btn m-btn-sm" id="btn-sim-card" type="button">${escapeHtml(t('btnSimCard'))}</button>
          ${!state.pair ? `<button class="m-btn m-btn-sm m-btn-primary" id="btn-go-connect" type="button">${escapeHtml(t('btnGoConnect'))}</button>` : ''}
        </div>
      </div>
    `;
  } else {
    for (const item of pending) {
      const p = item.payload || {};
      const level = item.riskLevel || 'MEDIUM';
      const pillClass =
        level === 'CRITICAL' ? 'crimson' : level === 'HIGH' ? 'amber' : level === 'MEDIUM' ? 'cyan' : 'emerald';
      const reasons = (p.risk?.reasons || [])
        .map(
          (r) =>
            `<span class="m-pill ${pillClass}">${escapeHtml(state.lang === 'zh' ? r.labelZh || r.label : r.label)}</span>`,
        )
        .join('');
      const quickBtns = t('quickNotes')
        .map(
          (q) =>
            `<button class="m-chip-btn" type="button" data-quick-note="${escapeHtml(q)}" data-target="${escapeHtml(item.id)}">${escapeHtml(q)}</button>`,
        )
        .join('');

      html += `
        <article class="m-risk-card ${escapeHtml(level)}">
          <div class="m-row-between">
            <span class="m-pill ${pillClass}">${escapeHtml(level)}</span>
            <span class="m-risk-agent">${escapeHtml(p.agentName || item.senderId)} · ${escapeHtml(p.host || 'PC')} ${item.createdAt ? `· ${formatTime(item.createdAt)}` : ''}</span>
          </div>
          <h3 class="m-risk-title">${escapeHtml(item.title)}</h3>
          ${p.summary ? `<p class="m-risk-summary">${escapeHtml(p.summary)}</p>` : ''}
          ${reasons ? `<div class="m-chips">${reasons}</div>` : ''}
          ${p.command ? `<div class="m-codebox">$ ${escapeHtml(p.command)}</div>` : ''}
          ${
            p.diff
              ? `<details class="m-details" data-diff-for="${escapeHtml(item.id)}" ${state.openDiffs.has(item.id) ? 'open' : ''}>
                   <summary>${escapeHtml(t('diffPreview'))}</summary>
                   <div class="m-codebox">${formatDiffHtml(p.diff)}</div>
                 </details>`
              : ''
          }
          <input class="m-input" data-note-for="${escapeHtml(item.id)}" value="${escapeHtml(state.draftNotes.get(item.id) || '')}" placeholder="${escapeHtml(t('notePlaceholder'))}" />
          <div class="m-chips">${quickBtns}</div>
          <div class="m-action-grid">
            <button class="m-btn m-btn-reject" type="button" data-decide="reject" data-id="${escapeHtml(item.id)}">✕ ${escapeHtml(t('btnReject'))}</button>
            <button class="m-btn m-btn-approve" type="button" data-decide="approve" data-id="${escapeHtml(item.id)}">✓ ${escapeHtml(t('btnApprove'))}</button>
          </div>
        </article>
      `;
    }
  }

  if (history.length > 0) {
    html += `
      <div class="m-section-head" style="margin-top:4px">
        <span class="m-section-title">${escapeHtml(t('historyTitle'))} (${history.length})</span>
      </div>
    `;
    for (const item of history) {
      const badgeClass =
        item.state === 'approved' || item.state === 'completed'
          ? 'emerald'
          : item.state === 'rejected' || item.state === 'failed'
            ? 'crimson'
            : item.state === 'running'
              ? 'amber'
              : 'cyan';
      const detail = item.result?.output || item.decisionNote || item.payload?.command || '';
      html += `
        <div class="m-history-item">
          <div class="m-history-top">
            <div class="m-history-title">${escapeHtml(item.title)}</div>
            <span class="m-pill ${badgeClass}">${escapeHtml(t(item.state) || item.state)}</span>
          </div>
          ${detail ? `<div class="m-history-detail">${escapeHtml(detail.slice(0, 220))}</div>` : ''}
        </div>
      `;
    }
  }

  return html;
}

function renderDevicesTab() {
  const groups = listAllTargets();
  const totalAgents = groups.reduce((acc, g) => acc + g.agents.length, 0);
  const selected = findSelectedTarget(groups);

  let html = `
    <div class="m-section-head">
      <span class="m-section-title">${escapeHtml(t('devicesTitle'))} (${totalAgents})</span>
    </div>
  `;

  if (groups.length === 0 || totalAgents === 0) {
    html += `
      <div class="m-empty">
        <div style="font-size:15px;font-weight:700;color:var(--text)">${escapeHtml(t('noDevices'))}</div>
        <div style="font-size:12.5px;max-width:300px">${escapeHtml(t('noDevicesSub'))}</div>
        ${!state.pair ? `<button class="m-btn m-btn-sm m-btn-primary" id="btn-go-connect" type="button" style="margin-top:6px">${escapeHtml(t('btnGoConnect'))}</button>` : ''}
      </div>
    `;
    return html;
  }

  for (const g of groups) {
    html += `
      <section class="m-host-card">
        <div class="m-row-between">
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            <span class="m-dot live"></span>
            <strong style="font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(g.hostName)}</strong>
          </div>
          ${g.deviceId ? `<span class="m-pill mono">${escapeHtml(g.deviceId)}</span>` : '<span class="m-pill emerald">E2EE</span>'}
        </div>
        <div style="display:flex;flex-direction:column;gap:7px">
          ${g.agents
            .map((a) => {
              const isSel = selected?.key === a.key;
              return `
                <button class="m-agent-row ${isSel ? 'selected' : ''}" type="button" data-select-agent="${escapeHtml(a.key)}">
                  <div class="m-agent-info">
                    <div class="m-agent-name">${escapeHtml(a.name)}</div>
                    <div class="m-agent-meta">${escapeHtml(a.provider)} · ${escapeHtml(t('onlineReady'))}</div>
                  </div>
                  <span class="m-pill ${isSel ? 'cyan' : a.kind === 'catalog' ? 'emerald' : ''}">
                    ${escapeHtml(isSel ? t('selectedBadge') : a.kind === 'catalog' ? t('sharedBadge') : t('mcpBadge'))}
                  </span>
                </button>
              `;
            })
            .join('')}
        </div>
      </section>
    `;
  }

  if (selected) {
    const canChat = selected.supportsChat;
    if (!canChat && state.deviceMode === 'chat') state.deviceMode = 'dispatch';
    const thread = state.chatThreads.get(selected.key) || [];

    html += `
      <section class="m-card" style="border-color:rgba(56,189,248,0.34)">
        <div class="m-row-between">
          <strong style="font-size:14px">${escapeHtml(selected.name)}</strong>
          <span class="m-pill cyan">${escapeHtml(selected.hostName)}</span>
        </div>

        ${
          canChat
            ? `<div class="m-segment">
                 <button type="button" class="${state.deviceMode === 'dispatch' ? 'active' : ''}" data-dev-mode="dispatch">${escapeHtml(t('modeDispatch'))}</button>
                 <button type="button" class="${state.deviceMode === 'chat' ? 'active' : ''}" data-dev-mode="chat">${escapeHtml(t('modeChat'))}</button>
               </div>`
            : ''
        }

        ${
          state.deviceMode === 'chat'
            ? `<div class="m-chat-log" id="m-chat-log">
                 ${
                   thread.length === 0
                     ? `<div style="font-size:12px;color:var(--muted);padding:4px 0">${escapeHtml(t('chatEmpty'))}</div>`
                     : thread
                         .map(
                           (m) =>
                             `<div class="m-bubble ${m.role === 'me' ? 'me' : 'agent'} ${m.error ? 'err' : ''}">${escapeHtml(m.text || (m.streaming ? t('streaming') : '...'))}</div>`,
                         )
                         .join('')
                 }
               </div>`
            : ''
        }

        <textarea id="device-prompt-input" class="m-input" placeholder="${escapeHtml(state.deviceMode === 'chat' ? t('chatPlaceholder') : t('dispatchPlaceholder'))}">${escapeHtml(state.draftDeviceInput)}</textarea>
        <button id="btn-device-send" class="m-btn m-btn-primary" type="button">
          ${escapeHtml(state.deviceMode === 'chat' ? t('btnSendChat') : t('btnSendTask'))}
        </button>
      </section>
    `;
  }

  return html;
}

function renderConnectTab() {
  const hostNames = Array.from(state.catalogs.values())
    .map((c) => c.hostName)
    .filter(Boolean);
  const connText = state.conn === 'live' ? t('liveFull') : state.conn === 'connecting' ? t('connectingFull') : t('offlineFull');
  const dotClass = state.conn === 'live' ? 'live' : state.conn === 'connecting' ? 'warn' : '';

  return `
    <section class="m-card">
      <div class="m-row-between">
        <strong style="font-size:14.5px">${escapeHtml(t('connectStatusTitle'))}</strong>
        <span class="m-pill ${state.conn === 'live' ? 'emerald' : state.conn === 'connecting' ? 'amber' : ''}">
          <span class="m-dot ${dotClass}"></span>
          ${escapeHtml(t(state.conn))}
        </span>
      </div>
      <div style="font-size:12.5px;color:var(--muted)">
        ${escapeHtml(connText)}${hostNames.length ? ` · ${escapeHtml(hostNames.join(', '))}` : ''}
      </div>
      <div style="font-size:11.5px;color:var(--muted)">${escapeHtml(t('fingerprintLabel'))}</div>
      <div class="m-fp-box">
        <span class="m-fp-code mono">${escapeHtml(state.fingerprint || '---- ---- ---- ----')}</span>
        ${state.fingerprint ? `<button id="btn-copy-fp" class="m-btn m-btn-sm" type="button">${escapeHtml(t('copyFp'))}</button>` : ''}
      </div>
    </section>

    <section class="m-card">
      <div class="m-switch-row">
        <div style="min-width:0">
          <div style="font-weight:700;font-size:14.5px">${escapeHtml(t('awayTitle'))}</div>
          <div style="font-size:12.5px;color:var(--muted);margin-top:2px">${escapeHtml(t('awayDesc'))}</div>
        </div>
        <button id="btn-away-switch" class="m-switch ${state.awayMode ? 'on' : ''}" type="button" role="switch" aria-checked="${state.awayMode}" aria-label="${escapeHtml(t('awayTitle'))}"></button>
      </div>
    </section>

    <section class="m-card" style="border-color:rgba(56,189,248,0.3)">
      <strong style="font-size:14.5px">${escapeHtml(t('pairCardTitle'))}</strong>
      <div style="font-size:12.5px;color:var(--muted)">${escapeHtml(t('pairCardDesc'))}</div>

      ${
        state.scanningQr
          ? `<div class="m-qr-box"><video id="m-qr-video" playsinline muted></video><div class="m-qr-frame"></div></div>
             <button id="btn-stop-qr" class="m-btn" type="button">${escapeHtml(t('btnStopScan'))}</button>`
          : `<button id="btn-scan-qr" class="m-btn" type="button">📷 ${escapeHtml(t('btnScanQr'))}</button>`
      }
      ${state.qrNotice ? `<div class="m-banner cyan">${escapeHtml(state.qrNotice)}</div>` : ''}

      <input id="pair-url-input" class="m-input mono" value="${escapeHtml(state.draftPairUrl)}" placeholder="${escapeHtml(t('pairPlaceholder'))}" />
      <div id="pair-error" style="font-size:12px;color:#f87171"></div>
      <button id="btn-pair-save" class="m-btn m-btn-primary" type="button">${escapeHtml(t('btnPairSave'))}</button>
      ${
        state.pair
          ? `<button id="btn-pair-clear" class="m-btn m-btn-reject" type="button">${escapeHtml(state.unpairArm ? t('btnUnpairConfirm') : t('btnUnpair'))}</button>`
          : ''
      }
    </section>

    <section class="m-card">
      <strong style="font-size:14px">${escapeHtml(t('demoTitle'))}</strong>
      <div style="font-size:12.5px;color:var(--muted)">${escapeHtml(t('demoDesc'))}</div>
      <a class="m-btn m-btn-sm" href="/mobile-demo.html" style="text-decoration:none;width:fit-content">${escapeHtml(t('openDemoLink'))}</a>
    </section>
  `;
}

function render() {
  // Preserve active input focus & drafts across live WS renders
  const activeEl = document.activeElement;
  const activeId = activeEl?.id || null;
  const activeNoteId = activeEl?.dataset?.noteFor || null;
  const selStart = activeEl && 'selectionStart' in activeEl ? activeEl.selectionStart : null;
  const selEnd = activeEl && 'selectionEnd' in activeEl ? activeEl.selectionEnd : null;

  document.querySelectorAll('[data-note-for]').forEach((inp) => {
    state.draftNotes.set(inp.dataset.noteFor, inp.value);
  });
  const devInput = document.getElementById('device-prompt-input');
  if (devInput) state.draftDeviceInput = devInput.value;
  const pairInput = document.getElementById('pair-url-input');
  if (pairInput) state.draftPairUrl = pairInput.value;
  document.querySelectorAll('details[data-diff-for]').forEach((det) => {
    if (det.open) state.openDiffs.add(det.dataset.diffFor);
    else state.openDiffs.delete(det.dataset.diffFor);
  });

  // Update header & tab badges
  const dot = document.getElementById('conn-dot');
  const label = document.getElementById('conn-label');
  const connPill = document.getElementById('hdr-conn-pill');
  const awayPill = document.getElementById('btn-away-pill');
  const langBtn = document.getElementById('btn-lang');

  const dotClass = state.conn === 'live' ? 'live' : state.conn === 'connecting' ? 'warn' : '';
  dot.className = `m-dot ${dotClass}`;
  label.textContent = t(state.conn);
  connPill.className = `m-pill ${state.conn === 'live' ? 'emerald' : state.conn === 'connecting' ? 'amber' : ''}`;
  awayPill.textContent = state.awayMode ? t('awayShortOn') : t('awayShort');
  awayPill.className = `m-away-badge ${state.awayMode ? 'on' : ''}`;
  langBtn.textContent = state.lang === 'zh' ? 'EN' : '中文';

  const pendingCount = Array.from(state.items.values()).filter((i) => i.kind === 'approval' && i.state === 'pending').length;
  const totalAgents = listAllTargets().reduce((acc, g) => acc + g.agents.length, 0);

  document.getElementById('tab-inbox-label').textContent = t('tabInbox');
  document.getElementById('tab-devices-label').textContent = t('tabDevices');
  document.getElementById('tab-connect-label').textContent = t('tabConnect');

  const inboxBadge = document.getElementById('badge-inbox');
  inboxBadge.textContent = String(pendingCount);
  inboxBadge.classList.toggle('hidden', pendingCount === 0);

  const devBadge = document.getElementById('badge-devices');
  devBadge.textContent = String(totalAgents);
  devBadge.classList.toggle('hidden', totalAgents === 0);

  document.getElementById('dot-connect').className = `m-tab-dot ${dotClass}`;

  document.querySelectorAll('.m-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  });

  let html = '';
  if (!isSecureCryptoAvailable()) {
    html += `<div class="m-banner">${escapeHtml(t('insecureWarn'))}</div>`;
  }
  if (state.tab === 'inbox') html += renderInboxTab();
  else if (state.tab === 'devices') html += renderDevicesTab();
  else html += renderConnectTab();

  const main = document.getElementById('m-main');
  main.innerHTML = html;
  bindDynamicEvents();

  const chatLog = document.getElementById('m-chat-log');
  if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;

  // Restore focus seamlessly
  let restored = null;
  if (activeNoteId) restored = document.querySelector(`[data-note-for="${activeNoteId}"]`);
  else if (activeId === 'device-prompt-input' || activeId === 'pair-url-input') restored = document.getElementById(activeId);
  if (restored) {
    restored.focus();
    if (selStart !== null && selEnd !== null) {
      try {
        restored.setSelectionRange(selStart, selEnd);
      } catch {
        // ignore
      }
    }
  }
}

function bindDynamicEvents() {
  document.getElementById('btn-sim-card')?.addEventListener('click', injectSimulatedCard);
  document.getElementById('btn-go-connect')?.addEventListener('click', () => {
    state.tab = 'connect';
    render();
  });

  document.querySelectorAll('[data-note-for]').forEach((inp) => {
    inp.addEventListener('input', () => state.draftNotes.set(inp.dataset.noteFor, inp.value));
  });

  document.querySelectorAll('[data-quick-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      const input = document.querySelector(`[data-note-for="${targetId}"]`);
      if (input) {
        input.value = btn.dataset.quickNote;
        state.draftNotes.set(targetId, btn.dataset.quickNote);
      }
    });
  });

  document.querySelectorAll('[data-decide]').forEach((btn) => {
    btn.addEventListener('click', () => decide(btn.dataset.id, btn.dataset.decide === 'approve'));
  });

  document.querySelectorAll('[data-select-agent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedAgentKey = btn.dataset.selectAgent;
      render();
    });
  });

  document.querySelectorAll('[data-dev-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.deviceMode = btn.dataset.devMode;
      render();
    });
  });

  document.getElementById('device-prompt-input')?.addEventListener('input', (e) => {
    state.draftDeviceInput = e.target.value;
  });

  document.getElementById('btn-device-send')?.addEventListener('click', async () => {
    const groups = listAllTargets();
    const selected = findSelectedTarget(groups);
    const prompt = state.draftDeviceInput.trim();
    if (!selected || !prompt) return;

    const devEl = document.getElementById('device-prompt-input');
    if (devEl) devEl.value = '';
    state.draftDeviceInput = '';

    if (state.deviceMode === 'chat' && selected.supportsChat) {
      const turnId = crypto.randomUUID ? crypto.randomUUID() : `turn-${Date.now()}`;
      const list = state.chatThreads.get(selected.key) || [];
      const userMsg = { id: `u-${turnId}`, role: 'me', text: prompt, streaming: false };
      const botMsg = { id: `a-${turnId}`, role: 'agent', text: '', streaming: true };
      list.push(userMsg, botMsg);
      state.chatThreads.set(selected.key, list);
      state.activeTurns.set(turnId, { agentKey: selected.key, msgId: botMsg.id });
      render();

      const history = list
        .filter((m) => !m.streaming && !m.error && m.text)
        .slice(-10)
        .map((m) => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text }));

      await sendEncrypted({
        kind: 'chat.turn.request',
        turnId,
        agentId: selected.id,
        messages: history,
        systemPrompt: 'Replying to paired NodeWeare Mobile client. Be concise and actionable.',
      });
    } else {
      const task = {
        id: crypto.randomUUID ? crypto.randomUUID() : `task-${Date.now()}`,
        kind: 'task',
        senderId: state.mobileId,
        targetPeer: selected.id,
        hostAgentId: selected.hostAgentId,
        title: `${selected.name}: ${prompt.slice(0, 56)}`,
        riskLevel: 'LOW',
        state: 'pending',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        payload: { capability: 'task.review', instructions: prompt, context: { origin: 'mobile-pwa' } },
      };
      state.items.set(task.id, task);
      await sendEncrypted({ kind: 'task.submit', item: task });
      state.tab = 'inbox';
      showToast(t('toastTaskSent'));
      render();
    }
  });

  document.getElementById('btn-copy-fp')?.addEventListener('click', async () => {
    if (!state.fingerprint) return;
    await navigator.clipboard?.writeText(state.fingerprint).catch(() => {});
    showToast(t('copiedFp'));
  });

  document.getElementById('btn-away-switch')?.addEventListener('click', async () => {
    state.awayMode = !state.awayMode;
    render();
    await sendEncrypted({ kind: 'away.mode', enabled: state.awayMode, ts: Date.now() });
  });

  document.getElementById('btn-scan-qr')?.addEventListener('click', startQrScanner);
  document.getElementById('btn-stop-qr')?.addEventListener('click', () => {
    stopQrScanner();
    render();
  });

  document.getElementById('pair-url-input')?.addEventListener('input', (e) => {
    state.draftPairUrl = e.target.value;
  });

  document.getElementById('btn-pair-save')?.addEventListener('click', () => {
    const val = document.getElementById('pair-url-input')?.value || state.draftPairUrl || '';
    try {
      const parsed = parsePairingInput(val);
      stopQrScanner();
      localStorage.setItem(STORAGE_PAIR, JSON.stringify(parsed));
      state.pair = parsed;
      const pairEl = document.getElementById('pair-url-input');
      if (pairEl) pairEl.value = '';
      state.draftPairUrl = '';
      state.unpairArm = false;
      showToast(t('toastPaired'));
      connectRelay();
    } catch (err) {
      const errEl = document.getElementById('pair-error');
      if (errEl) errEl.textContent = err.message;
    }
  });

  document.getElementById('btn-pair-clear')?.addEventListener('click', () => {
    if (!state.unpairArm) {
      state.unpairArm = true;
      render();
      return;
    }
    stopQrScanner();
    localStorage.removeItem(STORAGE_PAIR);
    state.pair = null;
    state.fingerprint = '';
    state.conn = 'offline';
    state.unpairArm = false;
    state.peers.clear();
    state.catalogs.clear();
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
    try {
      state.ws?.close();
    } catch {
      // ignore
    }
    state.ws = null;
    showToast(t('toastUnpaired'));
    render();
  });
}

// Static shell bindings
document.getElementById('btn-lang')?.addEventListener('click', () => {
  state.lang = state.lang === 'zh' ? 'en' : 'zh';
  localStorage.setItem(STORAGE_LANG, state.lang);
  render();
});

document.getElementById('btn-away-pill')?.addEventListener('click', () => {
  state.tab = 'connect';
  render();
});

document.querySelectorAll('.m-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (state.tab === 'connect' && btn.dataset.tab !== 'connect') {
      stopQrScanner();
      state.unpairArm = false;
    }
    state.tab = btn.dataset.tab;
    render();
  });
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.pair && (!state.ws || state.ws.readyState !== WebSocket.OPEN)) {
    connectRelay();
  }
});

if ('serviceWorker' in navigator && isSecureCryptoAvailable()) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

hydratePairingFromHashOrStorage();
if (state.pair) connectRelay();
else render();
