/** First-run / idle surface: the three things a new user does, in the order they do them. */
import React, { useState } from 'react';
import { ArrowRight, Copy, Laptop, QrCode, Radio, Zap } from 'lucide-react';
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

export function Home({ onManage }: { onManage: () => void }) {
  const { state, t, actions } = useStore();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<null | 'link' | 'demo'>(null);
  const ready = selectAgents(state).filter((a) => a.authStatus === 'ready').slice(0, 6);
  const readyCount = selectAgents(state).filter((a) => a.authStatus === 'ready').length;
  const running = state.conversations.filter((c) => state.busy[c.id]);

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
        <section className="workspace-overview" aria-label={t.taskOverview}>
          <dl>
            <div><dt>{t.readyAgents}</dt><dd>{readyCount}</dd></div>
            <div><dt>{t.remoteComputers}</dt><dd>{state.remotePeers.filter((p) => p.connected).length}</dd></div>
            <div><dt>{t.activeTasks}</dt><dd>{running.length}</dd></div>
            <div><dt>{t.pending}</dt><dd>{state.approvals.length}</dd></div>
          </dl>
          {running.length > 0 && <div className="overview-tasks">{running.map((c) => <button className="link" key={c.id} onClick={() => actions.select(c.id)}><span className="busy-dot" />{c.name}<ArrowRight size={14} /></button>)}</div>}
          {running.length === 0 && <p className="overview-idle">{t.noActiveTasks}</p>}
        </section>

        <div className="home-split">
          <div className="home-col">
            <section className="home-step">
              <h2>{t.stepAgent}</h2>
              {ready.length === 0 && <p className="hint">{t.noAgents}</p>}
              <div className="quick-agents">
                {ready.map((a) => (
                  <button key={a.ref} type="button" className="quick-agent" onClick={() => actions.openAgent(a)}>
                    <AgentMark agent={a} size={28} />
                    <span className="row-main">
                      <span className="row-title">{a.shortName || a.name}</span>
                      <span className="row-sub">{a.origin === 'remote' ? a.hostName : t.local}</span>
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
