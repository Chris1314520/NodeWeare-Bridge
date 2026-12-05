import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { selectAgents, useStore } from '../state/store';
import type { GroupMode } from '../types';
import { AgentMark, Button, Dialog, Field } from './primitives';

export function NewGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, t, actions } = useStore();
  const candidates = selectAgents(state).filter((a) => a.authStatus === 'ready');
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [mode, setMode] = useState<GroupMode>('directed');
  const [lead, setLead] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial = candidates.slice(0, 2).map((a) => a.ref);
    setName('');
    setMembers(initial);
    setLead(initial[0] || '');
    setMode('directed');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = (ref: string) => {
    const next = members.includes(ref) ? members.filter((r) => r !== ref) : [...members, ref];
    setMembers(next);
    if (!next.includes(lead)) setLead(next[0] || '');
  };

  const create = async () => {
    setBusy(true);
    const ok = await actions.createGroup({ name: name.trim(), memberRefs: members, mode, leadRef: lead || members[0] });
    setBusy(false);
    if (ok) onClose();
  };

  const modes: Array<[GroupMode, string, string]> = [
    ['directed', t.modeDirected, t.modeDirectedHint],
    ['coordinator', t.modeCoordinator, t.modeCoordinatorHint],
    ['handoff', t.modeHandoff, t.modeHandoffHint],
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t.newGroup}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>{t.cancel}</Button>
          <Button variant="primary" busy={busy} disabled={!name.trim() || members.length === 0} onClick={create}>
            {t.create}
          </Button>
        </>
      }
    >
      <Field label={t.groupName}>
        <input className="input" placeholder={t.groupNamePh} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && !busy && name.trim() && members.length > 0 && create()} />
      </Field>

      <div className="field">
        <span className="field-label">{t.pickMembers}</span>
        <div className="pick-list">
          {candidates.map((a) => {
            const on = members.includes(a.ref);
            return (
              <button key={a.ref} type="button" className={`pick ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggle(a.ref)}>
                <AgentMark agent={a} size={22} />
                <span className="row-main">
                  <span className="row-title">{a.shortName || a.name}</span>
                </span>
                <span className="row-sub">{a.origin === 'remote' ? a.hostName : t.local}</span>
                <span className="pick-check">{on && <Check size={13} strokeWidth={2.5} />}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <span className="field-label">{t.collabMode}</span>
        <div className="mode-options" role="radiogroup">
          {modes.map(([m, label, hint]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={`mode-option ${mode === m ? 'is-on' : ''}`} onClick={() => setMode(m)}>
              <span className="mode-label">{label}</span>
              <span className="mode-hint">{hint}</span>
            </button>
          ))}
        </div>
      </div>

      {mode === 'coordinator' && members.length > 1 && (
        <Field label={t.lead}>
          <select className="input" value={lead} onChange={(e) => setLead(e.target.value)}>
            {members.map((ref) => (
              <option key={ref} value={ref}>
                {candidates.find((a) => a.ref === ref)?.name || ref}
              </option>
            ))}
          </select>
        </Field>
      )}
    </Dialog>
  );
}
