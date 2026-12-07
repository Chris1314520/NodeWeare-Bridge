/**
 * Create or edit a role, laid out like an iOS settings form: identity, standing instructions,
 * engine & model, and how it works (folder, permissions, its own concurrency cap).
 * Folder / permission / model only show for engines that can work in a folder (Claude Code, Codex).
 */
import React, { useMemo, useState } from 'react';
import { AtSign, Brain, Cpu, FolderOpen, Gauge, LifeBuoy, Minus, Palette, Plus, ShieldCheck, Trash2, UserRound, X } from 'lucide-react';
import { CLAUDE_MODELS, canWorkInFolder, engineChoices } from '../../lib/agents';
import { format } from '../../lib/i18n';
import { nativeFolderPicker, useStore } from '../../state/store';
import type { Avatar, Effort, Persona, PermissionMode } from '../../types';
import { Card, GroupLabel, LargeTitle, PageScroll, Row, Segmented } from '../ios';
import { AgentMark, Button, IconButton } from '../primitives';
import { useEffortOptions, usePermissionOptions } from '../chat/Composer';
import { AvatarPicker } from './AvatarPicker';

interface Draft {
  name: string;
  handle: string;
  avatar: Avatar;
  instructions: string;
  baseRef: string;
  model: string;
  effort: Effort | '';
  fallbackModel: string;
  folder: string;
  permissionMode: PermissionMode;
  maxConcurrent: number;
}

function draftOf(persona: Persona | null | undefined, baseRef: string, defaultPermission: PermissionMode): Draft {
  return {
    name: persona?.name || '',
    handle: persona?.handle || '',
    avatar: persona?.avatar || { emoji: '', color: 'blue' },
    instructions: persona?.instructions || '',
    baseRef: persona?.baseRef || baseRef,
    model: persona?.model || '',
    effort: persona?.effort || '',
    fallbackModel: persona?.fallbackModel || '',
    folder: persona?.folder || '',
    permissionMode: persona?.permissionMode || defaultPermission,
    maxConcurrent: persona?.maxConcurrent || 0,
  };
}

