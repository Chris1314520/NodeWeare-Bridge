export interface DeviceInfo {
  deviceId: string;
  hostName: string;
  pairingPin: string;
  fingerprint: string;
  publicOrigin: string;
  mobileUrl?: string;
  mobileDemoUrl?: string;
  pairUrl: string;
  qrDataUrl: string;
  awayMode: boolean;
}

export interface AccountInfo {
  provider: string;
  login: string;
  name: string;
  avatarUrl: string | null;
}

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
  authStatus: 'ready' | 'needs_login' | 'not_installed';
  authSource?: string | null;
  maskedHint?: string | null;
  loginCommand?: string | null;
  model?: string | null;
  capabilities: string[];
  sharedToRemote?: boolean;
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

export interface Conversation {
  id: string;
  kind: 'dm' | 'group';
  name: string;
  mode: 'directed' | 'coordinator' | 'handoff';
  leadRef: string | null;
  maxAutoHops: number;
  members: ConversationMember[];
  unread: boolean;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderType: 'human' | 'agent' | 'system';
  senderRef: string;
  senderName: string;
  replyToId: string | null;
  content: string;
  status: 'streaming' | 'done' | 'error' | 'awaiting_approval';
  hopCount: number;
  approvalId: string | null;
  createdAt: number;
}

export interface ApprovalItem {
  id: string;
  title: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  state: string;
  decisionNote?: string | null;
  payload: {
    conversationId?: string;
    agentName?: string;
    host?: string;
    command?: string;
    summary?: string;
    risk?: { reasons?: Array<{ label: string; labelZh?: string }> };
  };
}
