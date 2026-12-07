/**
 * Composer toolbar for group chats: collaboration mode, who leads, and the mode's own bound
 * (roundtable rounds, handoff hops). Every change applies from the next message.
 */
import React from 'react';
import { Crown, Repeat, Route, Workflow } from 'lucide-react';
import { format } from '../../lib/i18n';
import { useStore } from '../../state/store';
import type { Conversation, GroupMode } from '../../types';
import { AgentMark } from '../primitives';
import { ChipMenu, type ChipOption } from './ChipMenu';

export function useGroupModes(): ChipOption<GroupMode>[] {
  const { t } = useStore();
  return [
    { value: 'directed', label: t.modeDirected, hint: t.modeDirectedHint },
    { value: 'auto', label: t.modeAuto, hint: t.modeAutoHint },
    { value: 'coordinator', label: t.modeCoordinator, hint: t.modeCoordinatorHint },
    { value: 'roundtable', label: t.modeRoundtable, hint: t.modeRoundtableHint },
    { value: 'handoff', label: t.modeHandoff, hint: t.modeHandoffHint },
  ];
}

/** Modes where the lead does something (dispatches, splits, speaks first, starts the relay). */
const LEAD_MODES: GroupMode[] = ['auto', 'coordinator', 'roundtable', 'handoff'];

export function GroupToolbar({ conv }: { conv: Conversation }) {
  const { t, actions } = useStore();
  const modes = useGroupModes();
  const leadRef = conv.leadRef || conv.members[0]?.ref || '';
  const lead = conv.members.find((m) => m.ref === leadRef);
  const rounds = String(conv.rounds || 2);
  const hops = String(conv.maxAutoHops || 3);

  return (
    <div className="composer-tools">
      <ChipMenu icon={Route} title={t.groupMode} label={modes.find((m) => m.value === conv.mode)?.label || conv.mode} value={conv.mode} options={modes} onPick={(m) => actions.setMode(conv.id, m)} />
      {LEAD_MODES.includes(conv.mode) && conv.members.length > 1 && (
        <ChipMenu
          icon={Crown}
          title={t.lead}
          label={format(t.leadChip, { name: lead?.name || '—' })}
          value={leadRef}
          options={conv.members.map((m) => ({ value: m.ref, label: m.name, hint: `@${m.handle}` }))}
          onPick={(ref) => actions.updateGroup(conv.id, { leadRef: ref })}
        />
      )}
      {conv.mode === 'roundtable' && (
        <ChipMenu
          icon={Repeat}
          title={t.roundsLabel}
          label={format(t.roundsN, { n: rounds })}
          value={rounds}
          options={['1', '2', '3'].map((n) => ({ value: n, label: format(t.roundsN, { n }) }))}
          onPick={(n) => actions.updateGroup(conv.id, { rounds: Number(n) })}
        />
      )}
      {conv.mode === 'handoff' && (
        <ChipMenu
          icon={Workflow}
          title={t.hopsLabel}
          label={format(t.hopsN, { n: hops })}
          value={hops}
          options={['1', '2', '3', '4', '5', '6'].map((n) => ({ value: n, label: format(t.hopsN, { n }) }))}
          onPick={(n) => actions.updateGroup(conv.id, { maxAutoHops: Number(n) })}
        />
      )}
      <span className="composer-members">
        {conv.members.slice(0, 6).map((m) => (
          <AgentMark key={m.ref} agent={m} size={18} />
        ))}
      </span>
    </div>
  );
}
