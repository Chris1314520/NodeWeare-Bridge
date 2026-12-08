/**
 * The composer's pop-up menu: "@" suggests group members and files in the project folder; "/" at the
 * start of the message suggests built-in actions plus the agent's own commands and skills.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../lib/api';
import { useStore } from '../../../state/store';
import type { AgentCommand, Conversation, ConversationMember } from '../../../types';

export interface Trigger {
  kind: 'mention' | 'slash';
  query: string;
  /** where the token starts in the text (at the "@" or "/") */
  start: number;
  /** where it ends (the caret) */
  end: number;
}

/** What the caret is in: an "@token" anywhere, or a "/command" at the very start. */
export function detectTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const slash = before.match(/^\/([\w:.-]*)$/);
  if (slash) return { kind: 'slash', query: slash[1], start: 0, end: caret };
  const at = before.match(/(^|\s)@([^\s@]*)$/);
  if (at) return { kind: 'mention', query: at[2], start: caret - at[2].length - 1, end: caret };
  return null;
}

export interface SuggestItem {
  key: string;
  group: string;
  label: string;
  detail?: string;
  icon: 'file' | 'member' | 'builtin' | 'command' | 'skill' | 'prompt';
  /** text that replaces the token */
  insert?: string;
  /** a built-in action instead of text */
  run?: () => void;
  member?: ConversationMember;
}

export interface BuiltinCommand {
  name: string;
  description: string;
  run: () => void;
  /** shown only when true */
  when?: boolean;
}

const commandCache = new Map<string, { at: number; data: { provider: string | null; session: boolean; commands: AgentCommand[] } }>();
const COMMAND_TTL = 30_000;

function useAgentCommands(convId: string, active: boolean) {
  const [data, setData] = useState(() => commandCache.get(convId)?.data || null);
  useEffect(() => {
    if (!active) return;
    const hit = commandCache.get(convId);
    if (hit && Date.now() - hit.at < COMMAND_TTL) {
      setData(hit.data);
      return;
    }
    let live = true;
    api
      .commands(convId)
      .then((d) => {
        commandCache.set(convId, { at: Date.now(), data: d });
        if (live) setData(d);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [convId, active]);
  return data;
}

function useFileMatches(convId: string, query: string | null) {
  const [state, setState] = useState<{ folder: string | null; files: string[] }>({ folder: null, files: [] });
  const seq = useRef(0);
  useEffect(() => {
    if (query === null) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      api
        .files(convId, query)
        .then((d) => mine === seq.current && setState(d))
        .catch(() => {});
    }, 110);
    return () => clearTimeout(timer);
  }, [convId, query]);
  return state;
}

export function useSuggestions(conv: Conversation, trigger: Trigger | null, builtins: BuiltinCommand[]) {
  const { t } = useStore();
  const agentCommands = useAgentCommands(conv.id, trigger?.kind === 'slash');
  const files = useFileMatches(conv.id, trigger?.kind === 'mention' ? trigger.query : null);

  const items = useMemo<SuggestItem[]>(() => {
    if (!trigger) return [];
    const q = trigger.query.toLowerCase();
    if (trigger.kind === 'mention') {
      const members =
        conv.kind === 'group'
          ? conv.members
              .filter((m) => m.handle.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
              .map<SuggestItem>((m) => ({ key: `m:${m.ref}`, group: t.suggestMembers, label: `@${m.handle}`, detail: m.origin === 'remote' ? m.hostName : t.local, icon: 'member', insert: `@${m.handle} `, member: m }))
          : [];
      const fileItems = files.files.map<SuggestItem>((f) => {
        const slash = f.lastIndexOf('/');
        return { key: `f:${f}`, group: t.suggestFiles, label: f.slice(slash + 1), detail: slash > 0 ? f.slice(0, slash) : '', icon: 'file', insert: `@${f} ` };
      });
      return [...members, ...fileItems];
    }
    const builtin = builtins
      .filter((b) => b.when !== false && b.name.includes(q))
      .map<SuggestItem>((b) => ({ key: `b:${b.name}`, group: t.slashBuiltin, label: `/${b.name}`, detail: b.description, icon: 'builtin', run: b.run }));
    const groupOf = (c: AgentCommand) => (c.kind === 'skill' ? t.slashSkills : c.kind === 'prompt' ? t.slashPrompts : t.slashCommands);
    const own = (agentCommands?.commands || [])
      .filter((c) => c.name.toLowerCase().includes(q))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)))
      .slice(0, 60)
      .map<SuggestItem>((c) => ({
        key: `c:${c.kind}:${c.name}`,
        group: groupOf(c),
        label: c.insert.trim(),
        detail: [c.scope === 'project' ? t.slashProject : '', c.argumentHint, c.description].filter(Boolean).join(' · '),
        icon: c.kind,
        insert: c.insert,
      }));
    // Keep menu groups together: built-ins, commands, skills, prompts.
    const order = [t.slashBuiltin, t.slashCommands, t.slashSkills, t.slashPrompts];
    return [...builtin, ...own].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }, [trigger, conv, files, agentCommands, builtins, t]);

  return {
    items,
    /** No folder and not a group: "@" has nothing to offer, say why. */
    noFolder: trigger?.kind === 'mention' && conv.kind !== 'group' && !files.folder,
    agentCommands,
  };
}
