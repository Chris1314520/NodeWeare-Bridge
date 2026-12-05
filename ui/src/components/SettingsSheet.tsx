/** Right-edge sheet holding everything that is configuration rather than conversation. */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LogOut, RefreshCw, Trash2, X, Zap } from 'lucide-react';
import { useStore } from '../state/store';
import type { AgentInfo } from '../types';
import { AgentMark, Button, Field, IconButton, Switch } from './primitives';
import { PairingCode } from './Home';

export type SettingsTab = 'pairing' | 'agents' | 'remote' | 'account';

function PairingTab() {
  const { state, t, actions } = useStore();
  const [arm, setArm] = useState(false);
  const d = state.device;
  if (!d) return null;
  return (
    <div className="sheet-stack">
      <PairingCode compact />
      <dl className="facts">
        <div>
          <dt>{t.connectionMode}</dt>
          <dd>{d.tunnel ? t.tunnelConnection : /^(?:https?:\/\/)(?:127\.0\.0\.1|localhost)(?::|\/|$)/.test(d.publicOrigin) ? t.localConnection : t.lanConnection}</dd>
        </div>
        <div>
          <dt>{t.deviceId}</dt>
          <dd className="mono">{d.deviceId}</dd>
        </div>
        <div>
          <dt>{t.fingerprint}</dt>
          <dd className="mono">{d.fingerprint}</dd>
        </div>
      </dl>
      <p className="hint">{t.connectionHint}</p>
      <div className="setting-row">
        <div>
          <div className="setting-title">{t.awayMode}</div>
          <p className="hint">{t.awayModeHint}</p>
        </div>
        <Switch label={t.awayMode} checked={d.awayMode} onChange={(v) => actions.setAway(v)} />
      </div>
      <div className="setting-row">
        <div>
          <div className="setting-title">{t.resetPairing}</div>
          <p className="hint">{t.resetPairingHint}</p>
        </div>
        {arm ? (
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              await actions.resetPairing();
              setArm(false);
            }}
          >
            {t.resetConfirm}
          </Button>
        ) : (
          <Button size="sm" onClick={() => setArm(true)}>
            {t.resetPairing}
          </Button>
        )}
      </div>
    </div>
  );
}

function AgentCard({ agent }: { agent: AgentInfo }) {
  const { t, actions } = useStore();
  const status = { ready: t.ready, needs_login: t.needsLogin, not_installed: t.notInstalled, unsupported: t.unsupported }[agent.authStatus];
  const isCustom = agent.provider === 'openai-compat';
  const remoteAllowed = agent.remoteShareAllowed ?? ['simulator', 'openai-compat', 'ollama'].includes(agent.provider);
  return (
    <div className={`agent-card ${agent.authStatus === 'not_installed' ? 'is-muted' : ''}`}>
      <AgentMark agent={agent} size={28} />
      <div className="agent-card-main">
        <div className="agent-card-title">
          <span>{agent.name}</span>
          <span className={`tag ${agent.authStatus === 'ready' ? 'tag-ok' : agent.authStatus === 'needs_login' ? 'tag-warn' : 'tag-muted'}`}>{status}</span>
        </div>
        {agent.authSource && <div className="row-sub">{agent.authSource}</div>}
      </div>
      <div className="agent-card-tools">
        {agent.authStatus === 'ready' && remoteAllowed && (
          <Switch label={t.shareToRemote} checked={Boolean(agent.sharedToRemote)} onChange={(v) => actions.shareAgent(agent.ref, v)} />
        )}
        {agent.authStatus === 'ready' && !remoteAllowed && <span className="tag tag-muted">{t.localOnly}</span>}
        {agent.authStatus === 'needs_login' && agent.loginCommand && (
          <Button size="sm" onClick={() => actions.openLogin(agent.ref)}>
            {t.openLogin}
          </Button>
        )}
        {isCustom && (
          <IconButton label={t.remove} onClick={() => actions.removeApi(agent.id)}>
            <Trash2 size={14} strokeWidth={1.75} />
          </IconButton>
        )}
      </div>
    </div>
  );
}

function AgentsTab() {
  const { state, t, actions } = useStore();
  const [scanning, setScanning] = useState(false);
  const [form, setForm] = useState({ name: '', baseUrl: '', model: '', apiKey: '' });
  const [saving, setSaving] = useState(false);
  const sorted = state.localAgents
    .slice()
    .sort((a, b) => ['ready', 'needs_login', 'unsupported', 'not_installed'].indexOf(a.authStatus) - ['ready', 'needs_login', 'unsupported', 'not_installed'].indexOf(b.authStatus));

  const save = async () => {
    if (!form.name || !form.baseUrl || !form.model) return actions.toast(t.fillApi, 'error');
    setSaving(true);
    if (await actions.addApi(form)) setForm({ name: '', baseUrl: '', model: '', apiKey: '' });
    setSaving(false);
  };

  return (
    <div className="sheet-stack">
      <div className="sheet-toolbar">
        <span className="hint">{t.shareToRemote}</span>
        <Button
          size="sm"
          busy={scanning}
          onClick={async () => {
            setScanning(true);
            await actions.scanAgents();
            setScanning(false);
          }}
        >
          <RefreshCw size={13} strokeWidth={1.75} />
          {t.rescan}
        </Button>
      </div>
      <div className="agent-cards">
        {sorted.map((a) => (
          <AgentCard key={a.ref} agent={a} />
        ))}
      </div>

      <div className="sheet-group">
        <h3>{t.addApi}</h3>
        <div className="form-grid">
          <Field label={t.apiName}>
            <input className="input" placeholder="DeepSeek" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label={t.apiModel}>
            <input className="input mono" placeholder="deepseek-chat" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          </Field>
        </div>
        <Field label={t.apiBase}>
          <input className="input mono" placeholder="https://api.deepseek.com/v1" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} />
        </Field>
        <Field label={t.apiKey}>
          <input className="input mono" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
        </Field>
        <div>
          <Button variant="primary" size="sm" busy={saving} onClick={save}>
            {t.save}
          </Button>
        </div>
      </div>
    </div>
  );
}

