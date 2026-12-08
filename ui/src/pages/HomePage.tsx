/**
 * New-conversation home (Claude Code / Codex "new session"): one box to type into, with the agent,
 * where it works — this computer (the default) or a project folder — where in that folder (separate
 * worktree or in place) and the permission mode underneath. There is no chat-only mode: every
 * conversation is an agent working somewhere.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Folder, FolderOpen, GitBranch, Monitor, ShieldCheck, Users } from 'lucide-react';
import { api } from '../lib/api';
import { canWorkInFolder, providerLabel } from '../lib/agents';
import { format } from '../lib/i18n';
import { folderName, groupProjects } from '../lib/projects';
import { nativeFolderPicker, selectAgents, useStore } from '../state/store';
import { useShell } from '../shell/shell-context';
import type { AgentInfo, FolderInfo, PermissionMode } from '../types';
import { AgentMark } from '../components/primitives';
import { useDismiss } from '../components/MoreMenu';
import { ChipMenu, InfoChip } from '../components/chat/ChipMenu';
import { usePermissionOptions } from '../components/chat/Composer';
import { SpinningLogo } from '../components/Logo';

/** A chip whose menu is free-form (agent list with avatars, folder list with a path box). */
function PopChip({ label, title, icon, children }: { label: React.ReactNode; title: string; icon?: React.ReactNode; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="chip-anchor" ref={ref}>
      <button type="button" className={`chip ${open ? 'is-open' : ''}`} title={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}
        <span className="chip-label">{label}</span>
        <ChevronDown size={12} strokeWidth={2} className="chip-caret" />
      </button>
      {open && (
        <div className="chip-menu is-wide" role="menu" aria-label={title}>
          <div className="chip-menu-title">{title}</div>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function AgentChip({ agents, value, onPick }: { agents: AgentInfo[]; value: AgentInfo | null; onPick: (ref: string) => void }) {
  const { t } = useStore();
  const roles = agents.filter((a) => a.persona);
  const engines = agents.filter((a) => !a.persona);
  const row = (a: AgentInfo, close: () => void) => (
    <button
      key={a.ref}
      type="button"
      role="menuitemradio"
      aria-checked={a.ref === value?.ref}
      className={a.ref === value?.ref ? 'is-on' : ''}
      onClick={() => {
        close();
        onPick(a.ref);
      }}
    >
      <AgentMark agent={a} size={20} />
      <span className="chip-opt-text">
        <span>{a.shortName || a.name}</span>
        <small>{a.persona ? format(t.runsOn, { name: a.persona.baseName }) : a.origin === 'remote' ? a.hostName : providerLabel(a.provider)}</small>
      </span>
      {a.ref === value?.ref ? <Check size={14} strokeWidth={2.2} /> : null}
    </button>
  );
  return (
    <PopChip title={t.homeAgent} icon={value ? <AgentMark agent={value} size={16} /> : null} label={value ? value.shortName || value.name : t.homeAgent}>
      {(close) => (
        <>
          {roles.length > 0 && <div className="chip-menu-caption">{t.homeRoles}</div>}
          {roles.map((a) => row(a, close))}
          {roles.length > 0 && <div className="chip-menu-caption">{t.sectionEngines}</div>}
          {engines.map((a) => row(a, close))}
        </>
      )}
    </PopChip>
  );
}

function FolderChip({ folder, recent, onPick }: { folder: string; recent: string[]; onPick: (path: string) => void }) {
  const { t } = useStore();
  const [typed, setTyped] = useState('');
  const picker = nativeFolderPicker();
  return (
    <PopChip title={t.homeFolder} icon={folder ? <Folder size={13} strokeWidth={1.9} /> : <Monitor size={13} strokeWidth={1.9} />} label={folder ? folderName(folder) : t.homeComputer}>
      {(close) => (
        <>
          <button type="button" role="menuitemradio" aria-checked={!folder} className={!folder ? 'is-on' : ''} onClick={() => { close(); onPick(''); }}>
            <Monitor size={14} strokeWidth={1.8} />
            <span className="chip-opt-text">
              <span>{t.homeComputer}</span>
              <small>{t.homeComputerHint}</small>
            </span>
            {!folder ? <Check size={14} strokeWidth={2.2} /> : null}
          </button>
          {recent.map((path) => (
            <button key={path} type="button" role="menuitemradio" aria-checked={path === folder} className={path === folder ? 'is-on' : ''} title={path} onClick={() => { close(); onPick(path); }}>
              <Folder size={14} strokeWidth={1.8} />
              <span className="chip-opt-text">
                <span>{folderName(path)}</span>
                <small className="mono">{path}</small>
              </span>
              {path === folder ? <Check size={14} strokeWidth={2.2} /> : null}
            </button>
          ))}
          {picker && (
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                close();
                const picked = await picker();
                if (picked) onPick(picked);
              }}
            >
              <FolderOpen size={14} strokeWidth={1.8} />
              <span className="chip-opt-text">
                <span>{t.homePickFolder}</span>
              </span>
            </button>
          )}
          <form
            className="chip-custom"
            onSubmit={(e) => {
              e.preventDefault();
              if (!typed.trim()) return;
              onPick(typed.trim());
              setTyped('');
              close();
            }}
          >
            <input className="input input-sm mono" value={typed} placeholder={t.homeFolderPh} aria-label={t.homeFolderPh} onChange={(e) => setTyped(e.target.value)} />
          </form>
        </>
      )}
    </PopChip>
  );
}

export function HomePage() {
  const { state, t, actions, settings } = useStore();
  const { homePreset, openNewGroup } = useShell();
  const permOptions = usePermissionOptions();
  // Only agents that can actually work on this computer (chat-only APIs live on in group chats).
  const agents = useMemo(() => selectAgents(state).filter((a) => a.authStatus === 'ready' && canWorkInFolder(a)), [state]);
  const [agentRef, setAgentRef] = useState('');
  const [cwd, setCwd] = useState('');
  const [folder, setFolder] = useState<FolderInfo | null>(null);
  const [isolate, setIsolate] = useState(settings['workspace.isolateByDefault']);
  const [mode, setMode] = useState<PermissionMode>(settings['agents.defaultPermission']);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const agent = agents.find((a) => a.ref === agentRef) || null;
  const recent = useMemo(() => {
    const fromProjects = groupProjects(state.conversations).map((p) => p.path);
    const seen = new Set<string>();
    return [...fromProjects, ...state.recentFolders].filter((p) => {
      const k = p.toLowerCase().replace(/[\\/]+$/, '');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 6);
  }, [state.conversations, state.recentFolders]);

  // Start from the preset (profile card, project "+"), else Settings → Agents → default agent.
  useEffect(() => {
    const wanted = [homePreset.agentRef, settings['agents.defaultAgent']].find((ref) => ref && agents.some((a) => a.ref === ref));
    const pick = wanted || agents[0]?.ref || '';
    setAgentRef(pick);
    setCwd(homePreset.folder || '');
    setText('');
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homePreset]);

  // Pick a default agent once the agent list arrives (first launch).
  useEffect(() => {
    if (!agentRef && agents.length) setAgentRef(agents[0].ref);
  }, [agents, agentRef]);

  // A role brings its own folder and permission mode.
  useEffect(() => {
    const role = agent?.persona;
    if (role?.folder && !homePreset.folder) setCwd(role.folder);
    if (role) setMode(role.permissionMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentRef]);

  useEffect(() => {
    if (!cwd.trim()) {
      setFolder(null);
      return;
    }
    let alive = true;
    api
      .inspectFolder(cwd.trim())
      .then((r) => alive && setFolder(r.folder))
      .catch(() => alive && setFolder(null));
    return () => {
      alive = false;
    };
  }, [cwd]);

  const canIsolate = Boolean(folder?.isGit && folder.hasCommits);
  useEffect(() => {
    setIsolate(canIsolate && settings['workspace.isolateByDefault']);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canIsolate]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 280)}px`;
  }, [text]);

  const inFolder = Boolean(cwd.trim());
  const folderBad = inFolder && folder !== null && !folder.exists;
  const ready = Boolean(agent && text.trim() && !busy && state.online && (!inFolder || folder?.exists));

  const submit = async () => {
    if (!ready || !agent) return;
    setBusy(true);
    const prompt = text.trim();
    const name = settings['agents.autoTitle'] ? undefined : prompt.split('\n')[0].slice(0, 40);
    const where = inFolder && folder ? { cwd: folder.path, isolate: isolate && canIsolate } : { computer: true };
    if (await actions.createTask({ name, agentRef: agent.ref, ...where, permissionMode: mode, prompt })) setText('');
    setBusy(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (settings['chat.sendShortcut'] === 'mod-enter' ? mod : !e.shiftKey && !mod) {
      e.preventDefault();
      submit();
    }
  };

  const placeholder = !agent ? t.homeTitle : inFolder ? format(t.homePhTask, { folder: folderName(cwd) }) : format(t.homePhComputer, { name: agent.shortName || agent.name });
  const whereOptions = [
    { value: 'isolated' as const, label: t.homeIsolated, hint: t.homeIsolatedHint },
    { value: 'inplace' as const, label: t.homeInPlace, hint: t.homeInPlaceHint },
  ];

  return (
    <div className="home">
      <div className="home-inner">
        <div className="home-hero">
          <SpinningLogo size={40} />
          <h1>{t.homeTitle}</h1>
          <p>{agents.length ? t.homeHint : t.homeNoAgents}</p>
        </div>

        <div className="composer home-composer">
          <div className="composer-box">
            <textarea ref={inputRef} rows={3} value={text} placeholder={placeholder} aria-label={placeholder} maxLength={8000} readOnly={busy} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
            <div className="composer-foot">
              <div className="composer-tools">
                {agents.length > 0 && <AgentChip agents={agents} value={agent} onPick={setAgentRef} />}
                {agent && <FolderChip folder={cwd} recent={recent} onPick={setCwd} />}
                {inFolder && folder?.exists && (canIsolate ? (
                  <ChipMenu icon={GitBranch} title={t.homeWhere} label={isolate ? t.homeIsolated : t.homeInPlace} value={isolate ? 'isolated' : 'inplace'} options={whereOptions} onPick={(v) => setIsolate(v === 'isolated')} />
                ) : (
                  <InfoChip icon={Folder} label={t.homeInPlace} title={folder.isGit ? t.homeNeedsCommit : t.homeNotGit} />
                ))}
                {agent && <ChipMenu icon={ShieldCheck} title={t.permissionMode} label={permOptions.find((o) => o.value === mode)?.label || mode} value={mode} options={permOptions} onPick={setMode} />}
              </div>
              <div className="composer-actions">
                <button type="button" className="send-btn" onClick={submit} disabled={!ready} aria-label={t.send} title={t.send}>
                  <ArrowUp size={16} strokeWidth={2.25} />
                </button>
              </div>
            </div>
          </div>
          {folderBad && <p className="home-warn">{t.folderMissing}</p>}
        </div>

        <button type="button" className="home-group" onClick={openNewGroup}>
          <Users size={14} strokeWidth={1.9} />
          {t.homeOrGroup}
          <span>{t.newGroup}</span>
        </button>
      </div>
    </div>
  );
}
