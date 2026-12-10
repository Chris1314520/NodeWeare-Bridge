/**
 * Devices page (iOS "设备"): this computer and how it is reachable, the phone pairing code,
 * phones that may approve with Face ID, other computers you pulled agents from, Away Guard, and what
 * end-to-end encryption protects.
 */
import React, { useState } from 'react';
import { Fingerprint, Laptop, Link2, Lock, LockKeyhole, Monitor, RotateCcw, ScanFace, Smartphone, Unplug, Zap } from 'lucide-react';
import { format } from '../lib/i18n';
import { useStore } from '../state/store';
import { Card, CardHeader, LargeTitle, PageScroll, Pill, Row } from '../components/ios';
import { PairingCode } from '../components/PairingCode';
import { Button, Switch } from '../components/primitives';

export function connectionScope(origin: string, tunnel: boolean, t: { tunnelConnection: string; localConnection: string; lanConnection: string }) {
  if (tunnel) return t.tunnelConnection;
  return /^(?:https?:\/\/)(?:127\.0\.0\.1|localhost)(?::|\/|$)/.test(origin) ? t.localConnection : t.lanConnection;
}

function RemoteComputers() {
  const { state, t, actions } = useStore();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<null | 'link' | 'demo'>(null);
  const connect = async () => {
    if (!link.trim()) return;
    setBusy('link');
    if (await actions.connectRemote(link.trim())) setLink('');
    setBusy(null);
  };
  return (
    <Card flush>
      <CardHeader icon={Monitor} title={t.otherComputers} hint={t.stepRemoteHint} />
      {state.remotePeers.map((p) => (
        <Row
          key={p.peerDeviceId}
          icon={Laptop}
          color={p.connected ? 'green' : 'gray'}
          title={p.hostName}
          hint={`${p.connected ? t.online : t.offline} · ${format(t.agentsOnPc, { n: p.agents.length })}${p.agents.length ? ` · ${p.agents.map((a) => a.shortName || a.name).join('、')}` : ''}`}
        >
          <Button size="sm" variant="quiet" onClick={() => actions.disconnectRemote(p.peerDeviceId)}>
            <Unplug size={14} strokeWidth={1.8} />
            {t.disconnect}
          </Button>
        </Row>
      ))}
      <div className="card-form">
        <div className="inline-form">
          <input className="input mono" placeholder={t.pairingLinkPh} value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && connect()} />
          <Button variant="primary" busy={busy === 'link'} disabled={!link.trim()} onClick={connect}>
            <Link2 size={14} strokeWidth={1.9} />
            {t.connect}
          </Button>
        </div>
        <button
          type="button"
          className="link link-quiet"
          disabled={busy === 'demo'}
          onClick={async () => {
            setBusy('demo');
            await actions.demoRemote();
            setBusy(null);
          }}
        >
          <Zap size={13} strokeWidth={1.75} />
          {t.tryDemoRemote}
        </button>
      </div>
    </Card>
  );
}

export function DevicesPage() {
  const { state, t, actions } = useStore();
  const [armReset, setArmReset] = useState(false);
  const d = state.device;
  return (
    <PageScroll>
      <LargeTitle title={t.navDevices} sub={t.devicesSub} count={state.remotePeers.filter((p) => p.connected).length + 1} />

      {d && (
        <Card flush>
          <div className="device-hero">
            <span className="device-hero-icon">
              <Laptop size={26} strokeWidth={1.8} />
            </span>
            <div className="device-hero-text">
              <h2>{d.hostName}</h2>
              <p>
                {t.thisComputer} · {connectionScope(d.publicOrigin, d.tunnel, t)}
              </p>
            </div>
            <Pill tone={state.online ? 'ok' : 'muted'}>{state.online ? t.online : t.offline}</Pill>
          </div>
          <Row icon={Fingerprint} color="slate" title={t.fingerprint} value={<span className="mono">{d.fingerprint}</span>} />
          <Row icon={Monitor} color="gray" title={t.deviceId} value={<span className="mono">{d.deviceId}</span>} />
          <Row icon={LockKeyhole} color="red" title={t.awayMode} hint={t.awayModeHint}>
            <Switch label={t.awayMode} checked={d.awayMode} onChange={(v) => actions.setAway(v)} />
          </Row>
          <Row icon={RotateCcw} color="orange" title={t.resetPairing} hint={t.resetPairingHint}>
            {armReset ? (
              <Button
                variant="danger"
                size="sm"
                onClick={async () => {
                  await actions.resetPairing();
                  setArmReset(false);
                }}
              >
                {t.resetConfirm}
              </Button>
            ) : (
              <Button size="sm" onClick={() => setArmReset(true)}>
                {t.resetPairing}
              </Button>
            )}
          </Row>
        </Card>
      )}

      <Card>
        <CardHeader icon={Smartphone} title={t.phoneCard} hint={t.stepPhoneHint} />
        <PairingCode />
        {d?.phoneApprovers?.map((phone) => (
          <Row
            key={phone.keyId}
            icon={ScanFace}
            color="green"
            title={`${phone.name} · ${t.phoneApprover}`}
            hint={`${t.phoneApproverHint} · ${phone.keyId.match(/.{4}/g)?.join(' ')}`}
          >
            <Button size="sm" onClick={() => actions.revokePhoneApprover(phone.keyId)}>
              {t.removeApprover}
            </Button>
          </Row>
        ))}
      </Card>

      <RemoteComputers />

      <Card>
        <CardHeader icon={Lock} title={t.e2eeTitle} hint={t.e2eeHint} />
      </Card>
    </PageScroll>
  );
}
