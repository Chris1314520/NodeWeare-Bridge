/**
 * Agent profile card (资料卡): who the agent is, what it runs on, how it works, and what you can do
 * with it — message it, start a task, edit the role, or build a new role on it.
 * `compact` is the side-panel version inside a chat.
 */
import React from 'react';
import { Brain, Cpu, FolderOpen, Gauge, LifeBuoy, ListChecks, MessageCircle, Monitor, Pencil, ShieldCheck, Sparkles, UserPlus, UserRound } from 'lucide-react';
import { canWorkInFolder, providerLabel } from '../../lib/agents';
import { format } from '../../lib/i18n';
import { useStore } from '../../state/store';
import { useShell } from '../../shell/shell-context';
import type { AgentInfo } from '../../types';
import { Card, Pill, Row } from '../ios';
import { AgentMark, Button } from '../primitives';
import { useEffortOptions, usePermissionOptions } from '../chat/Composer';

function StatusPill({ agent }: { agent: AgentInfo }) {
  const { t } = useStore();
  if (agent.authStatus === 'ready') return <Pill tone="ok">{t.statusReady}</Pill>;
  if (agent.authStatus === 'needs_login') return <Pill tone="warn">{t.needsLogin}</Pill>;
  return <Pill tone="muted">{agent.persona ? t.engineMissing : t.unsupported}</Pill>;
}

export function AgentProfile({
  agent,
  compact = false,
  onEdit,
  onMakeRole,
  hideMessage = false,
  onOpened,
}: {
  agent: AgentInfo;
  compact?: boolean;
  onEdit?: () => void;
  onMakeRole?: () => void;
  /** Called after "Message" opened the chat (the Agents page switches to it). */
  onOpened?: () => void;
  /** Hide "Message" when the card is already shown inside that chat. */
  hideMessage?: boolean;
}) {
  const { t, actions } = useStore();
  const { openNewTask } = useShell();
  const effortOptions = useEffortOptions();
  const permOptions = usePermissionOptions();
  const p = agent.persona;
  const ready = agent.authStatus === 'ready';
  const coding = canWorkInFolder(agent);
  const where = agent.origin === 'remote' ? `${agent.hostName}${agent.access === 'read-only' ? ` · ${t.readOnly}` : ''}` : `${t.local} · ${agent.hostName}`;

  return (
    <div className={`agent-profile ${compact ? 'is-compact' : ''}`}>
      <Card className="profile-hero">
        <AgentMark agent={agent} size={compact ? 52 : 72} status={ready ? 'online' : null} />
        <div className="profile-hero-text">
          <h2>{agent.shortName || agent.name}</h2>
          <p className="profile-handle">@{agent.handle}</p>
          <div className="profile-pills">
            {p && <Pill tone="accent">{t.roleBadge}</Pill>}
            <Pill>{providerLabel(agent.provider)}</Pill>
            <StatusPill agent={agent} />
          </div>
          {p && <p className="hint">{format(t.runsOn, { name: p.baseName })}</p>}
        </div>
      </Card>

      <div className="profile-actions">
        {!hideMessage && (
          <Button variant="primary" disabled={agent.origin === 'local' && !ready} onClick={async () => (await actions.openAgent(agent)) && onOpened?.()}>
            <MessageCircle size={15} strokeWidth={2} />
            {t.sendMessage}
          </Button>
        )}
        {coding && ready && (
          <Button onClick={() => openNewTask(agent.ref)}>
            <ListChecks size={15} strokeWidth={2} />
            {t.newTaskWith}
          </Button>
        )}
        {p && onEdit && (
          <Button onClick={onEdit}>
            <Pencil size={14} strokeWidth={2} />
            {t.editRole}
          </Button>
        )}
        {!p && agent.origin === 'local' && onMakeRole && (
          <Button onClick={onMakeRole}>
            <UserPlus size={15} strokeWidth={2} />
            {t.makeRoleFrom}
          </Button>
        )}
      </div>

      {p && (
        <Card className="profile-instructions">
          <h3>{t.instructionsLabel}</h3>
          {p.instructions ? <p className="profile-instructions-text">{p.instructions}</p> : <p className="hint">{t.noInstructions}</p>}
        </Card>
      )}

      <Card flush>
        <Row icon={UserRound} color="blue" title={t.engineLabel} value={p ? p.baseName : agent.name} />
        {coding && (
          <>
            <Row icon={Cpu} color="slate" title={t.modelLabel} value={<span className="mono">{p?.model || agent.model || t.modelDefault}</span>} />
            {p && <Row icon={Brain} color="purple" title={t.effortLabel} value={effortOptions.find((o) => o.value === p.effort)?.label || t.effortDefault} />}
            {p?.fallbackModel && <Row icon={LifeBuoy} color="orange" title={t.fallbackLabel} value={<span className="mono">{p.fallbackModel}</span>} />}
            {p && <Row icon={FolderOpen} color="teal" title={t.folderLabel} value={<span className="mono profile-path" title={p.folder}>{p.folder || t.folderNone}</span>} />}
            {p && <Row icon={ShieldCheck} color="green" title={t.permissionMode} value={permOptions.find((o) => o.value === p.permissionMode)?.label} />}
          </>
        )}
        {p && <Row icon={Gauge} color="red" title={t.maxAtOnce} value={p.maxConcurrent ? format(t.nAtOnce, { n: p.maxConcurrent }) : t.followGlobal} />}
        <Row icon={Monitor} color="gray" title={t.whereLabel} value={where} />
        {!p && agent.capabilities?.length > 0 && (
          <Row icon={Sparkles} color="indigo" title={t.skillsLabel}>
            <span className="profile-skills">
              {agent.capabilities.slice(0, 6).map((c) => (
                <span key={c} className="chip-mini">
                  {c}
                </span>
              ))}
            </span>
          </Row>
        )}
      </Card>

      {p && <p className="hint role-note">{t.localOnlyNote}</p>}
    </div>
  );
}
