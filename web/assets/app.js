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
    brand: 'NodeWeare',
    live: 'E2EE 已加密连接',
    connecting: '连接中...',
    offline: '未配对',
    awayOn: '离席拦截: 开',
    awayOff: '离席拦截: 关',
    tabApprovals: '红线审批',
    tabNodes: '在线节点',
    tabQuota: '额度兑换',
    pendingTitle: '待处理审批',
    historyTitle: '最近记录',
    emptyPending: '当前没有卡住的 Agent 任务',
    emptyPendingSub: '当电脑上的 Codex / Claude Code 触发高危操作或请求拍板时，审批卡会实时推到这里。',
    btnSimCard: '预览模拟高危卡片',
    btnApprove: '批准放行',
    btnReject: '拒绝并拦截',
    notePlaceholder: '可选：补充给 AI 的指令（如：先跑测试 / 不要强推）',
    quickNotes: ['先跑测试再提交', '禁止 force push', '仅修改当前文件', '改用 dry-run 验证'],
    noPeers: '暂未检测到在线电脑 Agent',
    noPeersSub: '在电脑终端运行 nw-bridge mcp 或 npm run demo 后，节点会自动出现在这里。',
    dispatchTitle: '从手机直接派发任务',
    dispatchTarget: '目标电脑 Agent',
    dispatchInput: '输入要委派给该 Agent 的任务说明...',
    dispatchBtn: '加密派发任务',
    pairTitle: '配对电脑端 NodeWeare Bridge',
    pairDesc: '粘贴电脑终端生成的配对链接（密钥仅存本地浏览器，不经过中继服务器）。',
    pairPlaceholder: 'https://xxx.trycloudflare.com/app.html#room=...&key=...',
    pairSave: '保存并连接',
    pairClear: '断开并清除本机密钥',
    quotaTitle: '公网中继额度与兑换',
    quotaFree: '本月免费中继',
    quotaPack: '永久加油包剩余',
    quotaPro: 'Pro 订阅状态',
    redeemPlaceholder: '输入兑换码，如 NWB-PACK5K-...',
    redeemBtn: '立即兑换',
    insecureWarn: '检测到非 HTTPS 环境，浏览器已禁用 WebCrypto 端到端加密。请在电脑端使用 `nw-bridge up --tunnel` 生成免费 HTTPS 链接扫码。',
    approved: '已批准',
    rejected: '已拒绝',
    completed: '已完成',
    failed: '失败',
    canceled: '已取消',
    pending: '待处理',
  },
  en: {
    brand: 'NodeWeare',
    live: 'E2EE Connected',
    connecting: 'Connecting...',
    offline: 'Not Paired',
    awayOn: 'Away Guard: ON',
    awayOff: 'Away Guard: OFF',
    tabApprovals: 'Approvals',
    tabNodes: 'Nodes',
    tabQuota: 'Quota',
    pendingTitle: 'Pending Approvals',
    historyTitle: 'Audit Trail',
    emptyPending: 'No blocked agents right now',
    emptyPendingSub: 'When Codex, Claude Code, or local agents hit a risky step or need a decision, an E2EE card appears here instantly.',
    btnSimCard: 'Preview Sample Risk Card',
    btnApprove: 'Approve',
    btnReject: 'Reject & Block',
    notePlaceholder: 'Optional guidance for agent (e.g. run tests first, no force push)',
    quickNotes: ['Run tests first', 'No force push', 'Keep changes scoped', 'Use dry-run'],
    noPeers: 'No online PC agents detected yet',
    noPeersSub: 'Run `nw-bridge mcp` or `npm run demo` on your computer to see live paired agents.',
    dispatchTitle: 'Dispatch Task from Phone',
    dispatchTarget: 'Target PC Agent',
    dispatchInput: 'Describe the bounded task to hand off...',
    dispatchBtn: 'Send Encrypted Task',
    pairTitle: 'Pair with Desktop Bridge',
    pairDesc: 'Paste the pairing URL from your PC terminal. The E2EE key stays strictly inside your browser.',
    pairPlaceholder: 'https://xxx.trycloudflare.com/app.html#room=...&key=...',
    pairSave: 'Save & Connect',
    pairClear: 'Disconnect & Wipe Local Key',
    quotaTitle: 'Cloud Relay Quota & Redeem',
    quotaFree: 'Free Monthly Quota',
    quotaPack: 'Non-Expiring Pack Credits',
    quotaPro: 'Pro Status',
    redeemPlaceholder: 'Enter redeem code e.g. NWB-PACK5K-...',
    redeemBtn: 'Redeem Code',
    insecureWarn: 'Non-HTTPS context detected: browser WebCrypto E2EE is unavailable. Run `nw-bridge up --tunnel` on PC for instant free HTTPS pairing.',
    approved: 'Approved',
    rejected: 'Rejected',
    completed: 'Completed',
    failed: 'Failed',
    canceled: 'Canceled',
    pending: 'Pending',
  },
};

