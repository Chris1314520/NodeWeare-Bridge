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

export interface Conversation {
  id: string;
  kind: 'dm' | 'group';
  name: string;
  mode: GroupMode;
  leadRef: string | null;
  maxAutoHops: number;
  members: ConversationMember[];
  unread: boolean;
  updatedAt: number;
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
}