export function PersonaEditor({
  persona = null,
  baseRef = null,
  onDone,
}: {
  persona?: Persona | null;
  baseRef?: string | null;
  onDone: (saved: Persona | null) => void;
}) {
  const { state, t, actions, settings } = useStore();
  const engines = useMemo(() => engineChoices(state.localAgents), [state.localAgents]);
  const firstEngine = engines.find((a) => a.authStatus === 'ready') || engines[0];
  const [draft, setDraft] = useState<Draft>(() => draftOf(persona, baseRef || firstEngine?.ref || '', settings['agents.defaultPermission']));
  const [busy, setBusy] = useState(false);
  const effortOptions = useEffortOptions();
  const permOptions = usePermissionOptions();
  const picker = nativeFolderPicker();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const engine = engines.find((a) => a.ref === draft.baseRef) || null;
  const coding = Boolean(engine && canWorkInFolder(engine));
  const preview = { provider: engine?.provider || 'simulator', name: draft.name || '?', origin: 'local' as const, persona: { avatar: draft.avatar } };

  const save = async () => {
    if (!draft.name.trim() || !draft.baseRef || busy) return;
    setBusy(true);
    const saved = await actions.savePersona({
      ...(persona ? { id: persona.id } : {}),
      ...draft,
      name: draft.name.trim(),
      // Non-coding engines ignore these; keep them empty so the card doesn't promise what won't happen.
      ...(coding ? {} : { model: '', effort: '', fallbackModel: '', folder: '' }),
    });
    setBusy(false);
    if (saved) onDone(saved);
  };

  const remove = async () => {
    if (!persona || !window.confirm(format(t.confirmDeleteRole, { name: persona.name }))) return;
    if (await actions.deletePersona(persona.id)) onDone(null);
  };

  const browse = async () => {
    const picked = await picker?.();
    if (picked) set('folder', picked);
  };

  if (engines.length === 0) {
    return (
      <PageScroll>
        <LargeTitle title={t.newRole} />
        <Card>
          <p className="hint">{t.noEngines}</p>
          <Button onClick={() => onDone(null)}>{t.back}</Button>
        </Card>
      </PageScroll>
    );
  }

  return (
    <PageScroll>
      <LargeTitle
        title={persona ? t.editRoleTitle : t.newRole}
        trailing={
          <>
            <Button onClick={() => onDone(null)}>{t.cancel}</Button>
            <Button variant="primary" busy={busy} disabled={!draft.name.trim() || !draft.baseRef} onClick={save}>
              {persona ? t.save : t.createRole}
            </Button>
          </>
        }
      />

      <Card className="role-hero">
        <AgentMark agent={preview} size={64} />
        <div className="role-hero-fields">
          <input
            className="input role-name-input"
            aria-label={t.nameLabel}
            placeholder={t.namePh}
            value={draft.name}
            maxLength={40}
            autoFocus
            onChange={(e) => set('name', e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && save()}
          />
          <p className="hint">{engine ? format(t.runsOn, { name: engine.name }) : t.engineMissing}</p>
        </div>
      </Card>

      <GroupLabel>{t.identityLabel}</GroupLabel>
      <Card flush>
        <Row icon={AtSign} color="indigo" title={t.handleLabel} hint={t.handleHint}>
          <input className="input input-sm mono" aria-label={t.handleLabel} placeholder={draft.name ? '' : 'reviewer'} value={draft.handle} maxLength={24} onChange={(e) => set('handle', e.target.value)} />
        </Row>
        <div className="ios-row has-icon is-stacked">
          <span className="ios-badge" style={{ '--badge': '#d6336c', '--size': '30px' } as React.CSSProperties} aria-hidden>
            <Palette size={16} strokeWidth={2.1} />
          </span>
          <span className="ios-row-text">
            <span className="ios-row-title">{t.avatarLabel}</span>
            <AvatarPicker value={draft.avatar} onChange={(avatar) => set('avatar', avatar)} />
          </span>
        </div>
      </Card>

      <GroupLabel>{t.instructionsLabel}</GroupLabel>
      <Card>
        <textarea
          className="input textarea role-instructions"
          aria-label={t.instructionsLabel}
          rows={6}
          maxLength={4000}
          placeholder={t.instructionsPh}
          value={draft.instructions}
          onChange={(e) => set('instructions', e.target.value)}
        />
        <p className="hint">
          {t.instructionsHint} · {draft.instructions.length} / 4000
        </p>
      </Card>

      <GroupLabel>{t.brainLabel}</GroupLabel>
      <Card flush>
        <Row icon={UserRound} color="blue" title={t.engineLabel}>
          <select className="input input-sm select-setting" aria-label={t.engineLabel} value={draft.baseRef} onChange={(e) => set('baseRef', e.target.value)}>
            {engines.map((a) => (
              <option key={a.ref} value={a.ref}>
                {a.name}
                {a.authStatus === 'ready' ? '' : ` · ${t.needsLogin}`}
              </option>
            ))}
          </select>
        </Row>
        {coding && (
          <>
            <Row icon={Cpu} color="slate" title={t.modelLabel}>
              <input className="input input-sm mono" list="nw-role-models" aria-label={t.modelLabel} placeholder={t.modelDefault} value={draft.model} maxLength={80} onChange={(e) => set('model', e.target.value)} />
              <datalist id="nw-role-models">{engine?.provider === 'claude' && CLAUDE_MODELS.map((m) => <option key={m} value={m} />)}</datalist>
            </Row>
            <Row icon={Brain} color="purple" title={t.effortLabel}>
              <select className="input input-sm select-setting" aria-label={t.effortLabel} value={draft.effort} onChange={(e) => set('effort', e.target.value as Effort | '')}>
                {effortOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Row>
            {engine?.provider === 'claude' && (
              <Row icon={LifeBuoy} color="orange" title={t.fallbackLabel} hint={t.fallbackHint}>
                <input className="input input-sm mono" aria-label={t.fallbackLabel} placeholder="claude-sonnet-5-5" value={draft.fallbackModel} maxLength={80} onChange={(e) => set('fallbackModel', e.target.value)} />
              </Row>
            )}
          </>
        )}
      </Card>

      <GroupLabel>{t.workLabel}</GroupLabel>
      <Card flush>
        {coding && (
          <>
            <Row icon={FolderOpen} color="teal" title={t.folderLabel} hint={t.folderRoleHint}>
              <span className="inline-form">
                <input className="input input-sm mono" list="nw-recent-folders-role" aria-label={t.folderLabel} placeholder={t.folderNone} value={draft.folder} onChange={(e) => set('folder', e.target.value)} />
                <datalist id="nw-recent-folders-role">
                  {state.recentFolders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
                {picker && (
                  <Button size="sm" onClick={browse}>
                    {t.browse}
                  </Button>
                )}
                {draft.folder && (
                  <IconButton label={t.folderNone} onClick={() => set('folder', '')}>
                    <X size={14} />
                  </IconButton>
                )}
              </span>
            </Row>
            <Row icon={ShieldCheck} color="green" title={t.permissionMode} hint={permOptions.find((o) => o.value === draft.permissionMode)?.hint}>
              <Segmented<PermissionMode>
                size="sm"
                label={t.permissionMode}
                value={draft.permissionMode}
                onChange={(v) => set('permissionMode', v)}
                options={permOptions.map((o) => [o.value, o.label])}
              />
            </Row>
          </>
        )}
        <Row icon={Gauge} color="red" title={t.maxAtOnce} hint={t.maxAtOnceHint}>
          <span className="stepper">
            <IconButton label="−" disabled={draft.maxConcurrent <= 0} onClick={() => set('maxConcurrent', Math.max(0, draft.maxConcurrent - 1))}>
              <Minus size={14} />
            </IconButton>
            <span className="stepper-value">{draft.maxConcurrent ? format(t.nAtOnce, { n: draft.maxConcurrent }) : t.followGlobal}</span>
            <IconButton label="+" disabled={draft.maxConcurrent >= 8} onClick={() => set('maxConcurrent', Math.min(8, draft.maxConcurrent + 1))}>
              <Plus size={14} />
            </IconButton>
          </span>
        </Row>
      </Card>

      <p className="hint role-note">{t.localOnlyNote}</p>

      {persona && (
        <Card flush>
          <Row icon={Trash2} color="red" title={t.deleteRole} danger onClick={remove} />
        </Card>
      )}
    </PageScroll>
  );
}
