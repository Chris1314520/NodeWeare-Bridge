/**
 * Me page (iOS "我"): who you are on this PC, at-a-glance numbers, quick actions, sign-in,
 * and this device's security credentials.
 */
import React, { useState } from 'react';
import { BadgeCheck, CircleUser, FolderGit2, LogOut, Moon, Palette, QrCode, Sun, UserRound } from 'lucide-react';
import { selectAgents, useStore } from '../state/store';
import { useShell } from '../shell/shell-context';
import { Card, CardHeader, LargeTitle, PageScroll, Pill, Row, StatTile } from '../components/ios';
import { SpinningLogo } from '../components/Logo';
import { Button, IconButton } from '../components/primitives';

export function MePage() {
  const { state, t, actions } = useStore();
  const { openNewTask } = useShell();
  const [name, setName] = useState('');
  const acct = state.account;
  const dark = document.documentElement.dataset.theme === 'dark';
  const readyAgents = selectAgents(state).filter((a) => a.authStatus === 'ready').length;
  const runningTasks = state.conversations.filter((c) => c.kind === 'task' && state.busy[c.id]).length;
  const initial = (acct?.name || state.device?.hostName || 'N').trim().slice(0, 1).toUpperCase();

  return (
    <PageScroll>
      <LargeTitle title={t.navMe} sub={t.meSub} />

      <Card>
        <div className="me-hero">
          {acct?.avatarUrl ? <img className="me-hero-avatar" src={acct.avatarUrl} alt="" /> : <span className="me-hero-avatar">{initial}</span>}
          <div className="me-hero-text">
            <h2>{acct ? acct.name : t.signedOut}</h2>
            <p>{acct ? `@${acct.login} · ${state.device?.hostName || ''}` : state.device?.hostName}</p>
          </div>
          {acct && (
            <IconButton label={t.signOut} onClick={() => actions.signOut()}>
              <LogOut size={16} strokeWidth={1.8} />
            </IconButton>
          )}
        </div>
      </Card>

      <div className="stat-grid">
        <StatTile label={t.metricComputers} value={1 + state.remotePeers.filter((p) => p.connected).length} />
        <StatTile label={t.metricAgents} value={readyAgents} tone="accent" />
        <StatTile label={t.metricApprovals} value={state.approvals.length} tone={state.approvals.length ? 'redline' : 'ink'} />
        <StatTile label={t.metricTasks} value={runningTasks} tone={runningTasks ? 'ok' : 'ink'} />
      </div>

      <Card flush>
        <CardHeader title={t.quickActions} />
        <Row icon={FolderGit2} color="blue" title={t.qaNewTask} value="Ctrl + N" onClick={() => openNewTask(null)} />
        <Row icon={QrCode} color="green" title={t.qaPairPhone} onClick={() => actions.setNav('devices')} />
        <Row
          icon={dark ? Sun : Moon}
          color="indigo"
          title={dark ? t.qaToLight : t.qaToDark}
          onClick={() => actions.patchSettings({ 'appearance.theme': dark ? 'light' : 'dark' })}
        />
        <Row icon={Palette} color="purple" title={t.qaSettings} value="Ctrl + ," onClick={() => actions.setNav('settings')} />
      </Card>

      <Card>
        <CardHeader icon={UserRound} title={t.accountCard} hint={t.accountHint} />
        <div className="card-form">
          {!acct && (
            <Button onClick={() => actions.signInGh()}>
              <CircleUser size={15} strokeWidth={1.8} />
              {t.signInGh}
            </Button>
          )}
          <div className="inline-form">
            <input className="input" placeholder={t.orLocalName} aria-label={t.orLocalName} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <Button
              disabled={!name.trim()}
              onClick={async () => {
                if (await actions.signInLocal(name.trim())) setName('');
              }}
            >
              {t.save}
            </Button>
          </div>
        </div>
      </Card>

      {state.device && (
        <Card>
          <CardHeader icon={BadgeCheck} title={t.deviceCredentials} trailing={<Pill tone={state.device.awayMode ? 'redline' : 'ok'}>{state.device.awayMode ? t.awayOnShort : t.standardMode}</Pill>} />
          <dl className="facts">
            <div>
              <dt>{t.fingerprint}</dt>
              <dd className="mono">{state.device.fingerprint}</dd>
            </div>
            <div>
              <dt>{t.deviceId}</dt>
              <dd className="mono">{state.device.deviceId}</dd>
            </div>
          </dl>
        </Card>
      )}

      <div className="me-foot">
        <SpinningLogo size={30} />
        <span>NodeWeare {state.app?.version || ''}</span>
      </div>
    </PageScroll>
  );
}
