/**
 * Workspace store: reducer + live SSE subscription + intent-named actions.
 * Components call `actions.*`; they never touch fetch or EventSource themselves.
 */
import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { api } from '../lib/api';
import { dictionaries, format, type Dict, type Lang } from '../lib/i18n';
import type { AgentInfo, GroupMode } from '../types';
import { initialState, reducer, type State } from './reducer';

const SETTLE_MS = 620; // matches the redline fold-away animation

function useWorkspace() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('nwb_lang') === 'en' ? 'en' : 'zh'));
  const [pins, setPins] = useState<string[]>(() => {
    try { const value = JSON.parse(localStorage.getItem('nwb_pins') || '[]'); return Array.isArray(value) ? value.filter((id) => typeof id === 'string').slice(0, 100) : []; }
    catch { return []; }
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const t = dictionaries[lang];
  const stateRef = useRef(state);
  stateRef.current = state;
  const toastSeq = useRef(0);

  const toast = (text: string, tone: 'info' | 'error' = 'info') => {
    const id = ++toastSeq.current;
    dispatch({ type: 'toast', toast: { id, text, tone } });
    setTimeout(() => dispatch({ type: 'toast.dismiss', id }), tone === 'error' ? 5200 : 2800);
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

  async function loadMessages(id: string) {
    const res = await api.messages(id).catch(() => null);
    if (res) dispatch({ type: 'messages', id, messages: res.messages });
  }

  // Live stream. After any reconnect we re-sync the snapshot so missed events can't leave stale UI.
  useEffect(() => {
    let es: EventSource | null = null;
    let disposed = false;
    let wasOffline = false;

    const resync = async () => {
      const data = await api.bootstrap().catch(() => null);
      if (!data || disposed) return;
      dispatch({ type: 'bootstrap', data });
      const active = stateRef.current.activeId;
      if (active) loadMessages(active);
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
          dispatch({ type: 'event', evt });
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
    };
  }, []);

  const actions = useMemo(() => {
    const select = async (id: string | null) => {
      dispatch({ type: 'select', id });
      if (id) await loadMessages(id);
    };
    const showConversation = async (conversation: any) => {
      dispatch({ type: 'event', evt: { type: 'conversation.updated', conversation } });
      await select(conversation.id);
    };
    return {
      setLang(next: Lang) {
        localStorage.setItem('nwb_lang', next);
        setLangState(next);
      },
      select,
      async openAgent(agent: AgentInfo) {
        if (agent.origin === 'local' && agent.authStatus !== 'ready') {
          toast(format(t.needsLoginToast, { name: agent.name }), 'error');
          return false;
        }
        const res = await attempt(() => api.openDm(agent.ref));
        if (res) await showConversation(res.conversation);
        return Boolean(res);
      },
      async createGroup(input: { name: string; memberRefs: string[]; mode: GroupMode; leadRef: string }) {
        const res = await attempt(() => api.createGroup(input));
        if (res) await showConversation(res.conversation);
        return Boolean(res);
      },
      setMode: (id: string, mode: GroupMode) => attempt(() => api.updateConversation(id, { mode })),
      renameConversation: (id: string, name: string) => attempt(() => api.updateConversation(id, { name })),
      togglePin(id: string) {
        setPins((previous) => previous.includes(id) ? previous.filter((p) => p !== id) : [id, ...previous].slice(0, 100));
      },
      setDraft(id: string, content: string) {
        setDrafts((previous) => ({ ...previous, [id]: content }));
      },
      deleteConversation: (id: string) => attempt(() => api.deleteConversation(id)),
      send: (id: string, content: string) => attempt(() => api.send(id, content)),
      stop: (id: string) => attempt(() => api.stop(id)),
      decide: (id: string, approved: boolean, note = '') => attempt(() => api.decide(id, approved, note)),

      setAway: (enabled: boolean) => attempt(() => api.setAway(enabled)),
      resetPairing: () => attempt(() => api.resetPairing(), t.pairingResetDone),
      scanAgents: () => attempt(() => api.scanAgents()),
      shareAgent: (ref: string, shared: boolean) => attempt(() => api.shareAgent(ref, shared)),
      openLogin: (ref: string) => attempt(() => api.openLogin(ref)),
      addApi: (p: { name: string; baseUrl: string; apiKey: string; model: string }) => attempt(() => api.addCustomProvider(p), t.apiSaved),
      removeApi: (id: string) => attempt(() => api.deleteCustomProvider(id)),

      connectRemote: (link: string) => attempt(() => api.connectRemote(link), t.connectedRemote),
      demoRemote: () => attempt(() => api.demoPeer(), t.demoRemoteDone),
      disconnectRemote: (peerId: string) => attempt(() => api.disconnectRemote(peerId)),

      signInGh: () => attempt(() => api.signInGh()),
      signInLocal: (name: string) => attempt(() => api.signInLocal(name)),
      signOut: () => attempt(() => api.signOut()),

      toast,
      dismissToast: (id: number) => dispatch({ type: 'toast.dismiss', id }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  useEffect(() => { try { localStorage.setItem('nwb_pins', JSON.stringify(pins)); } catch {} }, [pins]);
  return { state, actions, t, lang, pins, drafts };
}

type Workspace = ReturnType<typeof useWorkspace>;
const Ctx = createContext<Workspace | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const ws = useWorkspace();
  return <Ctx.Provider value={ws}>{children}</Ctx.Provider>;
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

export type { Dict };
