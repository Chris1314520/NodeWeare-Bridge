import React, { useEffect, useRef, useState } from 'react';
import type {
  AccountInfo,
  AgentInfo,
  ApprovalItem,
  ChatMessage,
  Conversation,
  DeviceInfo,
  RemotePeerInfo,
} from './types';

async function api<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export function App() {
  const [lang, setLang] = useState<'zh' | 'en'>(() => (localStorage.getItem('nwb_lang') === 'en' ? 'en' : 'zh'));
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [localAgents, setLocalAgents] = useState<AgentInfo[]>([]);
  const [remotePeers, setRemotePeers] = useState<RemotePeerInfo[]>([]);
  const [remoteAgents, setRemoteAgents] = useState<AgentInfo[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Modals & forms
  const [modal, setModal] = useState<null | 'connect' | 'group' | 'login'>(null);
  const [pairInput, setPairInput] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupMode, setGroupMode] = useState<'directed' | 'coordinator' | 'handoff'>('directed');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [groupLead, setGroupLead] = useState<string>('');
  const [localNameInput, setLocalNameInput] = useState('');
  const [customProvider, setCustomProvider] = useState({ name: '', baseUrl: '', apiKey: '', model: '' });
  const [composer, setComposer] = useState('');
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState('');
  const feedRef = useRef<HTMLElement>(null);

  const zh = lang === 'zh';
  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const allAgents = [...localAgents.filter((a) => a.installed), ...remoteAgents];

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  }

  async function refreshBootstrap() {
    const data = await api('/api/bootstrap');
    setDevice(data.device);
    setAccount(data.account);
    setLocalAgents(data.localAgents || []);
    setRemotePeers(data.remotePeers || []);
    setRemoteAgents(data.remoteAgents || []);
    setConversations(data.conversations || []);
    setApprovals(data.pendingApprovals || []);
  }

  async function loadMessages(cid: string) {
    const data = await api(`/api/conversations/${encodeURIComponent(cid)}/messages`);
    setMessages(data.messages || []);
  }

  useEffect(() => {
    refreshBootstrap().catch((e) => notify(e.message));
    const es = new EventSource('/api/events');
    es.onmessage = (ev) => {
      try {
        const evt = JSON.parse(ev.data);
        if (evt.type === 'providers.updated') setLocalAgents(evt.localAgents || []);
        else if (evt.type === 'peers.updated') {
          setRemotePeers(evt.remotePeers || []);
          setRemoteAgents(evt.remoteAgents || []);
        } else if (evt.type === 'account.updated') setAccount(evt.account);
        else if (evt.type === 'device.updated' && evt.pairingPin) {
          setDevice((d) => (d ? { ...d, pairingPin: evt.pairingPin } : d));
        } else if (evt.type === 'away.updated') {
          setDevice((d) => (d ? { ...d, awayMode: Boolean(evt.enabled) } : d));
        } else if (evt.type === 'conversation.updated') {
          setConversations((prev) => [evt.conversation, ...prev.filter((c) => c.id !== evt.conversation.id)]);
        } else if (evt.type === 'conversation.deleted') {
          setConversations((prev) => prev.filter((c) => c.id !== evt.id));
        } else if (evt.type === 'approval.created') {
          setApprovals((prev) => [evt.item, ...prev.filter((a) => a.id !== evt.item.id)]);
        } else if (evt.type === 'approval.updated') {
          setApprovals((prev) => prev.filter((a) => a.id !== evt.item.id));
        } else if (evt.type === 'message.created') {
          setMessages((prev) =>
            prev.some((m) => m.id === evt.message.id) ? prev : [...prev, evt.message],
          );
        } else if (evt.type === 'message.delta') {
          setMessages((prev) =>
            prev.map((m) => (m.id === evt.messageId ? { ...m, content: evt.content, status: 'streaming' } : m)),
          );
        } else if (evt.type === 'message.updated') {
          setMessages((prev) => prev.map((m) => (m.id === evt.message.id ? evt.message : m)));
        }
      } catch {}
    };
    return () => es.close();
  }, []);

  useEffect(() => {
    if (activeConvId) loadMessages(activeConvId).catch(() => {});
  }, [activeConvId]);

  const visibleMessages = messages.filter((m) => m.conversationId === activeConvId);
  const lastMsgLen = visibleMessages.length ? visibleMessages[visibleMessages.length - 1].content.length : 0;

  useEffect(() => {
    const el = feedRef.current;
    if (!el) return;
    const id = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(id);
  }, [activeConvId, visibleMessages.length, lastMsgLen, approvals.length]);

  async function openDm(agent: AgentInfo) {
    if (agent.origin === 'local' && agent.authStatus !== 'ready') {
      setDrawerOpen(true);
      notify(zh ? `${agent.name} 需要先完成登录或配置 API` : `${agent.name} needs sign-in first`);
      return;
    }
    const res = await api('/api/conversations/dm', {
      method: 'POST',
      body: JSON.stringify({ agentRef: agent.ref }),
    });
    setActiveConvId(res.conversation.id);
  }

  async function handleSend() {
    if (!activeConv || !composer.trim()) return;
    const text = composer.trim();
    setComposer('');
    try {
      await api(`/api/conversations/${encodeURIComponent(activeConv.id)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
      });
    } catch (e: any) {
      notify(e.message);
    }
  }

  async function handleConnectRemote() {
    if (!pairInput.trim()) return;
    try {
      await api('/api/remote/connect', {
        method: 'POST',
        body: JSON.stringify({ pairingUrl: pairInput.trim() }),
      });
      setPairInput('');
      setModal(null);
      notify(zh ? '已建立 E2EE 远程电脑连接，等待拉取共享 Agent' : 'Connected to remote PC over E2EE');
    } catch (e: any) {
      notify(e.message);
    }
  }

  async function handleSpawnDemoRemote() {
    try {
      await api('/api/remote/demo-peer', { method: 'POST' });
      setModal(null);
      notify(zh ? '已拉入模拟远程主机 Remote-GPU-4090 (E2EE)' : 'Pulled Demo Remote PC over E2EE');
    } catch (e: any) {
      notify(e.message);
    }
  }

  async function handleCreateGroup() {
    if (!groupName.trim() || groupMembers.length < 1) {
      notify(zh ? '请填写群名并至少勾选 1 个 Agent' : 'Enter group name and select at least 1 agent');
      return;
    }
    try {
      const res = await api('/api/conversations/group', {
        method: 'POST',
        body: JSON.stringify({
          name: groupName.trim(),
          memberRefs: groupMembers,
          mode: groupMode,
          leadRef: groupLead || groupMembers[0],
          maxAutoHops: 3,
        }),
      });
      setGroupName('');
      setGroupMembers([]);
      setModal(null);
      setActiveConvId(res.conversation.id);
    } catch (e: any) {
      notify(e.message);
    }
  }

  async function handleGroupModeChange(mode: 'directed' | 'coordinator' | 'handoff') {
    if (!activeConv) return;
    await api(`/api/conversations/${encodeURIComponent(activeConv.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ mode }),
    });
  }

  async function handleToggleShare(agent: AgentInfo) {
    await api('/api/providers/share', {
      method: 'POST',
      body: JSON.stringify({ ref: agent.ref, shared: !agent.sharedToRemote }),
    });
  }

  async function handleAddCustomProvider() {
    if (!customProvider.name || !customProvider.baseUrl || !customProvider.model) {
      notify(zh ? '请填写名称、Base URL 和模型名' : 'Fill name, Base URL, and model');
      return;
    }
    try {
      await api('/api/providers/custom', {
        method: 'POST',
        body: JSON.stringify(customProvider),
      });
      setCustomProvider({ name: '', baseUrl: '', apiKey: '', model: '' });
      notify(zh ? '已添加自定义 API Agent' : 'Custom API provider saved');
    } catch (e: any) {
      notify(e.message);
    }
  }

  async function handleDecideApproval(id: string, approved: boolean) {
    await api(`/api/approvals/${encodeURIComponent(id)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ approved, note: approved ? '' : zh ? '桌面端人工拦截' : 'Blocked on desktop' }),
    });
  }

  const showMentionPicker =
    activeConv?.kind === 'group' && /(^|\s)@[a-zA-Z0-9\u4e00-\u9fa5_-]*$/.test(composer);

  return (
    <div className={`app-layout ${drawerOpen ? 'drawer-open' : ''}`}>
      {/* LEFT SIDEBAR: ToDesk Remote Card + Groups + Local Agents + Remote Pulled Agents */}
      <aside className="sidebar">
        <div className="device-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
              <img src="/assets/icon.svg" alt="" width={22} height={22} />
              <span>NodeWeare</span>
              <span className="pill emerald">OSS</span>
            </div>
            <button
              className="btn btn-xs"
              onClick={() => {
                const next = zh ? 'en' : 'zh';
                setLang(next);
                localStorage.setItem('nwb_lang', next);
              }}
            >
              {zh ? 'EN' : '中文'}
            </button>
          </div>

          <div className="device-id-row">
            <div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>{zh ? '本机设备识别码' : 'This PC Device ID'}</div>
              <div className="device-id">{device?.deviceId || '---'}</div>
            </div>
            <button
              className="btn btn-xs"
              onClick={async () => {
                if (!device?.pairUrl) return;
                await navigator.clipboard.writeText(device.pairUrl).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              }}
            >
              {copied ? (zh ? '已复制' : 'Copied') : zh ? '复制链接' : 'Copy Link'}
            </button>
          </div>

          <div className="pin-row">
            <span>
              {zh ? '临时配对码' : 'Pairing PIN'}: <strong className="mono" style={{ color: 'var(--text)' }}>{device?.pairingPin || '------'}</strong>
            </span>
            <button
              className="btn btn-xs"
              style={{ height: 22, padding: '0 7px' }}
              onClick={() => api('/api/pin/rotate', { method: 'POST' })}
            >
              ↻
            </button>
          </div>

          <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => setModal('connect')}>
            + {zh ? '拉入远程电脑 Agent' : 'Connect Remote PC'}
          </button>
        </div>

        <div className="sidebar-scroll">
          {/* GROUPS */}
          <div>
            <div className="section-label">
              <span>{zh ? '协作群组 (Groups)' : 'Groups'}</span>
              <button
                className="btn btn-xs"
                onClick={() => {
                  const readyRefs = allAgents.filter((a) => a.authStatus === 'ready').slice(0, 2).map((a) => a.ref);
                  setGroupMembers(readyRefs);
                  setGroupLead(readyRefs[0] || '');
                  setModal('group');
                }}
              >
                + {zh ? '建群' : 'New'}
              </button>
            </div>
            <div style={{ display: 'grid', gap: 2, marginTop: 6 }}>
              {conversations
                .filter((c) => c.kind === 'group')
                .map((g) => (
                  <button
                    key={g.id}
                    className={`nav-item ${activeConvId === g.id ? 'active' : ''}`}
                    onClick={() => setActiveConvId(g.id)}
                  >
                    <div className="nav-left">
                      <span style={{ color: 'var(--cyan)', fontWeight: 700 }}>#</span>
                      <div style={{ minWidth: 0 }}>
                        <div className="nav-name">{g.name}</div>
                        <div className="nav-sub">
                          {g.members.length} Agents · {g.mode}
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              {conversations.filter((c) => c.kind === 'group').length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--dim)', padding: '6px 8px' }}>
                  {zh ? '暂无群组，可拉本地+远程 Agent 进群' : 'Create a group to orchestrate agents'}
                </div>
              )}
            </div>
          </div>

          {/* LOCAL AGENTS */}
          <div>
            <div className="section-label">
              <span>{zh ? '本机 Agent (Local)' : 'Local Agents'}</span>
              <button className="btn btn-xs" onClick={() => setDrawerOpen(true)}>
                {zh ? '管理' : 'Manage'}
              </button>
            </div>
            <div style={{ display: 'grid', gap: 2, marginTop: 6 }}>
              {localAgents
                .filter((a) => a.installed)
                .map((a) => {
                  const dmId = `dm_${a.ref}`;
                  return (
                    <button
                      key={a.ref}
                      className={`nav-item ${activeConvId === dmId ? 'active' : ''}`}
                      onClick={() => openDm(a)}
                    >
                      <div className="nav-left">
                        <span className={`dot ${a.authStatus === 'ready' ? 'ready' : 'warn'}`} />
                        <div style={{ minWidth: 0 }}>
                          <div className="nav-name">{a.name}</div>
                          <div className="nav-sub">
                            {a.authStatus === 'ready'
                              ? a.sharedToRemote
                                ? zh ? '已就绪 · 已共享给远程' : 'Ready · Shared'
                                : zh ? '已就绪' : 'Ready'
                              : zh ? '点击登录 / 配置' : 'Needs sign-in'}
                          </div>
                        </div>
                      </div>
                      <span className="pill">{zh ? '本机' : 'Local'}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* REMOTE PULLED AGENTS */}
          <div>
            <div className="section-label">
              <span>{zh ? '远程拉入 (Remote)' : 'Remote Pulled'}</span>
              <span className="mono">{remoteAgents.length}</span>
            </div>
            <div style={{ display: 'grid', gap: 2, marginTop: 6 }}>
              {remoteAgents.map((a) => {
                const dmId = `dm_${a.ref}`;
                return (
                  <button
                    key={a.ref}
                    className={`nav-item ${activeConvId === dmId ? 'active' : ''}`}
                    onClick={() => openDm(a)}
                  >
                    <div className="nav-left">
                      <span className="dot remote" />
                      <div style={{ minWidth: 0 }}>
                        <div className="nav-name">{a.shortName || a.name}</div>
                        <div className="nav-sub">{a.hostName} · E2EE</div>
                      </div>
                    </div>
                    <span className="pill cyan">{zh ? '远程' : 'Remote'}</span>
                  </button>
                );
              })}
              {remoteAgents.length === 0 && (
                <button className="btn btn-xs" style={{ marginTop: 4 }} onClick={handleSpawnDemoRemote}>
                  ⚡ {zh ? '拉入模拟远程 GPU 机体验' : 'Pull Demo Remote GPU PC'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* BOTTOM ACCOUNT & SETTINGS STRIP */}
        <div className="sidebar-footer">
          <button
            className="nav-item"
            style={{ padding: '4px 6px', flex: 1 }}
            onClick={() => setModal('login')}
          >
            <div className="nav-left">
              {account?.avatarUrl ? (
                <img src={account.avatarUrl} alt="" width={24} height={24} style={{ borderRadius: '50%' }} />
              ) : (
                <span className="dot ready" />
              )}
              <div style={{ minWidth: 0 }}>
                <div className="nav-name" style={{ fontSize: 12.5 }}>
                  {account ? account.name : zh ? '未登录（本地模式）' : 'Local Guest'}
                </div>
                <div className="nav-sub">{account ? `@${account.login}` : zh ? '点击登录账号' : 'Sign in'}</div>
              </div>
            </div>
          </button>
          <button className="btn btn-xs" onClick={() => setDrawerOpen((v) => !v)}>
            {drawerOpen ? (zh ? '收起' : 'Hide') : zh ? '体检/QR' : 'Setup'}
          </button>
        </div>
      </aside>

      {/* CENTER WORKSPACE */}
      <main className="main-pane">
        {!activeConv ? (
          <div className="home-grid">
            <div>
              <span className="pill emerald">MIT Open-Source · E2EE Zero-Knowledge</span>
              <h1 style={{ margin: '10px 0 6px', fontSize: 28, letterSpacing: '-0.02em' }}>
                {zh ? '像远程控制软件一样，连接所有电脑上的 AI Agent。' : 'Connect every local & remote AI agent like a remote-desktop app.'}
              </h1>
              <p style={{ margin: 0, color: 'var(--muted)' }}>
                {zh
                  ? '自动探测本机 Claude / Codex / Ollama，安全拉入远程电脑 Agent：可 1 对 1 单聊，也可拉进群组 @点名 / 组长拆单 / 流水线接力，高危命令自动拦截审批。'
                  : 'Auto-detect local CLIs, pull remote PC agents over AES-256-GCM E2EE, chat 1-on-1 or orchestrate multi-agent groups with built-in redline approval.'}
              </p>
            </div>

            <div className="home-cards">
              <div className="card">
                <div style={{ fontWeight: 700 }}>{zh ? '1 · 本机连接信息（手机 / 另一台 PC 扫码）' : '1 · This PC Pairing Info'}</div>
                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                  {device?.qrDataUrl && (
                    <img
                      src={device.qrDataUrl}
                      alt="Pairing QR"
                      width={116}
                      height={116}
                      style={{ borderRadius: 10, background: '#fff', padding: 4 }}
                    />
                  )}
                  <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                    <div className="mono">ID: <strong>{device?.deviceId}</strong></div>
                    <div className="mono">PIN: <strong>{device?.pairingPin}</strong></div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }} className="mono">
                      FP: {device?.fingerprint}
                    </div>
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                      <a href={device?.pairUrl || '/app.html'} target="_blank" rel="noreferrer" style={{ color: 'var(--cyan)', fontSize: 12.5 }}>
                        {zh ? '打开手机端实时控制台 ↗' : 'Open Mobile PWA ↗'}
                      </a>
                      <a href={device?.mobileDemoUrl || '/mobile-demo.html'} target="_blank" rel="noreferrer" style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                        {zh ? '离线演示版 ↗' : 'Offline Demo ↗'}
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              <div className="card">
                <div style={{ fontWeight: 700 }}>{zh ? '2 · 快速开始协作' : '2 · Quick Actions'}</div>
                <div style={{ display: 'grid', gap: 8 }}>
                  <button className="btn btn-primary" onClick={() => setModal('connect')}>
                    + {zh ? '输入链接拉入远程电脑 Agent' : 'Connect a Remote PC'}
                  </button>
                  <button className="btn" onClick={handleSpawnDemoRemote}>
                    ⚡ {zh ? '1 台电脑体验：拉入模拟远程 GPU Agent' : '1-PC Demo: Pull Remote GPU Agent'}
                  </button>
                  <button
                    className="btn"
                    onClick={() => {
                      const readyRefs = allAgents.filter((a) => a.authStatus === 'ready').slice(0, 2).map((a) => a.ref);
                      setGroupMembers(readyRefs);
                      setGroupLead(readyRefs[0] || '');
                      setModal('group');
                    }}
                  >
                    # {zh ? '新建本地 + 远程多 Agent 协作群' : 'Create Multi-Agent Group'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            <header className="chat-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <strong style={{ fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeConv.kind === 'group' ? `# ${activeConv.name}` : activeConv.name}
                </strong>
                {activeConv.kind === 'dm' ? (
                  <span className={`pill ${activeConv.members[0]?.origin === 'remote' ? 'cyan' : 'emerald'}`}>
                    {activeConv.members[0]?.origin === 'remote'
                      ? `${zh ? '远程' : 'Remote'} · ${activeConv.members[0]?.hostName}`
                      : zh ? '本机 Agent' : 'Local Agent'}
                  </span>
                ) : (
                  <span className="pill">{activeConv.members.length} Agents</span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {activeConv.kind === 'group' && (
                  <div className="mode-switch" title="Group Collaboration Mode">
                    <button
                      className={activeConv.mode === 'directed' ? 'active' : ''}
                      onClick={() => handleGroupModeChange('directed')}
                    >
                      {zh ? '@点名' : '@Directed'}
                    </button>
                    <button
                      className={activeConv.mode === 'coordinator' ? 'active' : ''}
                      onClick={() => handleGroupModeChange('coordinator')}
                    >
                      {zh ? '组长拆单' : 'Coordinator'}
                    </button>
                    <button
                      className={activeConv.mode === 'handoff' ? 'active' : ''}
                      onClick={() => handleGroupModeChange('handoff')}
                    >
                      {zh ? '流水线接力' : 'Handoff'}
                    </button>
                  </div>
                )}
                <button className="btn btn-xs" onClick={() => setActiveConvId(null)}>
                  {zh ? '首页' : 'Home'}
                </button>
              </div>
            </header>

            <section className="chat-feed" ref={feedRef}>
              {activeConv.kind === 'group' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                  {activeConv.members.map((m) => (
                    <button
                      key={m.ref}
                      className={`pill ${m.origin === 'remote' ? 'cyan' : 'emerald'}`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setComposer((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${m.handle} `)}
                    >
                      @{m.handle} · {m.origin === 'remote' ? m.hostName : zh ? '本机' : 'Local'}
                    </button>
                  ))}
                </div>
              )}

              {visibleMessages.map((m) => (
                <div key={m.id} className={`msg-row ${m.senderType}`}>
                  {m.senderType !== 'system' && (
                    <div className="msg-meta">
                      <strong style={{ color: 'var(--text)' }}>{m.senderName}</strong>
                      {m.hopCount > 0 && <span className="pill cyan">Hop {m.hopCount}</span>}
                      {m.status === 'streaming' && <span className="pill amber">{zh ? '生成中...' : 'Streaming...'}</span>}
                    </div>
                  )}
                  <div className={`msg-bubble ${m.status === 'error' ? 'error' : ''}`}>{m.content || '...'}</div>
                </div>
              ))}

              {approvals.map((ap) => (
                <div key={ap.id} className="approval-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="pill crimson">{ap.riskLevel} · {zh ? '红线拦截审批' : 'Redline Approval'}</span>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{ap.payload.agentName}</span>
                  </div>
                  <div style={{ fontWeight: 700 }}>{ap.title}</div>
                  {ap.payload.command && <div className="codebox">$ {ap.payload.command}</div>}
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button className="btn btn-reject" style={{ flex: 1 }} onClick={() => handleDecideApproval(ap.id, false)}>
                      ✕ {zh ? '拒绝并拦截' : 'Reject'}
                    </button>
                    <button className="btn btn-approve" style={{ flex: 1 }} onClick={() => handleDecideApproval(ap.id, true)}>
                      ✓ {zh ? '批准放行' : 'Approve'}
                    </button>
                  </div>
                </div>
              ))}
            </section>

            <div className="composer-wrap">
              {showMentionPicker && (
                <div className="mention-pop">
                  {activeConv.members.map((m) => (
                    <button
                      key={m.ref}
                      className="btn btn-xs"
                      onClick={() =>
                        setComposer((prev) => prev.replace(/@[a-zA-Z0-9\u4e00-\u9fa5_-]*$/, `@${m.handle} `))
                      }
                    >
                      @{m.handle} ({m.origin === 'remote' ? m.hostName : zh ? '本机' : 'Local'})
                    </button>
                  ))}
                </div>
              )}
              <div className="composer-box">
                <textarea
                  rows={1}
                  value={composer}
                  onChange={(e) => setComposer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder={
                    activeConv.kind === 'group'
                      ? zh ? '输入消息，键入 @ 点名本地或远程 Agent（Enter 发送）' : 'Type a message, use @handle to route agents...'
                      : zh ? `发消息给 ${activeConv.name}（Enter 发送）` : `Message ${activeConv.name}...`
                  }
                />
                <button className="btn btn-primary" onClick={handleSend}>
                  {zh ? '发送' : 'Send'}
                </button>
              </div>
            </div>
          </>
        )}
      </main>

      {/* RIGHT INSPECTOR DRAWER (T3 Code Provider Auth & Sharing + Custom API + Remote Peers) */}
      {drawerOpen && (
        <aside className="drawer">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <strong>{zh ? '本机 Agent 体检与登录 (T3 风格)' : 'Local Agent Auth & Sharing'}</strong>
            <button className="btn btn-xs" onClick={() => api('/api/providers/scan', { method: 'POST' })}>
              ↻ {zh ? '重扫' : 'Scan'}
            </button>
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            {localAgents.map((a) => (
              <div key={a.ref} className="card" style={{ padding: 12, gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 13 }}>{a.name}</strong>
                  <span
                    className={`pill ${
                      a.authStatus === 'ready' ? 'emerald' : a.authStatus === 'needs_login' ? 'amber' : ''
                    }`}
                  >
                    {a.authStatus === 'ready'
                      ? zh ? '已就绪' : 'Ready'
                      : a.authStatus === 'needs_login'
                        ? zh ? '需登录' : 'Needs Login'
                        : zh ? '未安装' : 'Not Installed'}
                  </span>
                </div>
                {a.authSource && <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{a.authSource}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  {a.authStatus === 'ready' ? (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                      <input type="checkbox" checked={Boolean(a.sharedToRemote)} onChange={() => handleToggleShare(a)} />
                      {zh ? '允许远程 PC 拉入' : 'Share to Remote PCs'}
                    </label>
                  ) : a.installed && a.loginCommand ? (
                    <button
                      className="btn btn-xs"
                      onClick={() => api('/api/providers/login', { method: 'POST', body: JSON.stringify({ ref: a.ref }) })}
                    >
                      {zh ? '打开终端登录' : 'Open Login'}
                    </button>
                  ) : (
                    <span style={{ fontSize: 11, color: 'var(--dim)' }}>{a.loginCommand || ''}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="card" style={{ padding: 12, gap: 8 }}>
            <strong style={{ fontSize: 13 }}>+ {zh ? '添加自定义 API / 中转站' : 'Add Custom OpenAI-Compat API'}</strong>
            <input
              className="input"
              placeholder={zh ? '名称（如 DeepSeek-Coder）' : 'Name (e.g. DeepSeek)'}
              value={customProvider.name}
              onChange={(e) => setCustomProvider((p) => ({ ...p, name: e.target.value }))}
            />
            <input
              className="input mono"
              placeholder="https://api.deepseek.com/v1"
              value={customProvider.baseUrl}
              onChange={(e) => setCustomProvider((p) => ({ ...p, baseUrl: e.target.value }))}
            />
            <input
              className="input mono"
              placeholder="Model (e.g. deepseek-chat)"
              value={customProvider.model}
              onChange={(e) => setCustomProvider((p) => ({ ...p, model: e.target.value }))}
            />
            <input
              className="input mono"
              type="password"
              placeholder="API Key (stored locally 0600)"
              value={customProvider.apiKey}
              onChange={(e) => setCustomProvider((p) => ({ ...p, apiKey: e.target.value }))}
            />
            <button className="btn btn-primary btn-xs" onClick={handleAddCustomProvider}>
              {zh ? '保存并接入侧边栏' : 'Save Provider'}
            </button>
          </div>

          {remotePeers.length > 0 && (
            <div className="card" style={{ padding: 12, gap: 8 }}>
              <strong style={{ fontSize: 13 }}>{zh ? '已连接远程电脑' : 'Connected Remote PCs'}</strong>
              {remotePeers.map((rp) => (
                <div key={rp.peerDeviceId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                  <span>{rp.hostName} ({rp.agentCount})</span>
                  <button
                    className="btn btn-xs btn-reject"
                    onClick={() => api(`/api/remote/${encodeURIComponent(rp.peerDeviceId)}`, { method: 'DELETE' })}
                  >
                    {zh ? '断开' : 'Disconnect'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>
      )}

      {/* MODAL: CONNECT REMOTE PC */}
      {modal === 'connect' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>{zh ? '拉入远程电脑 Agent (E2EE)' : 'Connect Remote PC (E2EE)'}</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
              {zh
                ? '粘贴另一台电脑顶部「复制链接」生成的加密配对地址。密钥仅在本地交换，中继服务器看不到明文。'
                : 'Paste the E2EE pairing URL from another PC. Shared agents appear under Remote in your sidebar.'}
            </p>
            <input
              className="input mono"
              placeholder="https://xxx.trycloudflare.com/app.html#room=...&key=..."
              value={pairInput}
              onChange={(e) => setPairInput(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between' }}>
              <button className="btn" onClick={handleSpawnDemoRemote}>
                ⚡ {zh ? '拉入模拟远程机' : 'Demo Remote PC'}
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" onClick={() => setModal(null)}>{zh ? '取消' : 'Cancel'}</button>
                <button className="btn btn-primary" onClick={handleConnectRemote}>{zh ? '建立加密连接' : 'Connect'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CREATE MULTI-AGENT GROUP */}
      {modal === 'group' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>{zh ? '新建多 Agent 协作群组' : 'Create Multi-Agent Group'}</h3>
            <input
              className="input"
              placeholder={zh ? '群组名称（如：全栈开发 + 远程显卡测试群）' : 'Group name'}
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
            />
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{zh ? '选择群成员（可混选本机 + 远程 Agent）' : 'Select Local & Remote Agents'}</div>
              <div style={{ maxHeight: 170, overflowY: 'auto', display: 'grid', gap: 6 }}>
                {allAgents
                  .filter((a) => a.authStatus === 'ready')
                  .map((a) => (
                    <label key={a.ref} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: 8, background: 'var(--bg)', cursor: 'pointer' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={groupMembers.includes(a.ref)}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...groupMembers, a.ref]
                              : groupMembers.filter((r) => r !== a.ref);
                            setGroupMembers(next);
                            if (!next.includes(groupLead)) setGroupLead(next[0] || '');
                          }}
                        />
                        <span>{a.name}</span>
                      </span>
                      <span className={`pill ${a.origin === 'remote' ? 'cyan' : 'emerald'}`}>
                        {a.origin === 'remote' ? a.hostName : zh ? '本机' : 'Local'}
                      </span>
                    </label>
                  ))}
              </div>
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{zh ? '默认协作调度模式' : 'Collaboration Mode'}</div>
              <select className="input" value={groupMode} onChange={(e) => setGroupMode(e.target.value as any)}>
                <option value="directed">{zh ? '@点名模式（只唤醒被 @ 的 Agent，最省 Token）' : '@Directed (Mentioned agents only)'}</option>
                <option value="coordinator">{zh ? '组长拆单模式（Lead 自动拆任务派给群成员并汇总）' : 'Coordinator (Lead delegates & synthesizes)'}</option>
                <option value="handoff">{zh ? '流水线接力模式（Agent 互相 @ 交接，上限 3 棒）' : 'Handoff Pipeline (Max 3 auto-hops)'}</option>
              </select>
            </div>
            {groupMode === 'coordinator' && groupMembers.length > 0 && (
              <div style={{ display: 'grid', gap: 6 }}>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{zh ? '指定组长 (Lead Agent)' : 'Lead Coordinator'}</div>
                <select className="input" value={groupLead} onChange={(e) => setGroupLead(e.target.value)}>
                  {groupMembers.map((ref) => {
                    const a = allAgents.find((x) => x.ref === ref);
                    return (
                      <option key={ref} value={ref}>
                        {a ? a.name : ref}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setModal(null)}>{zh ? '取消' : 'Cancel'}</button>
              <button className="btn btn-primary" onClick={handleCreateGroup}>{zh ? '创建群组' : 'Create Group'}</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ACCOUNT SIGN-IN */}
      {modal === 'login' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>{zh ? '账号登录（可选）' : 'Account Sign-In (Optional)'}</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
              {zh
                ? '登录仅用于显示身份与多机列表；跨电脑连接始终需要本机配对码 + E2EE 密钥。支持免登录纯本地使用。'
                : 'Sign-in identifies your operator profile. Remote connections always require explicit local E2EE pairing.'}
            </p>
            <button
              className="btn btn-primary"
              onClick={async () => {
                try {
                  await api('/api/auth/login-gh', { method: 'POST' });
                  setModal(null);
                  notify(zh ? '已通过本机 GitHub CLI 一键登录' : 'Signed in via local GitHub CLI');
                } catch (e: any) {
                  notify(e.message);
                }
              }}
            >
              {zh ? '一键通过本机 GitHub CLI (gh) 登录' : '1-Click Sign In via GitHub CLI'}
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                placeholder={zh ? '或输入本地昵称（离线模式）' : 'Or enter a local display name'}
                value={localNameInput}
                onChange={(e) => setLocalNameInput(e.target.value)}
              />
              <button
                className="btn"
                onClick={async () => {
                  if (!localNameInput.trim()) return;
                  await api('/api/auth/login-local', { method: 'POST', body: JSON.stringify({ name: localNameInput }) });
                  setLocalNameInput('');
                  setModal(null);
                }}
              >
                {zh ? '保存' : 'Save'}
              </button>
            </div>
            {account && (
              <button
                className="btn btn-reject"
                onClick={async () => {
                  await api('/api/auth/logout', { method: 'POST' });
                  setModal(null);
                }}
              >
                {zh ? '退出当前账号' : 'Sign Out'}
              </button>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            background: 'var(--panel-2)',
            border: '1px solid var(--border-strong)',
            padding: '10px 14px',
            borderRadius: 10,
            fontSize: 13,
            zIndex: 60,
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
