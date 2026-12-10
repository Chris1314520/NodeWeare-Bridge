/**
 * Workspace store: reducer + live SSE subscription + intent-named actions.
 * Components call `actions.*`; they never touch fetch or EventSource themselves.
 *
 * Also owns the window-level behaviour that settings drive: theme / text size / motion on <html>,
 * desktop notifications, and follow-up messages sent while an agent is busy (queue or steer).
 */
import { emitHostEvent } from '../lib/host-events';
import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { api } from '../lib/api';
import { dictionaries, format, type Dict, type Lang } from '../lib/i18n';
import type { AgentInfo, Conversation, Effort, GroupMode, GroupPatch, PermissionMode, PersonaInput, Settings } from '../types';
import { initialState, reducer, type State } from './reducer';
import { createMessageLoader } from './message-loader';
import { createDeferredDeletes, UNDO_MS } from './deferred-deletes';
import { applyDocumentSettings, cacheSettings, resolveLang } from './settings';
import { syncWindowChrome } from '../lib/window-chrome';
import { notify, windowIsBackground } from './notify';
import { AvatarContext, avatarMap } from './avatars';
import type { SendExtras } from '../lib/api';

const SETTLE_MS = 620; // matches the redline fold-away animation

/** A follow-up typed while the agent was busy (keeps the quote it was written against). */
export interface QueuedMessage {
  content: string;
  replyToId: string | null;
  extra?: SendExtras;
}

/**
 * What the main area shows (v4, Claude Code / Codex layout): the open conversation — or the new-chat
 * home when none is open — plus the side pages reached from the sidebar's "More" and account menus.
 * Settings takes over the whole window.
 */
export type NavPage = 'chat' | 'agents' | 'schedule' | 'approvals' | 'devices' | 'me' | 'settings';
export const NAV_PAGES: NavPage[] = ['chat', 'agents', 'schedule', 'approvals', 'devices', 'me', 'settings'];

/** Electron exposes a native folder picker through the preload bridge; the browser build falls back to typing. */
export function nativeFolderPicker(): (() => Promise<string | null>) | null {
  const bridge = (window as any).nodeweare;
  return typeof bridge?.pickFolder === 'function' ? bridge.pickFolder : null;
}

/** Desktop only: open the pairing relay to the trusted LAN so the phone can connect (asks, then restarts). */
export function nativeSetLan(): ((on: boolean) => Promise<boolean>) | null {
  const bridge = (window as any).nodeweare;
  return typeof bridge?.setLan === 'function' ? bridge.setLan : null;
}

/** Opens the data folder in Explorer (desktop only). */
export function nativeOpenDataDir(): (() => Promise<boolean>) | null {
  const bridge = (window as any).nodeweare;
  return typeof bridge?.openDataDir === 'function' ? bridge.openDataDir : null;
}


function initialNav(): NavPage {
  const saved = localStorage.getItem('nwb_nav') as NavPage | null;
  return saved && NAV_PAGES.includes(saved) && saved !== 'settings' ? saved : 'chat';
}

