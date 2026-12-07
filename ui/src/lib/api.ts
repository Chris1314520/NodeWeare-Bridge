/**
 * Typed client for the loopback Admin API. Every request is JSON — the host rejects
 * anything else, which is what keeps cross-site pages from driving local agents.
 */
import type {
  AccountInfo,
  AgentInfo,
  ApprovalItem,
  Bootstrap,
  ChangedFile,
  ChatMessage,
  Conversation,
  DeviceInfo,
  Effort,
  FolderInfo,
  GroupMode,
  GroupPatch,
  PermissionMode,
  Persona,
  PersonaInput,
  RemotePeerInfo,
  Settings,
  TurnsStatus,
} from '../types';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body),
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON (e.g. host restarting)
  }
  if (!res.ok || data?.ok === false) throw new ApiError(res.status, data?.error || `HTTP ${res.status}`);
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  bootstrap: () => request<Bootstrap & { ok: true }>('GET', '/api/bootstrap'),

  settings: () => request<{ settings: Settings }>('GET', '/api/settings'),
  patchSettings: (patch: Partial<Settings>) => request<{ settings: Settings }>('PATCH', '/api/settings', patch),
  resetSettings: (scope: string | null = null) => request<{ settings: Settings }>('POST', '/api/settings/reset', { scope }),
  activity: (limit = 100) => request<{ items: ApprovalItem[] }>('GET', `/api/activity?limit=${limit}`),
  turns: () => request<{ turns: TurnsStatus }>('GET', '/api/turns'),

  setAway: (enabled: boolean) => request<{ awayMode: boolean }>('POST', '/api/away', { enabled }),
  resetPairing: () => request<{ device: DeviceInfo }>('POST', '/api/pairing/reset'),

  scanAgents: () => request<{ localAgents: AgentInfo[] }>('POST', '/api/providers/scan'),
  shareAgent: (ref: string, shared: boolean, folder?: string) =>
    request<{ localAgents: AgentInfo[] }>('POST', '/api/providers/share', { ref, shared, ...(folder ? { folder } : {}) }),
  addCustomProvider: (p: { name: string; baseUrl: string; apiKey: string; model: string }) =>
    request<{ localAgents: AgentInfo[] }>('POST', '/api/providers/custom', p),
  deleteCustomProvider: (id: string) => request<{ localAgents: AgentInfo[] }>('DELETE', `/api/providers/custom/${enc(id)}`),
  openLogin: (ref: string) => request<{ launched: boolean; command: string; hint?: string }>('POST', '/api/providers/login', { ref }),

  savePersona: (input: PersonaInput & { id?: string }) => request<{ persona: Persona; localAgents: AgentInfo[] }>('POST', '/api/personas', input),
  deletePersona: (id: string) => request<{ localAgents: AgentInfo[] }>('DELETE', `/api/personas/${enc(id)}`),

  signInGh: () => request<{ account: AccountInfo }>('POST', '/api/auth/login-gh'),
  signInLocal: (name: string) => request<{ account: AccountInfo }>('POST', '/api/auth/login-local', { name }),
  signOut: () => request('POST', '/api/auth/logout'),

  connectRemote: (pairingUrl: string) =>
    request<{ remotePeers: RemotePeerInfo[]; remoteAgents: AgentInfo[] }>('POST', '/api/remote/connect', { pairingUrl }),
  demoPeer: () => request<{ remotePeers: RemotePeerInfo[]; remoteAgents: AgentInfo[] }>('POST', '/api/remote/demo-peer'),
  disconnectRemote: (peerId: string) => request('DELETE', `/api/remote/${enc(peerId)}`),

  openDm: (agentRef: string) => request<{ conversation: Conversation }>('POST', '/api/conversations/dm', { agentRef }),
  createGroup: (g: { name: string; memberRefs: string[]; mode: GroupMode; leadRef: string; rounds?: number }) =>
    request<{ conversation: Conversation }>('POST', '/api/conversations/group', g),
  updateConversation: (id: string, patch: GroupPatch) =>
    request<{ conversation: Conversation }>('PATCH', `/api/conversations/${enc(id)}`, patch),
  deleteConversation: (id: string) => request('DELETE', `/api/conversations/${enc(id)}`),
  messages: (id: string) => request<{ messages: ChatMessage[] }>('GET', `/api/conversations/${enc(id)}/messages`),
  send: (id: string, content: string, replyToId: string | null = null) =>
    request('POST', `/api/conversations/${enc(id)}/messages`, { content, ...(replyToId ? { replyToId } : {}) }),
  stop: (id: string) => request('POST', `/api/conversations/${enc(id)}/stop`),

  inspectFolder: (path: string) => request<{ folder: FolderInfo }>('POST', '/api/workspace/inspect', { path }),
  createTask: (t: { name?: string; agentRef: string; cwd: string; isolate?: boolean; permissionMode?: PermissionMode; model?: string; effort?: Effort | '' }) =>
    request<{ conversation: Conversation }>('POST', '/api/conversations/task', t),
  setPermissionMode: (id: string, permissionMode: PermissionMode) =>
    request<{ conversation: Conversation }>('PATCH', `/api/conversations/${enc(id)}`, { permissionMode }),
  setModel: (id: string, patch: { model?: string; effort?: Effort | '' }) =>
    request<{ conversation: Conversation }>('PATCH', `/api/conversations/${enc(id)}`, patch),
  changes: (id: string) => request<{ isGit: boolean; branch?: string; files: ChangedFile[] }>('GET', `/api/conversations/${enc(id)}/changes`),
  diff: (id: string, file: string) => request<{ diff: string }>('GET', `/api/conversations/${enc(id)}/diff?file=${enc(file)}`),
  commit: (id: string, message: string) => request<{ sha: string; files: number }>('POST', `/api/conversations/${enc(id)}/commit`, { message }),
  resetSession: (id: string) => request<{ conversation: Conversation }>('POST', `/api/conversations/${enc(id)}/reset-session`),

  decide: (id: string, approved: boolean, note = '') => request('POST', `/api/approvals/${enc(id)}/decide`, { approved, note }),
};
