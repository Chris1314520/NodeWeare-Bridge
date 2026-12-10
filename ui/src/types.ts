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
  /** Phones enrolled to approve redline actions with Face ID (older hosts omit it). */
  phoneApprovers?: { keyId: string; name: string; addedAt: string }[];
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
  /** Set when this contact is a role built on an installed agent (src/agents/personas.mjs). */
  persona?: Persona;
}

export type PersonaColor = 'blue' | 'indigo' | 'purple' | 'pink' | 'red' | 'orange' | 'green' | 'teal' | 'gray';

export interface Avatar {
  emoji: string;
  color: PersonaColor;
}

/** An agent profile ("role"): identity, standing instructions and working defaults on top of an engine. */
export interface Persona {
  id: string;
  name: string;
  handle: string;
  avatar: Avatar;
  instructions: string;
  baseRef: string;
  baseName: string;
  model: string;
  effort: Effort | '';
  fallbackModel: string;
  folder: string;
  permissionMode: PermissionMode;
  /** 0 = only the global cap applies */
  maxConcurrent: number;
  createdAt: number;
  updatedAt: number;
}

export type PersonaInput = Partial<Omit<Persona, 'createdAt' | 'updatedAt' | 'baseName'>> & { name: string; baseRef: string };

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

export type GroupMode = 'directed' | 'coordinator' | 'handoff' | 'roundtable' | 'auto';

export type PermissionMode = 'supervised' | 'edits' | 'full';

export interface Workspace {
  cwd: string;
  root: string;
  isGit: boolean;
  branch: string | null;
  baseBranch?: string | null;
  isolated: boolean;
  /** "This computer": the agent works from the user's home folder, not inside one project. */
  computer?: boolean;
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
  /** A fresh chat that takes its title from the first message. */
  autoTitle?: boolean;
  workspace?: Workspace | null;
  permissionMode?: PermissionMode;
  sessions?: Record<string, string>;
  /** Per-task model id ('' = the agent's own default) and reasoning effort ('' = default). */
  model?: string;
  effort?: Effort | '';
  /** Roundtable rounds (1–3). */
  rounds?: number;
  /** Latest visible message, so list rows can show it before the messages are loaded. */
  preview?: { senderType: 'human' | 'agent'; senderName: string; content: string; createdAt: number } | null;
  createdAt?: number;
  updatedAt: number;
}

export type GroupPatch = Partial<Pick<Conversation, 'name' | 'mode' | 'leadRef' | 'maxAutoHops' | 'rounds'>> & { memberRefs?: string[] };

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type ToolStatus = 'running' | 'approval' | 'blocked' | 'done' | 'error';

export interface ToolCall {
  id: string;
  name: string;
  summary: string;
  kind?: 'read' | 'edit' | 'exec' | 'network';
  status: ToolStatus;
  output?: string;
  at?: number;
  /** v4.2: this edit's file was saved before it ran, so it can be undone. */
  undoable?: boolean;
  file?: string;
  undone?: boolean;
}

/** v4.2 panels */
export interface TerminalView {
  running: boolean;
  output: string;
  shell: string;
  cwd?: string;
  urls: string[];
}
export interface DirEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size?: number;
}
export interface PanelFile {
  path: string;
  size: number;
  kind: 'text' | 'image' | 'binary';
  text?: string;
  truncated?: boolean;
}
export interface GitInfo {
  isGit: boolean;
  current?: string | null;
  hasCommits?: boolean;
  branches?: string[];
  remote?: string | null;
  upstream?: string | null;
  ahead?: number;
  behind?: number;
}
export interface PullRequest {
  number: number;
  url: string;
  state: string;
  title: string;
  draft: boolean;
}
export interface Checkpoint {
  sha: string;
  at: number;
  restoredAt?: number;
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

/** A file attached to a message (src/host/attachments.mjs). */
export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'image' | 'text' | 'file';
  path?: string;
}

/** One item of the agent's own to-do list. */
export interface TodoItem {
  id: string;
  content: string;
  activeForm?: string;
  status: 'pending' | 'in_progress' | 'completed';
}

/** A sub-agent the agent started for part of the work. */
export interface SubagentRun {
  id: string;
  description: string;
  agentType: string;
  status: 'running' | 'done' | 'error' | 'stopped';
  toolUses: number;
  lastTool: string;
  summary: string;
}

