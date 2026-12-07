/**
 * Right-hand panel of a conversation (T3 Code's right panel): the full step-by-step process of every
 * agent turn; for tasks with a folder the changes with diffs and commit; the agent's profile card in
 * one-to-one chats and tasks; the member list in groups.
 */
import React from 'react';
import { X } from 'lucide-react';
import { selectAgents, useStore } from '../../state/store';
import { formatTime } from '../../state/settings';
import type { Conversation } from '../../types';
import { Segmented } from '../ios';
import { IconButton } from '../primitives';
import { ToolTimeline } from '../ToolTimeline';
import { AgentProfile } from '../agent/AgentProfile';
import { GroupMembers } from '../agent/GroupMembers';
import { ChangesTab } from './ChangesTab';

export type PanelTab = 'process' | 'changes' | 'profile' | 'members';

function ProcessTab({ conv }: { conv: Conversation }) {
  const { state, t, lang, settings } = useStore();
  const turns = (state.messages[conv.id] || []).filter((m) => m.senderType === 'agent' && m.meta?.tools?.length).reverse();
  if (!turns.length) return <p className="hint changes-empty">{t.noSteps}</p>;
  return (
    <div className="process-tab">
      {turns.map((m) => (
        <section key={m.id} className="process-turn">
          <header>
            <span className="process-who">{m.senderName}</span>
            <span className="process-time">{formatTime(m.createdAt, settings['chat.timeFormat'], lang)}</span>
          </header>
          <ToolTimeline tools={m.meta!.tools!} />
        </section>
      ))}
    </div>
  );
}

function ProfileTab({ conv }: { conv: Conversation }) {
  const { state, t } = useStore();
  const ref = conv.members[0]?.ref;
  const agent = selectAgents(state).find((a) => a.ref === ref);
  if (!agent) return <p className="hint changes-empty">{t.unavailable}</p>;
  return <AgentProfile agent={agent} compact hideMessage={conv.kind === 'dm'} />;
}

/** Tabs this conversation offers, in order. */
export function panelTabs(conv: Conversation): PanelTab[] {
  if (conv.kind === 'group') return ['members', 'process'];
  return conv.workspace ? ['process', 'changes', 'profile'] : ['process', 'profile'];
}

export function SidePanel({ conv, tab, onTab, onClose }: { conv: Conversation; tab: PanelTab; onTab: (t: PanelTab) => void; onClose: () => void }) {
  const { t } = useStore();
  const tabs = panelTabs(conv);
  const current: PanelTab = tabs.includes(tab) ? tab : tabs[0];
  const labels: Record<PanelTab, string> = { process: t.process, changes: t.changes, profile: t.panelProfile, members: t.panelMembers };
  return (
    <aside className="side-panel" aria-label={labels[current]}>
      <header className="side-head">
        <Segmented<PanelTab> size="sm" label={t.process} value={current} onChange={onTab} options={tabs.map((k) => [k, labels[k]])} />
        <IconButton label={t.closePanel} onClick={onClose}>
          <X size={15} strokeWidth={1.75} />
        </IconButton>
      </header>
      <div className="side-body" key={current}>
        {current === 'changes' ? (
          <ChangesTab conv={conv} />
        ) : current === 'profile' ? (
          <ProfileTab conv={conv} />
        ) : current === 'members' ? (
          <GroupMembers conv={conv} />
        ) : (
          <ProcessTab conv={conv} />
        )}
      </div>
    </aside>
  );
}