const state = {
  lang: localStorage.getItem(STORAGE_LANG) || (navigator.language?.startsWith('zh') ? 'zh' : 'en'),
  tab: 'approvals',
  pair: null,
  fingerprint: '',
  conn: 'offline', // offline | connecting | live
  awayMode: false,
  mobileId: `mobile-${Math.random().toString(16).slice(2, 8)}`,
  ws: null,
  seenMsgIds: new Set(),
  items: new Map(),
  peers: new Map(),
  draftNotes: new Map(),
  openDiffs: new Set(),
  quota: null,
  showPairPanel: false,
  reconnectAttempt: 0,
  reconnectTimer: null,
  pingTimer: null,
};

function t(key) {
  return (I18N[state.lang] || I18N.en)[key] || key;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN || !state.pair) return;
  const env = await encryptEnvelope({
    roomId: state.pair.roomId,
    senderId: state.mobileId,
    senderRole: 'mobile',
    payload,
    keyB64: state.pair.keyB64,
  });
  state.seenMsgIds.add(env.msgId);
  state.ws.send(JSON.stringify(env));
}

function apiOriginFromRelay(relayWsUrl) {
  const u = new URL(relayWsUrl);
  const proto = u.protocol === 'wss:' ? 'https:' : 'http:';
  return `${proto}//${u.host}`;
}

async function fetchQuota() {
  if (!state.pair) return;
  try {
    const base = apiOriginFromRelay(state.pair.relayWsUrl);
    const res = await fetch(`${base}/api/quota?room=${encodeURIComponent(state.pair.roomId)}`);
    if (res.ok) {
      state.quota = await res.json();
      render();
    }
  } catch {
    // ignore
  }
}

