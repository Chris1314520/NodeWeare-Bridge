/**
 * New task (T3 Code "new thread" / Orca "new workspace"): one coding agent, one folder,
 * optionally an isolated git worktree, a permission mode, and the first instruction.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { FolderOpen, GitBranch } from 'lucide-react';
import { nativeFolderPicker, SESSION_PROVIDERS, useStore } from '../state/store';
import { api } from '../lib/api';
import type { FolderInfo, PermissionMode } from '../types';
import { AgentMark, Button, Dialog, Field, Switch } from './primitives';

export function PermissionPicker({ value, onChange }: { value: PermissionMode; onChange: (m: PermissionMode) => void }) {
  const { t } = useStore();
  const modes: Array<[PermissionMode, string, string]> = [
    ['supervised', t.permSupervised, t.permSupervisedHint],
    ['edits', t.permEdits, t.permEditsHint],
    ['full', t.permFull, t.permFullHint],
  ];
  return (
    <div className="mode-options" role="radiogroup">
      {modes.map(([m, label, hint]) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} className={`mode-option ${value === m ? 'is-on' : ''}`} onClick={() => onChange(m)}>
          <span className="mode-label">{label}</span>
          <span className="mode-hint">{hint}</span>
        </button>
      ))}
    </div>
  );
}

export function NewTaskDialog({ open, onClose, initialAgentRef }: { open: boolean; onClose: () => void; initialAgentRef?: string | null }) {
  const { state, t, actions, settings } = useStore();
  const agents = useMemo(
    () => state.localAgents.filter((a) => a.installed && SESSION_PROVIDERS.has(a.provider) && a.authStatus === 'ready'),
    [state.localAgents],
  );
  const [agentRef, setAgentRef] = useState('');
  const [cwd, setCwd] = useState('');
  const [folder, setFolder] = useState<FolderInfo | null>(null);
  const [isolate, setIsolate] = useState(false);
  const [mode, setMode] = useState<PermissionMode>('edits');
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const picker = nativeFolderPicker();

  useEffect(() => {
    if (!open) return;
    // Defaults come from Settings -> Agent defaults / Workspace.
    const preferred = [initialAgentRef, settings['agents.defaultAgent']].find((ref) => ref && agents.some((a) => a.ref === ref));
    setAgentRef(preferred || agents[0]?.ref || '');
    setCwd(state.recentFolders[0] || '');
    setIsolate(settings['workspace.isolateByDefault']);
    setMode(settings['agents.defaultPermission']);
    setName('');
    setPrompt('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A role brings its own folder and permission mode.
  useEffect(() => {
    if (!open) return;
    const role = agents.find((a) => a.ref === agentRef)?.persona;
    if (role?.folder) setCwd(role.folder);
    if (role) setMode(role.permissionMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentRef, open]);

  // Validate the folder as the user types / picks it (debounced).
  useEffect(() => {
    if (!open || !cwd.trim()) {
      setFolder(null);
      return;
    }
    const timer = setTimeout(() => {
      api.inspectFolder(cwd.trim()).then((r) => setFolder(r.folder)).catch(() => setFolder(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [cwd, open]);
  useEffect(() => {
    if (folder && (!folder.isGit || !folder.hasCommits)) setIsolate(false);
    else if (folder?.isGit && folder.hasCommits && open) setIsolate(settings['workspace.isolateByDefault']);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder]);

  const browse = async () => {
    const picked = await picker?.();
    if (picked) setCwd(picked);
  };

  // Empty name + Settings -> auto title: the host titles the task from the first message.
  const fromPrompt = prompt.trim().split('\n')[0].slice(0, 40) || t.untitledTask;
  const taskName = name.trim() || (settings['agents.autoTitle'] ? '' : fromPrompt);
  const canCreate = Boolean(agentRef && folder?.exists && !busy);

  const create = async () => {
    if (!canCreate) return;
    setBusy(true);
    const ok = await actions.createTask({ name: taskName || undefined, agentRef, cwd: folder!.path, isolate, permissionMode: mode, prompt });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t.newTask}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button variant="primary" busy={busy} disabled={!canCreate} onClick={create}>
            {t.startTask}
          </Button>
        </>
      }
    >
      {agents.length === 0 ? (
        <p className="hint">{t.noTaskAgents}</p>
      ) : (
        <div className="field">
          <span className="field-label">{t.taskAgent}</span>
          <div className="agent-choice">
            {agents.map((a) => (
              <button key={a.ref} type="button" className={`agent-choice-item ${agentRef === a.ref ? 'is-on' : ''}`} aria-pressed={agentRef === a.ref} onClick={() => setAgentRef(a.ref)}>
                <AgentMark agent={a} size={22} />
                <span>{a.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <Field label={t.taskFolder} hint={folder && !folder.exists ? t.folderMissing : folder?.isGit ? `${t.gitRepo} · ${folder.branch || 'HEAD'}` : folder?.exists ? t.plainFolder : undefined}>
        <div className="inline-form">
          <input className="input mono" list="nw-recent-folders" placeholder={t.taskFolderPh} value={cwd} onChange={(e) => setCwd(e.target.value)} />
          {picker && (
            <Button onClick={browse}>
              <FolderOpen size={14} strokeWidth={1.75} />
              {t.browse}
            </Button>
          )}
        </div>
        <datalist id="nw-recent-folders">
          {state.recentFolders.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
      </Field>

      <div className="setting-row compact">
        <div>
          <div className="setting-title">
            <GitBranch size={14} strokeWidth={1.75} /> {t.isolateWorktree}
          </div>
          <p className="hint">{folder?.isGit && !folder.hasCommits ? t.isolateNeedsCommit : t.isolateHint}</p>
        </div>
        <Switch label={t.isolateWorktree} checked={isolate} disabled={!folder?.isGit || !folder.hasCommits} onChange={setIsolate} />
      </div>

      <div className="field">
        <span className="field-label">{t.permissionMode}</span>
        <PermissionPicker value={mode} onChange={setMode} />
      </div>

      <Field label={t.firstInstruction}>
        <textarea className="input textarea" rows={3} placeholder={t.firstInstructionPh} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </Field>
      <Field label={t.taskName}>
        <input className="input" placeholder={fromPrompt} value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
      </Field>
    </Dialog>
  );
}
