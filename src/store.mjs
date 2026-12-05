/**
 * Durable SQLite ledger for idempotent tasks, mobile approvals, and peer registry.
 * Uses Node 22.5+/24 built-in `node:sqlite` (zero native-addon compile issues).
 *
 * Preserves NodeWeare's key invariants:
 * - Same (task_id) with identical canonical input is idempotent (no duplicate execution).
 * - Same (task_id) with different input throws 409 Conflict.
 * - Completed / approved / rejected / canceled are terminal states.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ProtocolError, assertUuidV4, assertBoundedString, MAX_TITLE_LENGTH } from './protocol.mjs';

export const TERMINAL_STATES = new Set(['approved', 'rejected', 'completed', 'failed', 'canceled']);
export const MAX_RECORDS = 5_000;

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export class BridgeStore {
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        target_peer TEXT,
        title TEXT NOT NULL,
        risk_level TEXT NOT NULL DEFAULT 'LOW',
        payload_json TEXT NOT NULL,
        state TEXT NOT NULL,
        decision_note TEXT,
        result_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_items_state_updated ON items(state, updated_at DESC);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  close() {
    this.db.close();
  }

  getSetting(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  }

  setSetting(key, value) {
    this.db
      .prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }

  _decode(row) {
    if (!row) return null;
    return {
      id: row.id,
      kind: row.kind,
      senderId: row.sender_id,
      targetPeer: row.target_peer,
      title: row.title,
      riskLevel: row.risk_level,
      payload: JSON.parse(row.payload_json),
      state: row.state,
      decisionNote: row.decision_note,
      result: row.result_json ? JSON.parse(row.result_json) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  get(id) {
    assertUuidV4(id, 'id');
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id);
    return this._decode(row);
  }

  /**
   * Idempotent create for either 'approval' or 'task'.
   * Re-submitting identical payload returns existing row; mismatched payload throws 409.
   */
  upsertItem({ id, kind, senderId, targetPeer = null, title, riskLevel = 'LOW', payload }) {
    assertUuidV4(id, 'id');
    if (kind !== 'approval' && kind !== 'task') {
      throw new ProtocolError('Item kind must be approval or task.');
    }
    assertBoundedString(senderId, 'senderId', 80);
    assertBoundedString(title, 'title', MAX_TITLE_LENGTH);

    const payloadJson = canonicalJson(payload ?? {});
    // Reserve the ID and check its identity in one transaction, including across processes.
    let inTx = false;
    try {
      this.db.exec('BEGIN IMMEDIATE');
      inTx = true;
      const existing = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id);
      if (existing) {
        if (
          existing.kind !== kind ||
          existing.sender_id !== senderId ||
          existing.target_peer !== targetPeer ||
          existing.payload_json !== payloadJson
        ) {
          throw new ProtocolError('Task ID already exists with different payload.', 409);
        }
        const result = { item: this._decode(existing), deduplicated: true };
        this.db.exec('COMMIT');
        inTx = false;
        return result;
      }

      let count = this.db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
      if (count >= MAX_RECORDS) {
        // Evict oldest resolved terminal records first so long-lived hosts never brick at 5,000 rows.
        const toPrune = Math.max(100, count - MAX_RECORDS + 1);
        this.db
          .prepare(
            `DELETE FROM items WHERE id IN (
               SELECT id FROM items
               WHERE state IN ('approved', 'rejected', 'completed', 'failed', 'canceled')
               ORDER BY updated_at ASC
               LIMIT ?
             )`,
          )
          .run(toPrune);
        count = this.db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
        if (count >= MAX_RECORDS) {
          throw new ProtocolError('Local ledger reached max capacity (5000 items).', 503);
        }
      }

      const now = Date.now();
      this.db
        .prepare(
          `INSERT INTO items (id, kind, sender_id, target_peer, title, risk_level, payload_json, state, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(id, kind, senderId, targetPeer, title, riskLevel, payloadJson, now, now);

      const result = { item: this.get(id), deduplicated: false };
      this.db.exec('COMMIT');
      inTx = false;
      return result;
    } catch (err) {
      if (inTx) {
        try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      }
      throw err;
    }
  }

  /** Unfinished work belongs to a previous process/session; never resume it automatically. */
  cancelUnfinished(note) {
    this.db.prepare(`UPDATE items SET state = 'canceled', decision_note = ?, updated_at = ?
      WHERE state IN ('pending', 'running')`).run(note, Date.now());
  }

  resolveItem(id, { state, decisionNote = null, result = null }) {
    assertUuidV4(id, 'id');
    const validNext = new Set(['approved', 'rejected', 'running', 'completed', 'failed', 'canceled']);
    if (!validNext.has(state)) {
      throw new ProtocolError(`Invalid state transition: ${state}`);
    }
    const existing = this.get(id);
    if (!existing) {
      throw new ProtocolError('Item not found.', 404);
    }
    if (TERMINAL_STATES.has(existing.state)) {
      // Idempotent retry of same terminal decision
      if (existing.state === state && (existing.decisionNote ?? null) === (decisionNote ?? null)) {
        return existing;
      }
      throw new ProtocolError(`Item already in terminal state: ${existing.state}`, 409);
    }

    const now = Date.now();
    const update = this.db
      .prepare(
        `UPDATE items
         SET state = ?, decision_note = ?, result_json = ?, updated_at = ?
         WHERE id = ? AND state = ?`,
      )
      .run(
        state,
        decisionNote,
        result !== null ? JSON.stringify(result) : existing.result ? JSON.stringify(existing.result) : null,
        now,
        id,
        existing.state,
      );
    if (!update.changes) throw new ProtocolError('Item changed before the decision was applied.', 409);
    return this.get(id);
  }

  list({ state = null, kind = null, targetPeer = null, limit = 100 } = {}) {
    const clauses = [];
    const params = [];
    if (state) {
      clauses.push('state = ?');
      params.push(state);
    }
    if (kind) {
      clauses.push('kind = ?');
      params.push(kind);
    }
    if (targetPeer) {
      clauses.push('target_peer = ?');
      params.push(targetPeer);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 100));
    const rows = this.db
      .prepare(`SELECT * FROM items ${where} ORDER BY created_at DESC LIMIT ?`)
      .all(...params, safeLimit);
    return rows.map((r) => this._decode(r));
  }
}
