/**
 * Group members (side panel): who is in the group, who leads, add / remove members, and each
 * member's profile card one tap away (shown in place, with a back button).
 */
import React, { useState } from 'react';
import { ChevronLeft, Crown, Plus, UserMinus } from 'lucide-react';
import { format } from '../../lib/i18n';
import { providerLabel } from '../../lib/agents';
import { selectAgents, useStore } from '../../state/store';
import type { Conversation } from '../../types';
import { AgentMark, Button, IconButton } from '../primitives';
import { AgentProfile } from './AgentProfile';

export function GroupMembers({ conv }: { conv: Conversation }) {
  const { state, t, actions } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const agents = selectAgents(state);
  const byRef = new Map(agents.map((a) => [a.ref, a]));
  const lead = conv.leadRef || conv.members[0]?.ref;
  const refs = conv.members.map((m) => m.ref);
  const addable = agents.filter((a) => a.authStatus === 'ready' && !refs.includes(a.ref));

  const opened = open ? byRef.get(open) : null;
  if (open && opened) {
    return (
      <div className="members-profile">
        <Button size="sm" variant="quiet" onClick={() => setOpen(null)}>
          <ChevronLeft size={15} />
          {t.back}
        </Button>
        <AgentProfile agent={opened} compact />
      </div>
    );
  }

  const setMembers = (memberRefs: string[]) => actions.updateGroup(conv.id, { memberRefs });

  return (
    <div className="members">
      <p className="members-count">{format(t.membersCount, { n: conv.members.length })}</p>
      <ul className="members-list">
        {conv.members.map((m) => {
          const agent = byRef.get(m.ref);
          const isLead = m.ref === lead;
          return (
            <li key={m.ref} className={`member-row ${agent ? '' : 'is-gone'}`}>
              <button type="button" className="member-main" disabled={!agent} onClick={() => setOpen(m.ref)}>
                <AgentMark agent={m} size={34} status={agent?.authStatus === 'ready' ? 'online' : null} />
                <span className="member-text">
                  <span className="member-name">
                    {m.name}
                    {isLead && (
                      <span className="lead-badge">
                        <Crown size={10} strokeWidth={2.4} />
                        {t.leadBadge}
                      </span>
                    )}
                  </span>
                  <span className="member-sub">
                    @{m.handle} · {agent ? (agent.persona ? agent.persona.baseName : providerLabel(m.provider)) : t.unavailable}
                  </span>
                </span>
              </button>
              <span className="member-tools">
                {!isLead && (
                  <IconButton label={t.setLead} onClick={() => actions.updateGroup(conv.id, { leadRef: m.ref })}>
                    <Crown size={14} strokeWidth={1.9} />
                  </IconButton>
                )}
                {conv.members.length > 1 && (
                  <IconButton label={t.removeMember} onClick={() => setMembers(refs.filter((r) => r !== m.ref))}>
                    <UserMinus size={14} strokeWidth={1.9} />
                  </IconButton>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      {adding ? (
        addable.length ? (
          <ul className="members-list is-adding">
            {addable.map((a) => (
              <li key={a.ref} className="member-row">
                <button
                  type="button"
                  className="member-main"
                  onClick={() => {
                    setMembers([...refs, a.ref]);
                    setAdding(false);
                  }}
                >
                  <AgentMark agent={a} size={30} />
                  <span className="member-text">
                    <span className="member-name">{a.shortName || a.name}</span>
                    <span className="member-sub">
                      @{a.handle} · {a.origin === 'remote' ? a.hostName : t.local}
                    </span>
                  </span>
                  <Plus size={15} className="member-add-icon" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">{t.noMoreAgents}</p>
        )
      ) : (
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus size={14} />
          {t.addMember}
        </Button>
      )}
      <p className="hint members-hint">{t.memberLeadHint}</p>
    </div>
  );
}
