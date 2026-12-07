/**
 * Durable SQLite store for 1-on-1 DMs, Multi-Agent Groups, Messages, and Paired Remote PCs.
 * Uses Node 22.5+/24 built-in `node:sqlite`.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export class ChatStore {
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'directed',
        lead_ref TEXT,
        max_auto_hops INTEGER NOT NULL DEFAULT 3,
        members_json TEXT NOT NULL,
        unread INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        sender_type TEXT NOT NULL,
        sender_ref TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        reply_to_id TEXT,
        content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'done',
        hop_count INTEGER NOT NULL DEFAULT 0,
        approval_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conv_time ON messages(conversation_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS remote_peers (
        peer_device_id TEXT PRIMARY KEY,
        host_name TEXT NOT NULL,
        relay_ws_url TEXT NOT NULL,
        room_id TEXT NOT NULL,
        key_b64 TEXT NOT NULL,
        agents_json TEXT NOT NULL DEFAULT '[]',
        paired_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL
      );
    `);
    // v2.3 additive columns: conversation workspaces / permission mode / provider sessions, message tool timeline.
    this._ensureColumn('conversations', 'workspace_json', 'TEXT');
    this._ensureColumn('conversations', 'permission_mode', "TEXT NOT NULL DEFAULT 'edits'");
    this._ensureColumn('conversations', 'sessions_json', "TEXT NOT NULL DEFAULT '{}'");
    this._ensureColumn('messages', 'meta_json', 'TEXT');
  }

  _ensureColumn(table, column, ddl) {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }

  close() {
    this.db.close();
  }

  _decodeConv(row) {
    if (!row) return null;
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      mode: row.mode,
      leadRef: row.lead_ref,
      maxAutoHops: row.max_auto_hops,
      members: JSON.parse(row.members_json),
      unread: Boolean(row.unread),
      workspace: row.workspace_json ? JSON.parse(row.workspace_json) : null,
      permissionMode: row.permission_mode || 'edits',
      sessions: JSON.parse(row.sessions_json || '{}'),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  _decodeMsg(row) {
    if (!row) return null;
    return {
      id: row.id,
      conversationId: row.conversation_id,
      senderType: row.sender_type,
      senderRef: row.sender_ref,
      senderName: row.sender_name,
      replyToId: row.reply_to_id,
      content: row.content,
      status: row.status,
      hopCount: row.hop_count,
      approvalId: row.approval_id,
      meta: row.meta_json ? JSON.parse(row.meta_json) : null,
      createdAt: row.created_at,
    };
  }

  listConversations() {
    const rows = this.db.prepare('SELECT * FROM conversations ORDER BY updated_at DESC').all();
    return rows.map((r) => this._decodeConv(r));
  }

  getConversation(id) {
    const row = this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    return this._decodeConv(row);
  }

  getOrCreateDm(agent) {
    const dmId = `dm_${agent.ref}`;
    const existing = this.getConversation(dmId);
    if (existing) return existing;
    const now = Date.now();
    const members = [
      {
        ref: agent.ref,
        handle: agent.handle,
        name: agent.name,
        origin: agent.origin || 'local',
        hostName: agent.hostName || 'Local',
        provider: agent.provider,
      },
    ];
    this.db
      .prepare(
        `INSERT INTO conversations (id, kind, name, mode, lead_ref, max_auto_hops, members_json, unread, created_at, updated_at)
         VALUES (?, 'dm', ?, 'directed', ?, 1, ?, 0, ?, ?)`,
      )
      .run(dmId, agent.name, agent.ref, JSON.stringify(members), now, now);
    return this.getConversation(dmId);
  }

  createGroup({ name, members, mode = 'directed', leadRef = null, maxAutoHops = 3 }) {
    const cleanName = String(name || '').trim().slice(0, 64);
    if (!cleanName) throw new Error('Group name is required.');
    if (!Array.isArray(members) || members.length < 1) {
      throw new Error('Select at least 1 agent for a group.');
    }
    const validMode = ['directed', 'coordinator', 'handoff'].includes(mode) ? mode : 'directed';
    const safeHops = Math.max(1, Math.min(6, Number(maxAutoHops) || 3));
    const effectiveLead = leadRef || members[0].ref;
    const id = `grp_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO conversations (id, kind, name, mode, lead_ref, max_auto_hops, members_json, unread, created_at, updated_at)
         VALUES (?, 'group', ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(id, cleanName, validMode, effectiveLead, safeHops, JSON.stringify(members), now, now);
    return this.getConversation(id);
  }

  /**
   * A task: one coding agent working in one workspace (T3 Code "thread" / Orca "workspace").
   * Unlike DMs there can be many tasks per agent, each with its own folder, session and permission mode.
   */
  createTask({ name, member, workspace, permissionMode = 'edits' }) {
    const cleanName = String(name || '').trim().slice(0, 64);
    if (!cleanName) throw new Error('Task name is required.');
    if (!member?.ref) throw new Error('Pick an agent for the task.');
    if (!workspace?.cwd) throw new Error('Pick a folder for the task.');
    const id = `task_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO conversations (id, kind, name, mode, lead_ref, max_auto_hops, members_json, unread, created_at, updated_at, workspace_json, permission_mode)
         VALUES (?, 'task', ?, 'directed', ?, 1, ?, 0, ?, ?, ?, ?)`,
      )
      .run(id, cleanName, member.ref, JSON.stringify([member]), now, now, JSON.stringify(workspace), permissionMode);
    return this.getConversation(id);
  }

  /** Remembers a provider session id (Claude session / Codex thread) per agent, for resume. */
  setSession(conversationId, agentRef, sessionId) {
    const cur = this.getConversation(conversationId);
    if (!cur) return null;
    const sessions = { ...cur.sessions };
    if (sessionId) sessions[agentRef] = sessionId;
    else delete sessions[agentRef];
    this.db.prepare('UPDATE conversations SET sessions_json = ? WHERE id = ?').run(JSON.stringify(sessions), conversationId);
    return this.getConversation(conversationId);
  }

  setWorkspace(conversationId, workspace) {
    this.db.prepare('UPDATE conversations SET workspace_json = ?, updated_at = ? WHERE id = ?').run(workspace ? JSON.stringify(workspace) : null, Date.now(), conversationId);
    return this.getConversation(conversationId);
  }

  updateConversation(id, { name, mode, leadRef, maxAutoHops, members, unread, permissionMode }) {
    const cur = this.getConversation(id);
    if (!cur) throw new Error('Conversation not found.');
    const nextMode = mode && ['directed', 'coordinator', 'handoff'].includes(mode) ? mode : cur.mode;
    const nextHops = maxAutoHops !== undefined ? Math.max(1, Math.min(6, Number(maxAutoHops) || 3)) : cur.maxAutoHops;
    const nextMembers =
      Array.isArray(members) && members.length > 0
        ? members
            .filter((m) => m && typeof m.ref === 'string' && typeof m.handle === 'string')
            .slice(0, 32)
            .map((m) => ({
              ref: m.ref.slice(0, 128),
              handle: m.handle.slice(0, 64),
              name: String(m.name || m.handle).slice(0, 128),
              origin: m.origin === 'remote' ? 'remote' : 'local',
              hostName: String(m.hostName || 'Local').slice(0, 128),
              provider: String(m.provider || 'agent').slice(0, 64),
            }))
        : cur.members;
    const safeMembers = nextMembers.length > 0 ? nextMembers : cur.members;
    const nextUnread = unread !== undefined ? (unread ? 1 : 0) : cur.unread ? 1 : 0;
    this.db
      .prepare(
        `UPDATE conversations
         SET name = ?, mode = ?, lead_ref = ?, max_auto_hops = ?, members_json = ?, unread = ?, permission_mode = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        name ? String(name).trim().slice(0, 64) : cur.name,
        nextMode,
        leadRef !== undefined ? leadRef : cur.leadRef,
        nextHops,
        JSON.stringify(safeMembers),
        nextUnread,
        ['supervised', 'edits', 'full'].includes(permissionMode) ? permissionMode : cur.permissionMode,
        Date.now(),
        id,
      );
    return this.getConversation(id);
  }

  /** Mark crash-left streaming/approval placeholders as interrupted on startup. */
  cancelUnfinished(note = 'Host restarted before reply completed.') {
    this.db
      .prepare(
        `UPDATE messages
         SET status = 'error', content = CASE WHEN content = '' THEN ? ELSE content END
         WHERE status IN ('streaming', 'awaiting_approval')`,
      )
      .run(note);
  }

  deleteConversation(id) {
    this.db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  }

  addMessage({
    id = crypto.randomUUID(),
    conversationId,
    senderType,
    senderRef,
    senderName,
    replyToId = null,
    content = '',
    status = 'done',
    hopCount = 0,
    approvalId = null,
  }) {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, sender_type, sender_ref, sender_name, reply_to_id, content, status, hop_count, approval_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, conversationId, senderType, senderRef, senderName, replyToId, content, status, hopCount, approvalId, now);
    this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
    return this.getMessage(id);
  }

  updateMessage(id, { content, status, approvalId, meta }) {
    const cur = this.getMessage(id);
    if (!cur) return null;
    this.db
      .prepare('UPDATE messages SET content = ?, status = ?, approval_id = ?, meta_json = ? WHERE id = ?')
      .run(
        content !== undefined ? content : cur.content,
        status !== undefined ? status : cur.status,
        approvalId !== undefined ? approvalId : cur.approvalId,
        meta !== undefined ? (meta ? JSON.stringify(meta) : null) : cur.meta ? JSON.stringify(cur.meta) : null,
        id,
      );
    return this.getMessage(id);
  }

  getMessage(id) {
    const row = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    return this._decodeMsg(row);
  }

  listMessages(conversationId, limit = 100) {
    const safeLimit = Math.max(1, Math.min(300, Number(limit) || 100));
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT rowid AS seq, * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, seq DESC LIMIT ?
         ) ORDER BY created_at ASC, seq ASC`,
      )
      .all(conversationId, safeLimit);
    return rows.map((r) => this._decodeMsg(r));
  }

  upsertRemotePeer({ peerDeviceId, hostName, relayWsUrl, roomId, keyB64, agents = [] }) {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO remote_peers (peer_device_id, host_name, relay_ws_url, room_id, key_b64, agents_json, paired_at, last_seen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(peer_device_id) DO UPDATE SET
           host_name = excluded.host_name,
           relay_ws_url = excluded.relay_ws_url,
           room_id = excluded.room_id,
           key_b64 = excluded.key_b64,
           agents_json = excluded.agents_json,
           last_seen = excluded.last_seen`,
      )
      .run(peerDeviceId, hostName, relayWsUrl, roomId, keyB64, JSON.stringify(agents), now, now);
    return this.getRemotePeer(peerDeviceId);
  }

  getRemotePeer(peerDeviceId) {
    const r = this.db.prepare('SELECT * FROM remote_peers WHERE peer_device_id = ?').get(peerDeviceId);
    if (!r) return null;
    return {
      peerDeviceId: r.peer_device_id,
      hostName: r.host_name,
      relayWsUrl: r.relay_ws_url,
      roomId: r.room_id,
      keyB64: r.key_b64,
      agents: JSON.parse(r.agents_json),
      pairedAt: r.paired_at,
      lastSeen: r.last_seen,
    };
  }

  listRemotePeers() {
    return this.db
      .prepare('SELECT * FROM remote_peers ORDER BY last_seen DESC')
      .all()
      .map((r) => ({
        peerDeviceId: r.peer_device_id,
        hostName: r.host_name,
        relayWsUrl: r.relay_ws_url,
        roomId: r.room_id,
        keyB64: r.key_b64,
        agents: JSON.parse(r.agents_json),
        pairedAt: r.paired_at,
        lastSeen: r.last_seen,
      }));
  }

  deleteRemotePeer(peerDeviceId) {
    this.db.prepare('DELETE FROM remote_peers WHERE peer_device_id = ?').run(peerDeviceId);
  }
}