async function connectRelay() {
  if (!state.pair || !isSecureCryptoAvailable()) {
    render();
    return;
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
    fetchQuota();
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

function handleDecrypted(payload, envelope = {}) {
  switch (payload.kind) {
    case 'presence':
      if (payload.peer?.agentId && payload.peer.role !== 'mobile' && payload.peer.tool !== 'daemon') {
        state.peers.set(payload.peer.agentId, { ...payload.peer, lastSeen: Date.now() });
      }
      break;
    case 'away.mode':
      if (envelope.senderRole === 'mobile') {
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
      if (payload.item?.id && (!envelope.senderId || payload.item.senderId === envelope.senderId)) {
        const isNew = !state.items.has(payload.item.id);
        state.items.set(payload.item.id, payload.item);
        if (isNew && payload.item.state === 'pending') {
          playTactileAlert(payload.item.riskLevel);
        }
      }
      break;
    case 'approval.decision':
      if (envelope.senderRole === 'mobile' && payload.taskId && state.items.has(payload.taskId)) {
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
        if (!envelope.senderId || cur.targetPeer === envelope.senderId) {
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
    default:
      break;
  }
  render();
}

async function decide(taskId, approved) {
  const item = state.items.get(taskId);
  if (!item || item.state !== 'pending') return;
  const noteInput = document.querySelector(`[data-note-for="${taskId}"]`);
  const note = noteInput ? noteInput.value.trim() : '';
  const nextState = approved ? 'approved' : 'rejected';

  state.items.set(taskId, { ...item, state: nextState, decisionNote: note || null, updatedAt: Date.now() });
  render();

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
  const id = crypto.randomUUID();
  state.items.set(id, {
    id,
    kind: 'approval',
    senderId: 'codex-planner',
    title:
      state.lang === 'zh'
        ? '强制推送 main 分支并清空生产构建缓存'
        : 'Force-push main branch & purge dist cache',
    riskLevel: 'CRITICAL',
    state: 'pending',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    _simulated: true,
    payload: {
      agentName: 'Codex · Demo Preview',
      host: 'Laptop-Win11',
      summary:
        state.lang === 'zh'
          ? '本地 Agent 完成鉴权模块重构，请求执行强推和递归删除目录。这是本地演示卡片，点击批准或拒绝体验反馈。'
          : 'Local agent finished auth refactor and requested force-push + recursive delete. Interactive local preview card.',
      command: 'git push --force origin main && rm -rf ./dist/prod-cache',
      diff: '--- a/src/auth.ts\n+++ b/src/auth.ts\n@@ -12,2 +12,3 @@\n-  return legacyVerify(jwt);\n+  return verifyEd25519(jwt);',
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

function renderApprovalsTab() {
  const all = Array.from(state.items.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const pending = all.filter((i) => i.kind === 'approval' && i.state === 'pending');
  const history = all.filter((i) => !(i.kind === 'approval' && i.state === 'pending')).slice(0, 20);

  let html = `<div class="risk-meta"><strong style="font-size:13px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em">${escapeHtml(t('pendingTitle'))} (${pending.length})</strong></div>`;

  if (pending.length === 0) {
    html += `
      <div class="empty-state">
        <div style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:6px">${escapeHtml(t('emptyPending'))}</div>
        <div style="font-size:13px;margin-bottom:16px">${escapeHtml(t('emptyPendingSub'))}</div>
        <button class="btn btn-sm" id="btn-sim-card">${escapeHtml(t('btnSimCard'))}</button>
      </div>
    `;
  } else {
    for (const item of pending) {
      const p = item.payload || {};
      const level = item.riskLevel || 'LOW';
      const pillClass =
        level === 'CRITICAL' ? 'crimson' : level === 'HIGH' ? 'amber' : level === 'MEDIUM' ? 'cyan' : 'emerald';
      const reasons = (p.risk?.reasons || [])
        .map(
          (r) =>
            `<span class="pill ${pillClass}">${escapeHtml(state.lang === 'zh' ? r.labelZh || r.label : r.label)}</span>`,
        )
        .join('');
      const quickBtns = t('quickNotes')
        .map((q) => `<button class="chip-btn" data-quick-note="${escapeHtml(q)}" data-target="${item.id}">${escapeHtml(q)}</button>`)
        .join('');

      html += `
        <article class="risk-card ${escapeHtml(level)}">
          <div class="risk-meta">
            <span class="pill ${pillClass}">${escapeHtml(level)}</span>
            <span class="pill">${escapeHtml(p.agentName || item.senderId)} · ${escapeHtml(p.host || 'PC')}</span>
          </div>
          <h3 class="risk-title">${escapeHtml(item.title)}</h3>
          ${p.summary ? `<p class="risk-summary">${escapeHtml(p.summary)}</p>` : ''}
          ${reasons ? `<div class="reason-chips">${reasons}</div>` : ''}
          ${p.command ? `<div class="codebox">$ ${escapeHtml(p.command)}</div>` : ''}
          ${p.diff ? `<details data-diff-for="${item.id}" ${state.openDiffs.has(item.id) ? 'open' : ''}><summary style="font-size:12.5px;color:var(--text-muted);cursor:pointer">Diff Preview</summary><div class="codebox" style="margin-top:8px">${formatDiffHtml(p.diff)}</div></details>` : ''}
          <input class="input" data-note-for="${item.id}" value="${escapeHtml(state.draftNotes.get(item.id) || '')}" placeholder="${escapeHtml(t('notePlaceholder'))}" />
          <div class="quick-chips">${quickBtns}</div>
          <div class="action-row">
            <button class="btn btn-reject" data-decide="reject" data-id="${item.id}">✕ ${escapeHtml(t('btnReject'))}</button>
            <button class="btn btn-approve" data-decide="approve" data-id="${item.id}">✓ ${escapeHtml(t('btnApprove'))}</button>
          </div>
        </article>
      `;
    }
  }

  if (history.length > 0) {
    html += `<div class="risk-meta" style="margin-top:6px"><strong style="font-size:13px;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em">${escapeHtml(t('historyTitle'))}</strong></div>`;
    for (const item of history) {
      const badgeClass =
        item.state === 'approved' || item.state === 'completed'
          ? 'emerald'
          : item.state === 'rejected' || item.state === 'failed'
            ? 'crimson'
            : 'cyan';
      const detail = item.result?.output || item.decisionNote || item.payload?.command || '';
      html += `
        <div class="history-row">
          <div style="min-width:0">
            <div style="font-size:13.5px;font-weight:600">${escapeHtml(item.title)}</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;word-break:break-word">${escapeHtml(detail.slice(0, 140))}</div>
          </div>
          <span class="pill ${badgeClass}" style="flex-shrink:0">${escapeHtml(t(item.state) || item.state)}</span>
        </div>
      `;
    }
  }
  return html;
}

function renderNodesTab() {
  const peers = Array.from(state.peers.values());
  let html = '';
  if (peers.length === 0) {
    html += `
      <div class="empty-state">
        <div style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:6px">${escapeHtml(t('noPeers'))}</div>
        <div style="font-size:13px">${escapeHtml(t('noPeersSub'))}</div>
      </div>
    `;
  } else {
    for (const p of peers) {
      const caps = (p.capabilities || []).map((c) => `<span class="pill">${escapeHtml(c)}</span>`).join('');
      html += `
        <div class="peer-card">
          <div class="risk-meta">
            <div style="display:flex;align-items:center;gap:8px">
              <span class="dot live"></span>
              <strong>${escapeHtml(p.agentName || p.agentId)}</strong>
            </div>
            <span class="pill cyan mono">${escapeHtml(p.tool || 'mcp')}</span>
          </div>
          <div style="font-size:12px;color:var(--text-muted)" class="mono">id: ${escapeHtml(p.agentId)} · host: ${escapeHtml(p.host || '-')}</div>
          <div class="reason-chips">${caps}</div>
        </div>
      `;
    }

    const options = peers
      .map((p) => `<option value="${escapeHtml(p.agentId)}">${escapeHtml(p.agentName || p.agentId)}</option>`)
      .join('');
    html += `
      <div class="card" style="padding:16px">
        <h3 style="margin:0 0 10px;font-size:15px">${escapeHtml(t('dispatchTitle'))}</h3>
        <div style="display:grid;gap:10px">
          <select id="dispatch-target" class="input">${options}</select>
          <textarea id="dispatch-text" class="input" rows="3" placeholder="${escapeHtml(t('dispatchInput'))}"></textarea>
          <button id="btn-dispatch" class="btn btn-primary">${escapeHtml(t('dispatchBtn'))}</button>
        </div>
      </div>
    `;
  }
  return html;
}

function renderQuotaTab() {
  const q = state.quota;
  const freeLabel = q ? `${q.freeUsed ?? 0} / ${q.freeMonthlyLimit ?? 1000}` : '—';
  const packLabel = q ? `${q.packCredits ?? 0}` : '—';
  const proLabel = q?.proActive ? `Active (${new Date(q.proUntil).toLocaleDateString()})` : 'Free Tier';

  return `
    <div class="card" style="padding:18px;display:grid;gap:14px">
      <h3 style="margin:0;font-size:16px">${escapeHtml(t('quotaTitle'))}</h3>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div style="background:var(--surface-2);padding:12px;border-radius:10px;border:1px solid var(--border)">
          <div style="font-size:12px;color:var(--text-muted)">${escapeHtml(t('quotaFree'))}</div>
          <div class="mono" style="font-size:18px;font-weight:700;margin-top:4px">${escapeHtml(freeLabel)}</div>
        </div>
        <div style="background:var(--surface-2);padding:12px;border-radius:10px;border:1px solid var(--border)">
          <div style="font-size:12px;color:var(--text-muted)">${escapeHtml(t('quotaPack'))}</div>
          <div class="mono" style="font-size:18px;font-weight:700;color:var(--emerald);margin-top:4px">${escapeHtml(packLabel)}</div>
        </div>
      </div>
      <div style="font-size:13px;color:var(--text-muted)">${escapeHtml(t('quotaPro'))}: <strong style="color:var(--text)">${escapeHtml(proLabel)}</strong></div>
      <div style="display:flex;gap:8px">
        <input id="redeem-code-input" class="input mono" placeholder="${escapeHtml(t('redeemPlaceholder'))}" />
        <button id="btn-redeem" class="btn btn-primary" style="flex-shrink:0">${escapeHtml(t('redeemBtn'))}</button>
      </div>
      <div id="redeem-feedback" style="font-size:13px"></div>
    </div>
  `;
}

function renderPairPanel() {
  return `
    <div class="card" style="padding:18px;display:grid;gap:12px;border-color:rgba(56,189,248,0.35)">
      <h3 style="margin:0;font-size:16px">${escapeHtml(t('pairTitle'))}</h3>
      <p style="margin:0;font-size:13px;color:var(--text-muted)">${escapeHtml(t('pairDesc'))}</p>
      <input id="pair-url-input" class="input mono" placeholder="${escapeHtml(t('pairPlaceholder'))}" />
      <div id="pair-error" style="font-size:12.5px;color:#f87171"></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button id="btn-pair-save" class="btn btn-primary">${escapeHtml(t('pairSave'))}</button>
        ${state.pair ? `<button id="btn-pair-clear" class="btn btn-reject" style="min-height:44px">${escapeHtml(t('pairClear'))}</button>` : ''}
      </div>
    </div>
  `;
}

function render() {
  // Snapshot live form drafts & focused input before updating DOM so incoming WS events never clobber typing.
  const activeEl = document.activeElement;
  const activeNoteId = activeEl?.dataset?.noteFor || null;
  const selStart = activeNoteId ? activeEl.selectionStart : null;
  const selEnd = activeNoteId ? activeEl.selectionEnd : null;
  document.querySelectorAll('[data-note-for]').forEach((inp) => {
    state.draftNotes.set(inp.dataset.noteFor, inp.value);
  });
  document.querySelectorAll('details[data-diff-for]').forEach((det) => {
    if (det.open) state.openDiffs.add(det.dataset.diffFor);
    else state.openDiffs.delete(det.dataset.diffFor);
  });

  const dot = document.getElementById('conn-dot');
  const label = document.getElementById('conn-label');
  const fpEl = document.getElementById('fp-badge');
  const awayBtn = document.getElementById('btn-away');
  const langBtn = document.getElementById('btn-lang');
  const main = document.getElementById('pwa-main');

  dot.className = `dot ${state.conn === 'live' ? 'live' : state.conn === 'connecting' ? 'warn' : ''}`;
  label.textContent = t(state.conn);
  fpEl.textContent = state.fingerprint ? `E2EE ${state.fingerprint.slice(0, 9)}` : 'No Key';
  awayBtn.textContent = state.awayMode ? t('awayOn') : t('awayOff');
  awayBtn.className = `away-switch ${state.awayMode ? 'active' : ''}`;
  langBtn.textContent = state.lang === 'zh' ? 'EN' : '中文';

  document.getElementById('tab-approvals-label').textContent = t('tabApprovals');
  document.getElementById('tab-nodes-label').textContent = `${t('tabNodes')} (${state.peers.size})`;
  document.getElementById('tab-quota-label').textContent = t('tabQuota');
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  });

  let content = '';
  if (!isSecureCryptoAvailable()) {
    content += `<div class="alert-banner">${escapeHtml(t('insecureWarn'))}</div>`;
  }
  if (!state.pair || state.showPairPanel) {
    content += renderPairPanel();
  }
  if (state.tab === 'approvals') content += renderApprovalsTab();
  else if (state.tab === 'nodes') content += renderNodesTab();
  else content += renderQuotaTab();

  main.innerHTML = content;
  bindDynamicEvents();
  if (activeNoteId) {
    const restored = document.querySelector(`[data-note-for="${activeNoteId}"]`);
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
}

function bindDynamicEvents() {
  document.getElementById('btn-sim-card')?.addEventListener('click', injectSimulatedCard);

  document.querySelectorAll('[data-note-for]').forEach((inp) => {
    inp.addEventListener('input', () => state.draftNotes.set(inp.dataset.noteFor, inp.value));
  });

  document.querySelectorAll('[data-quick-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.querySelector(`[data-note-for="${btn.dataset.target}"]`);
      if (input) {
        input.value = btn.dataset.quickNote;
        state.draftNotes.set(btn.dataset.target, btn.dataset.quickNote);
      }
    });
  });

  document.querySelectorAll('[data-decide]').forEach((btn) => {
    btn.addEventListener('click', () => decide(btn.dataset.id, btn.dataset.decide === 'approve'));
  });

  document.getElementById('btn-pair-save')?.addEventListener('click', () => {
    const val = document.getElementById('pair-url-input')?.value || '';
    try {
      const parsed = parsePairingInput(val);
      localStorage.setItem(STORAGE_PAIR, JSON.stringify(parsed));
      state.pair = parsed;
      state.showPairPanel = false;
      connectRelay();
    } catch (err) {
      const errEl = document.getElementById('pair-error');
      if (errEl) errEl.textContent = err.message;
    }
  });

  document.getElementById('btn-pair-clear')?.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_PAIR);
    state.pair = null;
    state.fingerprint = '';
    state.conn = 'offline';
    state.peers.clear();
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
    try {
      state.ws?.close();
    } catch {
      // ignore
    }
    state.ws = null;
    render();
  });

  document.getElementById('btn-dispatch')?.addEventListener('click', async () => {
    const targetPeer = document.getElementById('dispatch-target')?.value;
    const instructions = document.getElementById('dispatch-text')?.value?.trim();
    if (!targetPeer || !instructions) return;
    const task = {
      id: crypto.randomUUID(),
      kind: 'task',
      senderId: state.mobileId,
      targetPeer,
      title: instructions.slice(0, 64),
      riskLevel: 'LOW',
      state: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      payload: { capability: 'task.review', instructions, context: { origin: 'mobile-pwa' } },
    };
    state.items.set(task.id, task);
    await sendEncrypted({ kind: 'task.submit', item: task });
    state.tab = 'approvals';
    render();
  });

  document.getElementById('btn-redeem')?.addEventListener('click', async () => {
    const code = document.getElementById('redeem-code-input')?.value?.trim();
    const fb = document.getElementById('redeem-feedback');
    if (!code || !state.pair) return;
    try {
      const base = apiOriginFromRelay(state.pair.relayWsUrl);
      const res = await fetch(`${base}/api/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: state.pair.roomId, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        fb.style.color = '#f87171';
        fb.textContent = data.error || 'Redeem failed';
        return;
      }
      fb.style.color = '#34d399';
      fb.textContent = `✓ ${state.lang === 'zh' ? data.plan.nameZh : data.plan.name}`;
      await fetchQuota();
    } catch (err) {
      fb.style.color = '#f87171';
      fb.textContent = err.message;
    }
  });
}

// Static shell bindings
document.getElementById('btn-lang')?.addEventListener('click', () => {
  state.lang = state.lang === 'zh' ? 'en' : 'zh';
  localStorage.setItem(STORAGE_LANG, state.lang);
  render();
});

document.getElementById('btn-away')?.addEventListener('click', async () => {
  state.awayMode = !state.awayMode;
  render();
  await sendEncrypted({ kind: 'away.mode', enabled: state.awayMode, ts: Date.now() });
});

document.getElementById('btn-pair-toggle')?.addEventListener('click', () => {
  state.showPairPanel = !state.showPairPanel;
  render();
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    render();
  });
});

if ('serviceWorker' in navigator && isSecureCryptoAvailable()) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

hydratePairingFromHashOrStorage();
render();
if (state.pair) connectRelay();

// Instant wake recovery when unlocking phone screen or switching Wi-Fi <-> 4G/5G.
function ensureConnectedOnWake() {
  if (!state.pair) return;
  if (!state.ws || state.ws.readyState === WebSocket.CLOSED || state.ws.readyState === WebSocket.CLOSING) {
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
    state.reconnectAttempt = 0;
    connectRelay();
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') ensureConnectedOnWake();
});
window.addEventListener('online', ensureConnectedOnWake);
