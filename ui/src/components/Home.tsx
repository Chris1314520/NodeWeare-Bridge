/** First-run / idle surface: the three things a new user does, in the order they do them. */
import React, { useState } from 'react';
import { ArrowRight, Copy, FolderGit2, Laptop, QrCode, Radio, SquarePen, Zap } from 'lucide-react';
import { selectAgents, useStore } from '../state/store';
import { AgentMark, Button } from './primitives';

export function PairingCode({ compact = false }: { compact?: boolean }) {
  const { state, t, actions } = useStore();
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const device = state.device;
  if (!device) return <div className="qr-frame is-loading" />;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(device.pairUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { actions.toast(t.copyFailed, 'error'); }
  };
  return (
    <div className={`pairing ${compact ? 'is-compact' : ''}`}>
      {revealed && <><div className="qr-frame"><img src={device.qrDataUrl} alt={t.showPairing} /></div><p className="hint">{t.fingerprint}: <span className="mono">{device.fingerprint}</span></p></>}
      <div className="pairing-actions">
        <Button size="sm" variant={revealed ? 'ghost' : 'primary'} onClick={() => setRevealed(!revealed)}><QrCode size={15}/>{revealed ? t.hidePairing : t.showPairing}</Button>
        {revealed &&
        <Button size="sm" onClick={copy}>
          <Copy size={14} strokeWidth={1.75} />
          {copied ? t.copied : t.copyLink}
        </Button>}
      </div>
      {!device.tunnel && device.publicOrigin.includes('127.0.0.1') && <p className="hint">{t.lanHint}</p>}
    </div>
  );
}

const SESSION_PROVIDERS = new Set(['claude', 'codex']);

export function Home({ onManage, onNewTask }: { onManage: () => void; onNewTask: (agentRef?: string | null) => void }) {
  const { state, t, actions } = useStore();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<null | 'link' | 'demo'>(null);
  const ready = selectAgents(state).filter((a) => a.authStatus === 'ready').slice(0, 6);
  const tasks = state.conversations.filter((c) => c.kind === 'task').slice(0, 5);

  const connect = async () => {
    if (!link.trim()) return;
    setBusy('link');
    if (await actions.connectRemote(link.trim())) setLink('');
    setBusy(null);
  };
  const demo = async () => {
    setBusy('demo');
    await actions.demoRemote();
    setBusy(null);
  };

  return (
    <div className="home">
      <div className="home-inner">
        <div className="home-heading"><div><h1 className="home-title">{t.homeTitle}</h1><p className="home-device"><Laptop size={15}/>{state.device?.hostName || 'NodeWeare'} <span className="home-separator">·</span> {state.online ? t.online : t.offline}</p></div><Button size="sm" onClick={onManage}><Radio size={15}/>{t.manageDevices}</Button></div>
        <p className="home-lead">{t.homeLead}</p>
        <section className="task-launch" aria-label={t.taskOverview}>
          <div className="task-launch-head">
            <div>
              <h2>{t.startCodingTask}</h2>
              <p className="hint">{t.startCodingTaskHint}</p>
            </div>
            <Button variant="primary" onClick={() => onNewTask(null)}>
              <SquarePen size={15} strokeWidth={1.75} />
              {t.newTask}
            </Button>
          </div>
          {tasks.length > 0 && (
            <ul className="recent-tasks">
              {tasks.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => actions.select(c.id)}>
                    {state.busy[c.id] ? <span className="busy-dot" /> : <FolderGit2 size={14} strokeWidth={1.75} className="recent-icon" />}
                    <span className="recent-name">{c.name}</span>
                    <span className="recent-where mono">{c.workspace?.isolated ? c.workspace.branch?.replace(/^nodeweare\//, '') : c.workspace?.cwd.split(/[\/]/).filter(Boolean).pop()}</span>
                    <ArrowRight size={14} strokeWidth={1.75} className="quick-arrow" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="home-split">
          <div className="home-col">
            <section className="home-step">
              <h2>{t.stepAgent}</h2>
              {ready.length === 0 && <p className="hint">{t.noAgents}</p>}
              <div className="quick-agents">
                {ready.map((a) => (
                  <button
                    key={a.ref}
                    type="button"
                    className="quick-agent"
                    onClick={() => (a.origin === 'local' && SESSION_PROVIDERS.has(a.provider) ? onNewTask(a.ref) : actions.openAgent(a))}
                  >
                    <AgentMark agent={a} size={28} />
                    <span className="row-main">
                      <span className="row-title">{a.shortName || a.name}</span>
                      <span className="row-sub">
                        {a.origin === 'remote' ? `${a.hostName}${a.access === 'read-only' ? ` · ${t.readOnly}` : ''}` : SESSION_PROVIDERS.has(a.provider) ? t.codingAgent : t.chatAgent}
                      </span>
                    </span>
                    <ArrowRight className="quick-arrow" size={15} strokeWidth={1.75} />
                  </button>
                ))}
              </div>
            </section>

            <section className="home-step">
              <h2>{t.stepRemote}</h2>
              <p className="hint">{t.stepRemoteHint}</p>
              <div className="inline-form">
                <input
                  className="input mono"
                  placeholder={t.pairingLinkPh}
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && connect()}
                />
                <Button variant="primary" busy={busy === 'link'} disabled={!link.trim()} onClick={connect}>
                  {t.connect}
                </Button>
              </div>
              <button type="button" className="link link-quiet" onClick={demo} disabled={busy === 'demo'}>
                <Zap size={13} strokeWidth={1.75} />
                {t.tryDemoRemote}
              </button>
            </section>
          </div>

          <section className="home-step home-phone">
            <h2>{t.stepPhone}</h2>
            <p className="hint">{t.stepPhoneHint}</p>
            <PairingCode />
          </section>
        </div>
      </div>
    </div>
  );
}
