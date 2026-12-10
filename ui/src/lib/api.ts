/**
 * Typed client for the loopback Admin API. Every request is JSON — the host rejects
 * anything else, which is what keeps cross-site pages from driving local agents.
 */
import type {
  AccountInfo,
  AgentCommand,
  AgentInfo,
  Attachment,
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
  TerminalView,
  DirEntry,
  PanelFile,
  GitInfo,
  PullRequest,
} from '../types';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** `signal` cancels a read; `keepalive` lets a write finish while the window is closing. */
type RequestOptions = { signal?: AbortSignal; keepalive?: boolean };

async function request<T>(method: string, path: string, body?: unknown, { signal, keepalive }: RequestOptions = {}): Promise<T> {
  const res = await fetch(path, {
    method,
    signal,
    keepalive,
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

/** What a message carries besides its text (v4.1). */
export interface SendExtras {
  attachments?: string[];
  plan?: boolean;
}

export const api = {
  bootstrap: () => request<Bootstrap & { ok: true }>('GET', '/api/bootstrap'),

  settings: () => request<{ settings: Settings }>('GET', '/api/settings'),
  patchSettings: (patch: Partial<Settings>) => request<{ settings: Settings }>('PATCH', '/api/settings', patch),
  resetSettings: (scope: string | null = null) => request<{ settings: Settings }>('POST', '/api/settings/reset', { scope }),
  activity: (limit = 100) => request<{ items: ApprovalItem[] }>('GET', `/api/activity?limit=${limit}`),
  turns: () => request<{ turns: TurnsStatus }>('GET', '/api/turns'),

  setAway: (enabled: boolean) => request<{ awayMode: boolean }>('POST', '/api/away', { enabled }),
  resetPairing: () => request<{ device: DeviceInfo }>('POST', '/api/pairing/reset'),
  revokePhoneApprover: (keyId: string) => request<{ device: DeviceInfo }>('DELETE', `/api/phone-approvers/${encodeURIComponent(keyId)}`),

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

  /** fresh = a brand-new chat ("New chat") instead of the standing one with this agent. */
  openDm: (agentRef: string, fresh = false) => request<{ conversation: Conversation }>('POST', '/api/conversations/dm', { agentRef, fresh }),
  createGroup: (g: { name: string; memberRefs: string[]; mode: GroupMode; leadRef: string; rounds?: number }) =>
    request<{ conversation: Conversation }>('POST', '/api/conversations/group', g),
  updateConversation: (id: string, patch: GroupPatch) =>
    request<{ conversation: Conversation }>('PATCH', `/api/conversations/${enc(id)}`, patch),
  deleteConversation: (id: string, keepalive = false) => request('DELETE', `/api/conversations/${enc(id)}`, undefined, { keepalive }),
  messages: (id: string) => request<{ messages: ChatMessage[] }>('GET', `/api/conversations/${enc(id)}/messages`),
  /** Older messages page by page (newest first); `q` filters on the host so non-matches never travel. */
  history: (id: string, before: string | null, query: string, signal: AbortSignal) => {
    const params = new URLSearchParams();
    if (before !== null) params.set('before', before);
    if (query) params.set('q', query);
    return request<{ messages: ChatMessage[]; nextBefore: string | null }>('GET', `/api/conversations/${enc(id)}/history?${params}`, undefined, { signal });
  },
  send: (id: string, content: string, replyToId: string | null = null, extra: SendExtras = {}) =>
    request('POST', `/api/conversations/${enc(id)}/messages`, {
      content,
      ...(replyToId ? { replyToId } : {}),
      ...(extra.attachments?.length ? { attachments: extra.attachments } : {}),
      ...(extra.plan ? { plan: true } : {}),
    }),

  /** Uploads one composer attachment (base64 in JSON — the admin API only speaks JSON). */
  uploadAttachment: (conversationId: string, file: { name: string; mime: string; data: string }) =>
    request<{ attachment: Attachment }>('POST', '/api/attachments', { conversationId, ...file }),
  deleteAttachment: (id: string) => request('DELETE', `/api/attachments/${enc(id)}`),
  attachmentUrl: (id: string) => `/api/attachments/${enc(id)}`,

  // ---------- v4.2 panels: terminal, files, undo, checkpoints, branches / push / PR ----------
  terminal: (id: string) => request<{ terminal: TerminalView }>('GET', `/api/conversations/${enc(id)}/terminal`),
  terminalInput: (id: string, line: string) => request<{ terminal: TerminalView }>('POST', `/api/conversations/${enc(id)}/terminal/input`, { line }),
  terminalInterrupt: (id: string) => request<{ terminal: TerminalView }>('POST', `/api/conversations/${enc(id)}/terminal/interrupt`, {}),
  terminalClear: (id: string) => request<{ terminal: TerminalView }>('POST', `/api/conversations/${enc(id)}/terminal/clear`, {}),
  terminalKill: (id: string) => request<{ killed: boolean }>('DELETE', `/api/conversations/${enc(id)}/terminal`),
  tree: (id: string, path: string) => request<{ path: string; entries: DirEntry[]; truncated: boolean }>('GET', `/api/conversations/${enc(id)}/tree?path=${enc(path)}`),
  readFile: (id: string, path: string) => request<{ file: PanelFile }>('GET', `/api/conversations/${enc(id)}/file?path=${enc(path)}`),
  rawFileUrl: (id: string, path: string) => `/api/conversations/${enc(id)}/file/raw?path=${enc(path)}`,
  undoEdit: (id: string, toolId: string, force = false) => request<{ path: string; action: string }>('POST', `/api/conversations/${enc(id)}/edits/${enc(toolId)}/undo`, { force }),
  checkpointPreview: (id: string, messageId: string) =>
    request<{ files: { path: string; status: 'added' | 'deleted' | 'modified' }[] }>('GET', `/api/conversations/${enc(id)}/checkpoints/${enc(messageId)}`),
  restoreCheckpoint: (id: string, messageId: string) =>
    request<{ restored: number; removed: number; files: number }>('POST', `/api/conversations/${enc(id)}/checkpoints/${enc(messageId)}/restore`, {}),
  branches: (id: string) => request<{ git: GitInfo }>('GET', `/api/conversations/${enc(id)}/branches`),
  switchBranch: (id: string, name: string, create = false) => request<{ git: GitInfo }>('POST', `/api/conversations/${enc(id)}/branches`, { name, create }),
  push: (id: string) => request<{ git: GitInfo }>('POST', `/api/conversations/${enc(id)}/push`, {}),
  pullRequest: (id: string) => request<{ pr: PullRequest | null; gh: { installed: boolean; signedIn: boolean } }>('GET', `/api/conversations/${enc(id)}/pr`),
  createPullRequest: (id: string, input: { title?: string; body?: string; draft?: boolean }) => request<{ pr: PullRequest }>('POST', `/api/conversations/${enc(id)}/pr`, input),
  files: (id: string, q: string) => request<{ folder: string | null; files: string[] }>('GET', `/api/conversations/${enc(id)}/files?q=${enc(q)}`),
  commands: (id: string) => request<{ provider: string | null; session: boolean; commands: AgentCommand[] }>('GET', `/api/conversations/${enc(id)}/commands`),
  stop: (id: string) => request('POST', `/api/conversations/${enc(id)}/stop`),

  inspectFolder: (path: string) => request<{ folder: FolderInfo }>('POST', '/api/workspace/inspect', { path }),
  createTask: (t: { name?: string; agentRef: string; cwd?: string; computer?: boolean; isolate?: boolean; permissionMode?: PermissionMode; model?: string; effort?: Effort | '' }) =>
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
