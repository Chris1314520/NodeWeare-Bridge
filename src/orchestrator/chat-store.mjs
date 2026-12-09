/**
 * Durable SQLite store for 1-on-1 DMs, Multi-Agent Groups, Messages, and Paired Remote PCs.
 * Uses Node 22.5+/24 built-in `node:sqlite`.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Model ids are passed to CLIs as arguments, so only plain id characters are kept. */
function cleanModel(model) {
  return String(model || '').trim().replace(/[^A-Za-z0-9._:\-[\]/]/g, '').replace(/^-+/, '').slice(0, 80);
}

function cleanEffort(effort) {
  return ['low', 'medium', 'high', 'xhigh', 'max'].includes(effort) ? effort : '';
}

/** Group collaboration modes (see group-router.mjs). */
export const GROUP_MODES = ['directed', 'coordinator', 'handoff', 'roundtable', 'auto'];
const clampRounds = (n, fallback = 2) => Math.max(1, Math.min(3, Number(n) || fallback));

/** Latest visible message of a conversation, for list previews before its messages are loaded. */
const PREVIEW_COLUMN = `(SELECT json_object('senderType', m.sender_type, 'senderName', m.sender_name, 'content', substr(m.content, 1, 160), 'createdAt', m.created_at)
    FROM messages m
    WHERE m.conversation_id = conversations.id AND m.sender_type != 'system' AND m.content != ''
    ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS preview_json`;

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
    this._ensureColumn('conversations', 'model', "TEXT NOT NULL DEFAULT ''");
    this._ensureColumn('conversations', 'effort', "TEXT NOT NULL DEFAULT ''");
    this._ensureColumn('messages', 'meta_json', 'TEXT');
    // v3.1: roundtable rounds per group.
    this._ensureColumn('conversations', 'rounds', 'INTEGER NOT NULL DEFAULT 2');
    // v4.0: a fresh chat is titled from its first message.
    this._ensureColumn('conversations', 'auto_title', 'INTEGER NOT NULL DEFAULT 0');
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
      autoTitle: Boolean(row.auto_title),
      workspace: row.workspace_json ? JSON.parse(row.workspace_json) : null,
      permissionMode: row.permission_mode || 'edits',
      sessions: JSON.parse(row.sessions_json || '{}'),
      model: row.model || '',
      effort: row.effort || '',
      rounds: clampRounds(row.rounds),
      preview: row.preview_json ? JSON.parse(row.preview_json) : null,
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
    const rows = this.db.prepare(`SELECT *, ${PREVIEW_COLUMN} FROM conversations ORDER BY updated_at DESC`).all();
    return rows.map((r) => this._decodeConv(r));
  }

  /** Rank on narrow keys first; only the rows the paired phone can show need previews or JSON decoding. */
  listLiveConversations(busyIds, limit) {
    // For short histories the old, single table scan is cheaper than building a ranking table.
    this._hasOverflowStmt ??= this.db.prepare('SELECT 1 FROM conversations LIMIT 1 OFFSET ?');
    if (!this._hasOverflowStmt.get(limit)) {
      // Keep this read bounded too: another process can insert between the two statements.
      this._shortLiveStmt ??= this.db.prepare(`SELECT *, ${PREVIEW_COLUMN} FROM conversations ORDER BY rowid LIMIT ?`);
      const rows = this._shortLiveStmt.all(limit + 1);
      if (rows.length <= limit) {
        const busy = new Set(busyIds);
        return rows.sort((a, b) => Number(busy.has(b.id)) - Number(busy.has(a.id)) || b.updated_at - a.updated_at)
          .map((r) => this._decodeConv(r));
      }
    }
    this._liveListStmt ??= this.db.prepare(`
      WITH chosen AS MATERIALIZED (
        SELECT rowid AS seq, id IN (SELECT value FROM json_each(?)) AS busy
        FROM conversations ORDER BY busy DESC, updated_at DESC, seq ASC LIMIT ?
      )
      SELECT conversations.*, ${PREVIEW_COLUMN}
      FROM chosen JOIN conversations ON conversations.rowid = chosen.seq
      ORDER BY chosen.busy DESC, conversations.updated_at DESC, chosen.seq ASC
    `);
    return this._liveListStmt.all(JSON.stringify(busyIds), limit).map((r) => this._decodeConv(r));
  }

  getConversation(id) {
    const row = this.db.prepare(`SELECT *, ${PREVIEW_COLUMN} FROM conversations WHERE id = ?`).get(id);
    return this._decodeConv(row);
  }

  /** The one standing chat with an agent (opened from its profile card). */
  getOrCreateDm(agent) {
    const dmId = `dm_${agent.ref}`;
    const existing = this.getConversation(dmId);
    if (existing) return existing;
    this._insertChat(dmId, agent, false);
    return this.getConversation(dmId);
  }

  /** A brand-new chat with an agent ("New chat"), titled from its first message. */
  createChat(agent) {
    const id = `chat_${crypto.randomUUID().slice(0, 12)}`;
    this._insertChat(id, agent, true);
    return this.getConversation(id);
  }

  _insertChat(id, agent, autoTitle) {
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
        `INSERT INTO conversations (id, kind, name, mode, lead_ref, max_auto_hops, members_json, unread, created_at, updated_at, auto_title)
         VALUES (?, 'dm', ?, 'directed', ?, 1, ?, 0, ?, ?, ?)`,
      )
      .run(id, agent.name, agent.ref, JSON.stringify(members), now, now, autoTitle ? 1 : 0);
  }

  /** The first message titled the chat; later messages leave the title alone. */
  clearAutoTitle(id) {
    this.db.prepare('UPDATE conversations SET auto_title = 0 WHERE id = ?').run(id);
  }

  createGroup({ name, members, mode = 'directed', leadRef = null, maxAutoHops = 3, rounds = 2 }) {
    const cleanName = String(name || '').trim().slice(0, 64);
    if (!cleanName) throw new Error('Group name is required.');
    if (!Array.isArray(members) || members.length < 1) {
      throw new Error('Select at least 1 agent for a group.');
    }
    const validMode = GROUP_MODES.includes(mode) ? mode : 'directed';
    const safeHops = Math.max(1, Math.min(6, Number(maxAutoHops) || 3));
    const effectiveLead = members.some((m) => m.ref === leadRef) ? leadRef : members[0].ref;
    const id = `grp_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO conversations (id, kind, name, mode, lead_ref, max_auto_hops, members_json, unread, created_at, updated_at, rounds)
         VALUES (?, 'group', ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      .run(id, cleanName, validMode, effectiveLead, safeHops, JSON.stringify(members), now, now, clampRounds(rounds));
    return this.getConversation(id);
  }

  /**
   * A task: one coding agent working in one workspace (T3 Code "thread" / Orca "workspace").
   * Unlike DMs there can be many tasks per agent, each with its own folder, session and permission mode.
   */
  createTask({ name, member, workspace, permissionMode = 'edits', model = '', effort = '' }) {
    const cleanName = String(name || '').trim().slice(0, 64);
    if (!cleanName) throw new Error('Task name is required.');
    if (!member?.ref) throw new Error('Pick an agent for the task.');
    if (!workspace?.cwd) throw new Error('Pick a folder for the task.');
    const id = `task_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO conversations (id, kind, name, mode, lead_ref, max_auto_hops, members_json, unread, created_at, updated_at, workspace_json, permission_mode, model, effort)
         VALUES (?, 'task', ?, 'directed', ?, 1, ?, 0, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, cleanName, member.ref, JSON.stringify([member]), now, now, JSON.stringify(workspace), permissionMode, cleanModel(model), cleanEffort(effort));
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

  updateConversation(id, { name, mode, leadRef, maxAutoHops, members, unread, permissionMode, model, effort, rounds }) {
    const cur = this.getConversation(id);
    if (!cur) throw new Error('Conversation not found.');
    const nextMode = mode && GROUP_MODES.includes(mode) ? mode : cur.mode;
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
    // The lead must stay a member; fall back to the first member when it was removed.
    const wantedLead = leadRef !== undefined ? leadRef : cur.leadRef;
    const nextLead = safeMembers.some((m) => m.ref === wantedLead) ? wantedLead : safeMembers[0]?.ref || null;
    const nextUnread = unread !== undefined ? (unread ? 1 : 0) : cur.unread ? 1 : 0;
    this.db
      .prepare(
        `UPDATE conversations
         SET name = ?, mode = ?, lead_ref = ?, max_auto_hops = ?, members_json = ?, unread = ?, permission_mode = ?, model = ?, effort = ?, rounds = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        name ? String(name).trim().slice(0, 64) : cur.name,
        nextMode,
        nextLead,
        nextHops,
        JSON.stringify(safeMembers),
        nextUnread,
        ['supervised', 'edits', 'full'].includes(permissionMode) ? permissionMode : cur.permissionMode,
        model !== undefined ? cleanModel(model) : cur.model,
        effort !== undefined ? cleanEffort(effort) : cur.effort,
        rounds !== undefined ? clampRounds(rounds, cur.rounds) : cur.rounds,
        Date.now(),
        id,
      );
    return this.getConversation(id);
  }

  /**
   * An agent profile was renamed: refresh its name / handle wherever it is a member (and its DM title).
   * @returns {object[]} the conversations that changed
   */
  renameMember(ref, { name, handle }) {
    const changed = [];
    for (const conv of this.listConversations()) {
      if (!conv.members.some((m) => m.ref === ref)) continue;
      const before = conv.members.find((m) => m.ref === ref);
      const members = conv.members.map((m) => (m.ref === ref ? { ...m, name, handle } : m));
      // A chat still called after the agent follows the rename; one titled from its first message keeps its title.
      const title = conv.kind === 'dm' && conv.name === before?.name ? String(name).slice(0, 64) : conv.name;
      this.db.prepare('UPDATE conversations SET members_json = ?, name = ? WHERE id = ?').run(JSON.stringify(members), title, conv.id);
      changed.push(this.getConversation(conv.id));
    }
    return changed;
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
    meta = null,
  }) {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, sender_type, sender_ref, sender_name, reply_to_id, content, status, hop_count, approval_id, created_at, meta_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, conversationId, senderType, senderRef, senderName, replyToId, content, status, hopCount, approvalId, now, meta ? JSON.stringify(meta) : null);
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

  /** Find an edit's newest owning message without loading the conversation's recent page. */
  messageIdForTool(conversationId, toolId) {
    this._toolMessageStmt ??= this.db.prepare(`
      SELECT m.id FROM messages AS m
      WHERE m.conversation_id = ? AND m.meta_json IS NOT NULL AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(m.meta_json) THEN m.meta_json END, '$.tools') AS tool
        -- Only arrays have integer keys; primitive entries are not JSON objects.
        WHERE typeof(tool.key) = 'integer'
          AND CASE WHEN tool.type = 'object' THEN json_extract(tool.value, '$.id') END = ?
      )
      ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1
    `);
    return this._toolMessageStmt.get(conversationId, toolId)?.id ?? null;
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

  // Archive walks are opt-in; the recent-tail API and its hard cap stay unchanged.
  // A rowid ceiling excludes ordinary later inserts even if the clock moves back. This is
  // not a transaction across edits, VACUUM, or rowid reuse following deletion.
  historyPage(id, before = null, query = '') {
    if (!this.db.prepare('SELECT 1 FROM conversations WHERE id = ?').get(id)) return null;
    let ceiling, at, seq;
    if (before === null) {
      ceiling = this.db.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM messages').get().n;
    } else {
      let cursor;
      try { cursor = JSON.parse(Buffer.from(before, 'base64url').toString('utf8')); } catch {}
      if (!Array.isArray(cursor) || cursor.length !== 4 || cursor[0] !== id ||
          !cursor.slice(1).every(Number.isSafeInteger) || cursor[3] < 1 || cursor[3] > cursor[1]) {
        throw new RangeError('Invalid conversation history cursor.');
      }
      [, ceiling, at, seq] = cursor;
    }
    const size = 100;
    const rows = this.db.prepare(`SELECT rowid AS seq, * FROM messages WHERE conversation_id = ? AND rowid <= ?
        ${before === null ? '' : 'AND (created_at, rowid) < (?, ?)'}
        ORDER BY created_at DESC, rowid DESC LIMIT ?`).all(id, ceiling, ...(before === null ? [] : [at, seq]), size + 1);
    const more = rows.length > size;
    if (more) rows.pop();
    const oldest = rows.at(-1);
    const nextBefore = more ? Buffer.from(JSON.stringify([id, ceiling, oldest.created_at, oldest.seq])).toString('base64url') : null;
    const needle = query.trim().toLowerCase();
    // Search at the host, scanning at most one page per request. Never transfer nonmatches.
    const matches = needle ? rows.filter((r) => `${r.sender_name} ${r.content}`.toLowerCase().includes(needle)) : rows;
    return { messages: matches.reverse().map((row) => this._decodeMsg(row)), nextBefore };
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
