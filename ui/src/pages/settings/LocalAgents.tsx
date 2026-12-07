/** Settings → Local agents: detected CLIs, sign-in, read-only sharing to other devices, custom APIs. */
import React, { useState } from 'react';
import { FolderOpen, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { nativeFolderPicker, SESSION_PROVIDERS, useStore } from '../../state/store';
import type { AgentInfo } from '../../types';
import { Card, CardHeader } from '../../components/ios';
import { AgentMark, Button, Field, IconButton, Switch } from '../../components/primitives';

/** Coding agents are shared read-only and confined to one folder the owner picks. */
function ShareFolderForm({ agent, onDone }: { agent: AgentInfo; onDone: () => void }) {
  const { state, t, actions } = useStore();
  const [folder, setFolder] = useState(agent.sharedFolder || state.recentFolders[0] || '');
  const [busy, setBusy] = useState(false);
  const picker = nativeFolderPicker();
  const save = async () => {
    setBusy(true);
    const ok = await actions.shareAgent(agent.ref, true, folder.trim());
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <div className="share-folder">
      <p className="hint">{t.shareFolderHint}</p>
      <div className="inline-form">
        <input className="input mono input-sm" value={folder} placeholder={t.taskFolderPh} onChange={(e) => setFolder(e.target.value)} />
        {picker && (
          <IconButton
            label={t.browse}
            onClick={async () => {
              const p = await picker();
              if (p) setFolder(p);
            }}
          >
            <FolderOpen size={14} strokeWidth={1.75} />
          </IconButton>
        )}
        <Button size="sm" variant="primary" busy={busy} disabled={!folder.trim()} onClick={save}>
          {t.shareReadOnly}
        </Button>
        <Button size="sm" variant="quiet" onClick={onDone}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}

function AgentRow({ agent }: { agent: AgentInfo }) {
  const { t, actions } = useStore();
  const [askFolder, setAskFolder] = useState(false);
  const readOnlyShare = SESSION_PROVIDERS.has(agent.provider);
  const status = { ready: t.ready, needs_login: t.needsLogin, not_installed: t.notInstalled, unsupported: t.unsupported }[agent.authStatus];
  const isCustom = agent.provider === 'openai-compat';
  const remoteAllowed = agent.remoteShareAllowed ?? ['simulator', 'openai-compat', 'ollama'].includes(agent.provider);
  return (
    <div className={`agent-row ${agent.authStatus === 'not_installed' ? 'is-muted' : ''}`}>
      <div className="agent-row-main">
        <AgentMark agent={agent} size={34} status={agent.authStatus === 'ready' ? 'online' : null} />
        <div className="agent-row-text">
          <div className="agent-row-title">
            <span>{agent.name}</span>
            <span className={`tag ${agent.authStatus === 'ready' ? 'tag-ok' : agent.authStatus === 'needs_login' ? 'tag-warn' : 'tag-muted'}`}>{status}</span>
          </div>
          {agent.authSource && <div className="row-sub">{agent.authSource}</div>}
          {readOnlyShare && agent.sharedToRemote && agent.sharedFolder && <div className="row-sub share-note">{t.sharedReadOnlyAt.replace('{folder}', agent.sharedFolder)}</div>}
        </div>
        <div className="agent-row-tools">
          {agent.authStatus === 'ready' && remoteAllowed && (
            <Switch
              label={t.shareToRemote}
              checked={Boolean(agent.sharedToRemote) || askFolder}
              onChange={(v) => (v && readOnlyShare ? setAskFolder(true) : (setAskFolder(false), actions.shareAgent(agent.ref, v)))}
            />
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
      {askFolder && <ShareFolderForm agent={agent} onDone={() => setAskFolder(false)} />}
    </div>
  );
}

const ORDER = ['ready', 'needs_login', 'unsupported', 'not_installed'];

export function LocalAgents() {
  const { state, t, actions } = useStore();
  const [scanning, setScanning] = useState(false);
  const [form, setForm] = useState({ name: '', baseUrl: '', model: '', apiKey: '' });
  const [saving, setSaving] = useState(false);
  const sorted = state.localAgents.slice().sort((a, b) => ORDER.indexOf(a.authStatus) - ORDER.indexOf(b.authStatus));

  const save = async () => {
    if (!form.name || !form.baseUrl || !form.model) return actions.toast(t.fillApi, 'error');
    setSaving(true);
    if (await actions.addApi(form)) setForm({ name: '', baseUrl: '', model: '', apiKey: '' });
    setSaving(false);
  };

  return (
    <>
      <Card flush>
        <CardHeader
          title={t.secAgents}
          hint={t.shareToRemote}
          trailing={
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
          }
        />
        {sorted.map((a) => (
          <AgentRow key={a.ref} agent={a} />
        ))}
      </Card>
      <Card>
        <CardHeader icon={Plus} title={t.addApi} />
        <div className="card-form">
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
      </Card>
    </>
  );
}