export interface Compaction {
  trigger: 'auto' | 'manual';
  preTokens: number | null;
  postTokens: number | null;
  at: number;
}

/** Plan quota: a warning, or a hit (with when it comes back, unix seconds, and when we continue, ms). */
export interface RateLimitInfo {
  status: 'allowed_warning' | 'rejected';
  resetsAt: number | null;
  kind?: string;
  utilization?: number | null;
  provider?: string;
  autoResumeAt?: number;
}

/** A slash command or skill from the agent's own folders (src/agents/commands.mjs). */
export interface AgentCommand {
  name: string;
  description: string;
  kind: 'command' | 'skill' | 'prompt';
  source: 'claude' | 'codex';
  scope: 'user' | 'project';
  insert: string;
  argumentHint: string;
}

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
  meta?: {
    tools?: ToolCall[];
    usage?: { costUsd?: number | null; turns?: number | null; durationMs?: number | null };
    /** Roundtable round this reply belongs to; `passed` = the agent had nothing to add. */
    round?: number;
    passed?: boolean;
    /** Auto-pick note: who the lead chose. */
    pick?: { ref: string; by: string; how: string };
    // ----- what a human message carried (v4.1) -----
    attachments?: Attachment[];
    /** absolute paths of @files */
    refs?: string[];
    /** the slash command / skill it invoked */
    command?: string;
    /** sent in plan mode (on a reply: this reply is a plan to approve) */
    plan?: boolean;
    /** sent automatically when the quota came back */
    auto?: boolean;
    // ----- an agent reply's progress (v4.1) -----
    todos?: TodoItem[];
    subagents?: SubagentRun[];
    compactions?: Compaction[];
    rateLimit?: RateLimitInfo;
    /** v4.2: the folder as it was right before this turn (git folders only). */
    checkpoint?: Checkpoint;
  } | null;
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

/** Every user preference, keyed like the host schema (src/settings/schema.mjs). */
export interface Settings {
  'appearance.theme': 'system' | 'light' | 'dark';
  'appearance.language': 'auto' | 'zh' | 'en' | 'ja';
  'appearance.textSize': 'small' | 'medium' | 'large';
  'appearance.contrast': 'standard' | 'high';
  'appearance.showAgentIcons': boolean;
  'appearance.splash': boolean;
  'appearance.reduceMotion': boolean;
  'chat.sendShortcut': 'enter' | 'mod-enter';
  'chat.followUp': 'queue' | 'steer';
  'chat.toolDisplay': 'collapsed' | 'expanded';
  'chat.streaming': boolean;
  'chat.timeFormat': 'system' | '12h' | '24h';
  'chat.width': 'standard' | 'wide';
  'agents.defaultAgent': string;
  'agents.claudeModel': string;
  'agents.codexModel': string;
  'agents.defaultEffort': Effort | '';
  'agents.defaultPermission': PermissionMode;
  'agents.fallbackModel': string;
  'agents.autoTitle': boolean;
  'threads.maxConcurrent': number;
  'threads.keepAwake': boolean;
  'threads.resumeAfterLimit': boolean;
  'devices.phoneLiveView': boolean;
  'workspace.worktreeDir': string;
  'workspace.branchPrefix': string;
  'workspace.isolateByDefault': boolean;
  'workspace.cleanupOnDelete': boolean;
  'diff.layout': 'stacked' | 'split';
  'diff.ignoreWhitespace': boolean;
  'diff.collapseFiles': boolean;
  'diff.colors': 'red-green' | 'blue-orange';
  'diff.openOnFinish': boolean;
  'notifications.onDone': boolean;
  'notifications.onApproval': boolean;
  'notifications.sound': boolean;
  'notifications.toasts': boolean;
}

export type SettingKey = keyof Settings;

export interface TurnInfo {
  id: number;
  since: number;
  startedAt?: number;
  conversationId: string | null;
  agentRef: string;
  agentName: string;
}

/** Local agent turns running now and waiting for a free slot (Settings → Threads). */
export interface TurnsStatus {
  running: number;
  queued: number;
  active: TurnInfo[];
  waiting: TurnInfo[];
}

export interface AppInfo {
  version: string;
  dataDir: string;
  platform: string;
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
  settings?: Settings;
  turns?: TurnsStatus;
  app?: AppInfo;
}