function RemoteTab() {
  const { state, t, actions } = useStore();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="sheet-stack">
      <div className="sheet-group">
        <p className="hint">{t.connectHint}</p>
        <div className="inline-form">
          <input className="input mono" placeholder={t.pairingLinkPh} value={link} onChange={(e) => setLink(e.target.value)} />
          <Button
            variant="primary"
            busy={busy}
            disabled={!link.trim()}
            onClick={async () => {
              setBusy(true);
              if (await actions.connectRemote(link.trim())) setLink('');
              setBusy(false);
            }}
          >
            {t.connect}
          </Button>
        </div>
        <button type="button" className="link link-quiet" onClick={() => actions.demoRemote()}>
          <Zap size={13} strokeWidth={1.75} />
          {t.tryDemoRemote}
        </button>
      </div>

      {state.remotePeers.length === 0 ? (
        <p className="hint">{t.noRemote}</p>
      ) : (
        <div className="agent-cards">
          {state.remotePeers.map((p) => (
            <div key={p.peerDeviceId} className="agent-card">
              <span className={`conn ${p.connected ? '' : 'is-off'}`} />
              <div className="agent-card-main">
                <div className="agent-card-title">
                  <span>{p.hostName}</span>
                  <span className="tag tag-muted">{p.connected ? t.online : t.offline}</span>
                </div>
                <div className="row-sub">{p.agents.map((a) => a.shortName || a.name).join(' · ') || '—'}</div>
              </div>
              <Button size="sm" variant="quiet" onClick={() => actions.disconnectRemote(p.peerDeviceId)}>
                {t.disconnect}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AccountTab() {
  const { state, t, lang, actions } = useStore();
  const [name, setName] = useState('');
  const acct = state.account;
  return (
    <div className="sheet-stack">
      <div className="account-line">
        {acct?.avatarUrl ? <img className="avatar" src={acct.avatarUrl} alt="" /> : <span className="avatar avatar-blank">{(acct?.name || 'N').slice(0, 1)}</span>}
        <div>
          <div className="setting-title">{acct ? acct.name : t.signedOut}</div>
          {acct && <div className="row-sub">@{acct.login}</div>}
        </div>
        {acct && (
          <IconButton label={t.signOut} onClick={() => actions.signOut()}>
            <LogOut size={15} strokeWidth={1.75} />
          </IconButton>
        )}
      </div>
      <p className="hint">{t.accountHint}</p>
      <Button onClick={() => actions.signInGh()}>{t.signInGh}</Button>
      <Field label={t.orLocalName}>
        <div className="inline-form">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          <Button
            disabled={!name.trim()}
            onClick={async () => {
              if (await actions.signInLocal(name.trim())) setName('');
            }}
          >
            {t.save}
          </Button>
        </div>
      </Field>
      <div className="setting-row">
        <div className="setting-title">Language</div>
        <Button size="sm" onClick={() => actions.setLang(lang === 'zh' ? 'en' : 'zh')}>
          {t.language}
        </Button>
      </div>
    </div>
  );
}

export function SettingsSheet({ open, tab, onTab, onClose }: { open: boolean; tab: SettingsTab; onTab: (t: SettingsTab) => void; onClose: () => void }) {
  const { t } = useStore();
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) setMounted(true);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!mounted) return null;

  const tabs: Array<[SettingsTab, string]> = [
    ['pairing', t.tabPairing],
    ['agents', t.tabAgents],
    ['remote', t.tabRemote],
    ['account', t.tabAccount],
  ];

  return createPortal(
    <div className={`sheet-layer ${open ? 'is-open' : 'is-closing'}`} onAnimationEnd={(e) => !open && e.target === e.currentTarget && setMounted(false)}>
      <div className="sheet-scrim" onClick={onClose} />
      <aside className="sheet" role="dialog" aria-label={t.settings}>
        <header className="sheet-head">
          <h2>{t.settings}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} strokeWidth={1.75} />
          </IconButton>
        </header>
        <nav className="tabs" role="tablist" style={{ '--idx': tabs.findIndex(([k]) => k === tab), '--n': tabs.length } as React.CSSProperties}>
          {tabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => onTab(k)}>
              {label}
            </button>
          ))}
          <span className="tabs-ink" aria-hidden />
        </nav>
        <div className="sheet-body" key={tab}>
          {tab === 'pairing' && <PairingTab />}
          {tab === 'agents' && <AgentsTab />}
          {tab === 'remote' && <RemoteTab />}
          {tab === 'account' && <AccountTab />}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