function useWorkspace() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [nav, setNavState] = useState<NavPage>(initialNav);
  const [pins, setPins] = useState<string[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('nwb_pins') || '[]');
      return Array.isArray(value) ? value.filter((id) => typeof id === 'string').slice(0, 100) : [];
    } catch {
      return [];
    }
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** Conversations in plan mode (the agent plans first, acts after approval); remembered per conversation. */
  const [planModes, setPlanModes] = useState<Record<string, boolean>>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('nwb_plan_modes') || '{}');
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {};
    }
  });
  /** Follow-ups typed while the agent was busy, sent in order once it is idle. */
  const [queues, setQueues] = useState<Record<string, QueuedMessage[]>>({});
  /** Message each conversation's composer is quoting (reply-to), if any. */
  const [quotes, setQuotes] = useState<Record<string, string | null>>({});
  const settings = state.settings;
  const lang: Lang = resolveLang(settings['appearance.language']);
  const t = dictionaries[lang];
  const stateRef = useRef(state);
  stateRef.current = state;
  const tRef = useRef(t);
  tRef.current = t;
  const toastSeq = useRef(0);

  /** A toast with an Undo action always shows (it is the only way back) and stays for the undo window. */
  const toast = (text: string, tone: 'info' | 'error' = 'info', action?: { label: string; run: () => void }) => {
    if (tone === 'info' && !action && !stateRef.current.settings['notifications.toasts']) return;
    const id = ++toastSeq.current;
    dispatch({ type: 'toast', toast: { id, text, tone, action } });
    setTimeout(() => dispatch({ type: 'toast.dismiss', id }), action ? UNDO_MS : tone === 'error' ? 5200 : 2800);
  };

  /** Runs an API call and turns failures into an error toast. */
  async function attempt<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
    try {
      const out = await fn();
      if (success) toast(success);
      return out;
    } catch (err: any) {
      toast(err?.message || String(err), 'error');
      return undefined;
    }
  }

  const messageLoader = useMemo(() => createMessageLoader(
    api.messages,
    (id, messages, touched) => dispatch({ type: 'messages', id, messages, touched }),
    (id) => dispatch({ type: 'messages.failed', id }),
  ), []);

  const deletes = useMemo(() => createDeferredDeletes((id, keepalive) => api.deleteConversation(id, keepalive)), []);
  useEffect(() => {
    window.addEventListener('pagehide', deletes.flush);
    return () => window.removeEventListener('pagehide', deletes.flush);
  }, [deletes]);

  const select = async (id: string | null) => {
    dispatch({ type: 'select', id });
    if (id) await messageLoader.load(id);
  };

  /** Desktop notifications for finished turns and new approvals (only when the window is in the background). */
  const announce = (evt: any) => {
    const s = stateRef.current.settings;
    const tt = tRef.current;
    if (evt.type === 'conversation.busy' && !evt.busy && s['notifications.onDone']) {
      const conv = stateRef.current.conversations.find((c) => c.id === evt.conversationId);
      if (conv && windowIsBackground()) {
        notify(format(tt.notifyDoneTitle, { name: conv.members[0]?.name || conv.name }), conv.name, {
          sound: s['notifications.sound'],
          onClick: () => openConversationRef.current(conv.id),
        });
      }
      window.dispatchEvent(new CustomEvent('nw:turn-finished', { detail: { id: evt.conversationId } }));
    }
    if (evt.type === 'approval.created' && s['notifications.onApproval'] && windowIsBackground()) {
      notify(tt.notifyApprovalTitle, evt.item?.title || '', {
        sound: s['notifications.sound'],
        onClick: () => {
          const id = evt.item?.payload?.conversationId;
          if (id) openConversationRef.current(id);
        },
      });
    }
  };
  const openConversationRef = useRef<(id: string) => void>(() => {});

  // Live stream. After any reconnect we re-sync the snapshot so missed events can't leave stale UI.
  useEffect(() => {
    let es: EventSource | null = null;
    let disposed = false;
    let wasOffline = false;

    const resync = async () => {
      const data = await api.bootstrap().catch(() => null);
      if (!data || disposed) return;
      dispatch({ type: 'bootstrap', data });
      // A snapshot still lists conversations whose delete is waiting out its undo window.
      for (const id of deletes.ids()) dispatch({ type: 'event', evt: { type: 'conversation.deleted', id } });
      const active = stateRef.current.activeId;
      if (active) void messageLoader.load(active);
    };

    const open = () => {
      es = new EventSource('/api/events');
      es.onopen = () => {
        dispatch({ type: 'online', online: true });
        if (wasOffline) resync();
        wasOffline = false;
      };
      es.onerror = () => {
        wasOffline = true;
        dispatch({ type: 'online', online: false });
      };
      es.onmessage = (ev) => {
        try {
          const evt = JSON.parse(ev.data);
          if (evt.type === 'error' && evt.error) toast(evt.error, 'error');
          messageLoader.observe(evt);
          if (evt.type === 'conversation.updated' && deletes.has(evt.conversation?.id)) return;
          dispatch({ type: 'event', evt });
          emitHostEvent(evt);
          announce(evt);
          if (evt.type === 'approval.updated') {
            setTimeout(() => dispatch({ type: 'approval.settled', id: evt.item.id }), SETTLE_MS);
          }
        } catch {
          // ignore malformed frames
        }
      };
    };

    resync();
    open();
    return () => {
      disposed = true;
      es?.close();
      messageLoader.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Send queued follow-ups as soon as their conversation goes idle. A just-sent message is "in flight"
  // until the host reports the conversation busy (or 2 s pass), so two queued items never race.
  const inflight = useRef(new Set<string>());
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    for (const id of [...inflight.current]) if (state.busy[id]) inflight.current.delete(id);
    for (const [id, list] of Object.entries(queues)) {
      if (!list.length || state.busy[id] || !state.online || inflight.current.has(id)) continue;
      const [next, ...rest] = list;
      inflight.current.add(id);
      setQueues((q) => ({ ...q, [id]: rest }));
      api.send(id, next.content, next.replyToId, next.extra).catch((err) => toast(err?.message || String(err), 'error'));
      setTimeout(() => {
        inflight.current.delete(id);
        bump();
      }, 2000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queues, state.busy, state.online]);

  const actions = useMemo(() => {
    const showConversation = async (conversation: Conversation) => {
      dispatch({ type: 'event', evt: { type: 'conversation.updated', conversation } });
      setNav('chat');
      await select(conversation.id);
    };
    const setNav = (page: NavPage) => {
      localStorage.setItem('nwb_nav', page);
      setNavState(page);
    };
    const openConversation = (id: string) => {
      const conv = stateRef.current.conversations.find((c) => c.id === id);
      if (!conv) return;
      setNav('chat');
      select(id);
    };
    openConversationRef.current = openConversation;

    const patchSettings = async (patch: Partial<Settings>) => {
      const before = stateRef.current.settings;
      const next = { ...before, ...patch } as Settings;
      dispatch({ type: 'settings', settings: next });
      try {
        const res = await api.patchSettings(patch);
        dispatch({ type: 'settings', settings: res.settings });
        return true;
      } catch (err: any) {
        dispatch({ type: 'settings', settings: before });
        toast(err?.message || String(err), 'error');
        return false;
      }
    };

    return {
      setNav,
      select,
      /** The new-chat home: no conversation open. */
      newChat() {
        setNav('chat');
        select(null);
      },
      openConversation,
      patchSettings,
      /** Resets at once; Undo patches back exactly the values the reset changed. */
      async resetSettings(scope: string | null = null) {
        const before = stateRef.current.settings as unknown as Record<string, unknown>;
        const res = await attempt(() => api.resetSettings(scope));
        if (!res) return false;
        dispatch({ type: 'settings', settings: res.settings });
        const after = res.settings as unknown as Record<string, unknown>;
        const changed = Object.fromEntries(Object.entries(before).filter(([k, v]) => JSON.stringify(after[k]) !== JSON.stringify(v)));
        if (Object.keys(changed).length) {
          toast(tRef.current.settingsResetUndo, 'info', { label: tRef.current.undo, run: () => void patchSettings(changed as Partial<Settings>) });
        }
        return true;
      },
      replaySplash: () => window.dispatchEvent(new Event('nw:splash')),

      /** Creates a coding task in a folder (optionally an isolated worktree) and sends the first instruction. */
      async createTask(input: { name?: string; agentRef: string; cwd?: string; computer?: boolean; isolate?: boolean; permissionMode: PermissionMode; model?: string; effort?: Effort | ''; prompt?: string }) {
        const { prompt, ...task } = input;
        const res = await attempt(() => api.createTask(task));
        if (!res) return false;
        await showConversation(res.conversation);
        if (prompt?.trim()) await attempt(() => api.send(res.conversation.id, prompt.trim()));
        return true;
      },
      setPermissionMode: (id: string, mode: PermissionMode) => attempt(() => api.setPermissionMode(id, mode)),
      setModel: (id: string, patch: { model?: string; effort?: Effort | '' }) => attempt(() => api.setModel(id, patch), tRef.current.applyNextTurn),
      resetSession: (id: string) => attempt(() => api.resetSession(id), tRef.current.sessionReset),
      commit: (id: string, message: string) => attempt(() => api.commit(id, message)),
      /** Opens the standing chat with an agent (or, fresh, a new one); resolves to its id. */
      async openAgent(agent: AgentInfo, fresh = false): Promise<string | false> {
        if (agent.origin === 'local' && agent.authStatus !== 'ready') {
          toast(format(tRef.current.needsLoginToast, { name: agent.name }), 'error');
          return false;
        }
        const res = await attempt(() => api.openDm(agent.ref, fresh));
        if (!res) return false;
        await showConversation(res.conversation);
        return res.conversation.id;
      },
      async createGroup(input: { name: string; memberRefs: string[]; mode: GroupMode; leadRef: string; rounds?: number }) {
        const res = await attempt(() => api.createGroup(input));
        if (res) await showConversation(res.conversation);
        return Boolean(res);
      },
      setMode: (id: string, mode: GroupMode) => attempt(() => api.updateConversation(id, { mode })),
      /** Lead, rounds, handoff cap or members of a group. */
      updateGroup: (id: string, patch: GroupPatch) => attempt(() => api.updateConversation(id, patch)),

      /** Creates or updates a role; resolves to the saved role (or undefined on a validation error). */
      async savePersona(input: PersonaInput & { id?: string }) {
        const res = await attempt(() => api.savePersona(input), tRef.current.roleSaved);
        if (!res) return undefined;
        dispatch({ type: 'event', evt: { type: 'providers.updated', localAgents: res.localAgents } });
        return res.persona;
      },
      async deletePersona(id: string) {
        const res = await attempt(() => api.deletePersona(id), tRef.current.roleDeleted);
        if (res) dispatch({ type: 'event', evt: { type: 'providers.updated', localAgents: res.localAgents } });
        return Boolean(res);
      },
      setQuote(id: string, messageId: string | null) {
        setQuotes((q) => ({ ...q, [id]: messageId }));
      },
      /** Optimistic: the new name shows at once and rolls back if the host refuses it. */
      async renameConversation(id: string, name: string) {
        const before = stateRef.current.conversations.find((c) => c.id === id);
        if (!before) return false;
        dispatch({ type: 'event', evt: { type: 'conversation.updated', conversation: { ...before, name } } });
        try {
          await api.updateConversation(id, { name });
          return true;
        } catch (err: any) {
          const now = stateRef.current.conversations.find((c) => c.id === id);
          if (now) dispatch({ type: 'event', evt: { type: 'conversation.updated', conversation: { ...now, name: before.name } } });
          toast(err?.message || String(err), 'error');
          return false;
        }
      },
      togglePin(id: string) {
        setPins((previous) => (previous.includes(id) ? previous.filter((p) => p !== id) : [id, ...previous].slice(0, 100)));
      },
      setDraft(id: string, content: string) {
        setDrafts((previous) => ({ ...previous, [id]: content }));
      },
      setPlanMode(id: string, on: boolean) {
        setPlanModes((previous) => {
          const next = { ...previous };
          if (on) next[id] = true;
          else delete next[id];
          return next;
        });
      },
      /**
       * Undo instead of confirm: the conversation leaves the screen now and is deleted on the host
       * after the undo window. Undo (or a refused delete) puts it back where it was.
       */
      deleteConversation(id: string) {
        const s = stateRef.current;
        const conv = s.conversations.find((c) => c.id === id);
        if (!conv) return;
        const messages = s.messages[id];
        const wasOpen = s.activeId === id;
        dispatch({ type: 'event', evt: { type: 'conversation.deleted', id } });
        const restore = () => {
          dispatch({ type: 'event', evt: { type: 'conversation.updated', conversation: conv } });
          if (messages) dispatch({ type: 'messages', id, messages, touched: new Map() });
          // Back where it was: reopen it directly (the restored row is not in stateRef until the next render).
          if (wasOpen) {
            setNav('chat');
            void select(id);
          }
        };
        deletes.schedule(id, (err: any) => {
          restore();
          toast(err?.message || String(err), 'error');
        });
        toast(format(tRef.current.convDeletedUndo, { name: conv.name }), 'info', {
          label: tRef.current.undo,
          run: () => deletes.cancel(id) && restore(),
        });
      },
      /** Shows the conversation's first load again after a failure. */
      retryLoad(id: string) {
        dispatch({ type: 'messages.retry', id });
        void messageLoader.load(id);
      },

      /**
       * Sends a message. While the agent is busy, Settings → Chat → follow-up decides:
       * queue (send after this turn) or steer (stop the current step, then send right away).
       */
      async send(id: string, content: string, replyToId: string | null = null, extra: SendExtras = {}) {
        const busy = Boolean(stateRef.current.busy[id]);
        if (!busy) return attempt(() => api.send(id, content, replyToId, extra));
        const item: QueuedMessage = { content, replyToId, extra };
        if (stateRef.current.settings['chat.followUp'] === 'steer') {
          setQueues((q) => ({ ...q, [id]: [item, ...(q[id] || [])] }));
          await attempt(() => api.stop(id));
        } else {
          setQueues((q) => ({ ...q, [id]: [...(q[id] || []), item] }));
        }
        return true;
      },
      removeQueued(id: string, index: number) {
        setQueues((q) => ({ ...q, [id]: (q[id] || []).filter((_, i) => i !== index) }));
      },
      stop: (id: string) => attempt(() => api.stop(id)),
      decide: (id: string, approved: boolean, note = '') => attempt(() => api.decide(id, approved, note)),

      setAway: (enabled: boolean) => attempt(() => api.setAway(enabled)),
      resetPairing: () => attempt(() => api.resetPairing(), tRef.current.pairingResetDone),
      revokePhoneApprover: (keyId: string) => attempt(() => api.revokePhoneApprover(keyId)),
      scanAgents: () => attempt(() => api.scanAgents()),
      shareAgent: (ref: string, shared: boolean, folder?: string) => attempt(() => api.shareAgent(ref, shared, folder)),
      openLogin: (ref: string) => attempt(() => api.openLogin(ref)),
      addApi: (p: { name: string; baseUrl: string; apiKey: string; model: string }) => attempt(() => api.addCustomProvider(p), tRef.current.apiSaved),
      removeApi: (id: string) => attempt(() => api.deleteCustomProvider(id)),

      connectRemote: (link: string) => attempt(() => api.connectRemote(link), tRef.current.connectedRemote),
      demoRemote: () => attempt(() => api.demoPeer(), tRef.current.demoRemoteDone),
      disconnectRemote: (peerId: string) => attempt(() => api.disconnectRemote(peerId)),

      signInGh: () => attempt(() => api.signInGh()),
      signInLocal: (name: string) => attempt(() => api.signInLocal(name)),
      signOut: () => attempt(() => api.signOut()),

      toast,
      dismissToast: (id: number) => dispatch({ type: 'toast.dismiss', id }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('nwb_pins', JSON.stringify(pins));
    } catch {}
  }, [pins]);
  useEffect(() => {
    try {
      localStorage.setItem('nwb_plan_modes', JSON.stringify(planModes));
    } catch {}
  }, [planModes]);

  // Settings that live on <html>; System theme follows the OS live.
  useEffect(() => {
    cacheSettings(settings);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      applyDocumentSettings(settings, media.matches);
      syncWindowChrome(document.documentElement.dataset.theme === 'dark');
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings]);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  }, [lang]);

  const avatars = useMemo(() => avatarMap(state.localAgents), [state.localAgents]);

  return { state, actions, t, lang, nav, pins, drafts, planModes, queues, quotes, settings, avatars };
}

type Workspace = ReturnType<typeof useWorkspace>;
const Ctx = createContext<Workspace | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const ws = useWorkspace();
  return (
    <Ctx.Provider value={ws}>
      <AvatarContext.Provider value={ws.avatars}>{children}</AvatarContext.Provider>
    </Ctx.Provider>
  );
}

export function useStore(): Workspace {
  const ws = useContext(Ctx);
  if (!ws) throw new Error('useStore must be used inside <WorkspaceProvider>');
  return ws;
}

/** All agents the user can talk to right now (installed locals + pulled remotes). */
export function selectAgents(state: State) {
  return [...state.localAgents.filter((a) => a.installed), ...state.remoteAgents];
}

export const SESSION_PROVIDERS = new Set(['claude', 'codex']);

export type { Dict };
