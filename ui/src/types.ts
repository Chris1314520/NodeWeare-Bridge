export interface DeviceInfo {
  deviceId: string;
  hostName: string;
  fingerprint: string;
  publicOrigin: string;
  mobileUrl: string;
  pairUrl: string;
  qrDataUrl: string;
  awayMode: boolean;
  tunnel: boolean;
}

export interface AccountInfo {
  provider: string;
  login: string;
  name: string;
  avatarUrl: string | null;
}

export type AuthStatus = 'ready' | 'needs_login' | 'not_installed' | 'unsupported';

export interface AgentInfo {
  ref: string;
  id: string;
  handle: string;
  name: string;
  shortName?: string;
  provider: string;
  origin: 'local' | 'remote';
  hostName: string;
  peerDeviceId?: string;
  installed?: boolean;
  authStatus: AuthStatus;
  authSource?: string | null;
  maskedHint?: string | null;
  loginCommand?: string | null;
  model?: string | null;
  capabilities: string[];
  sharedToRemote?: boolean;
  remoteShareAllowed?: boolean;
  /** 'chat' = text-only agent; 'read-only' = coding agent confined to its shared folder */
  remoteAccess?: 'chat' | 'read-only' | null;
  sharedFolder?: string | null;
  /** Set on agents pulled from another computer */
  access?: 'read-only';
}

export interface RemotePeerInfo {
  peerDeviceId: string;
  hostName: string;
  roomId: string;
  connected: boolean;
  agentCount: number;
  agents: AgentInfo[];
}

export interface ConversationMember {
  ref: string;
  handle: string;
  name: string;
  origin: 'local' | 'remote';
  hostName: string;
  provider: string;
}

export type GroupMode = 'directed' | 'coordinator' | 'handoff';

export type PermissionMode = 'supervised' | 'edits' | 'full';

export interface Workspace {
  cwd: string;
  root: string;
  isGit: boolean;
  branch: string | null;
  baseBranch?: string | null;
  isolated: boolean;
}

export interface Conversation {
  id: string;
  kind: 'dm' | 'group' | 'task';
  name: string;
  mode: GroupMode;
  leadRef: string | null;
  maxAutoHops: number;
  members: ConversationMember[];
  unread: boolean;
  workspace?: Workspace | null;
  permissionMode?: PermissionMode;
  sessions?: Record<string, string>;
  updatedAt: number;
}

export type ToolStatus = 'running' | 'approval' | 'blocked' | 'done' | 'error';

export interface ToolCall {
  id: string;
  name: string;
  summary: string;
  kind?: 'read' | 'edit' | 'exec' | 'network';
  status: ToolStatus;
  output?: string;
  at?: number;
}

export interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  added: number;
  removed: number;
}

export interface FolderInfo {
  path: string;
  exists: boolean;
  isGit: boolean;
  repoRoot?: string;
  branch?: string;
  hasCommits?: boolean;
}

export type MessageStatus = 'streaming' | 'done' | 'error' | 'awaiting_approval' | 'blocked' | 'stopped';

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderType: 'human' | 'agent' | 'system';
  senderRef: string;
  senderName: string;
  replyToId: string | null;
  content: string;
  status: MessageStatus;
  hopCount: number;
  approvalId: string | null;
  meta?: { tools?: ToolCall[]; usage?: { costUsd?: number | null; turns?: number | null; durationMs?: number | null } } | null;
  createdAt: number;
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface ApprovalItem {
  id: string;
  title: string;
  riskLevel: RiskLevel;
  state: string;
  createdAt: number;
  decisionNote?: string | null;
  payload: {
    conversationId?: string | null;
    agentName?: string;
    host?: string;
    command?: string;
    summary?: string;
    risk?: { reasons?: Array<{ label: string; labelZh?: string; matched?: string }> };
  };
}

export interface Bootstrap {
  device: DeviceInfo;
  account: AccountInfo | null;
  localAgents: AgentInfo[];
  remotePeers: RemotePeerInfo[];
  remoteAgents: AgentInfo[];
  conversations: Conversation[];
  busyConversations: string[];
  pendingApprovals: ApprovalItem[];
  recentFolders?: string[];
  permissionModes?: PermissionMode[];
}
