/**
 * Turn progress beyond text and tool steps, normalised across engines so the UI shows one shape:
 *
 *   { todos: [{ id, content, activeForm?, status }] }          the agent's own to-do list
 *   { subagent: { id, description, agentType, status, toolUses, lastTool, summary } }
 *   { compact: { trigger, preTokens, postTokens, at } }       the context was summarised
 *   { rateLimit: { status, resetsAt, kind, utilization } }    plan quota warning or hit
 *
 * Claude Code keeps its list with TodoWrite (whole list each call) or, in newer versions, with
 * TaskCreate / TaskUpdate (one item at a time); Codex sends a `todo_list` item. All fold into `todos`.
 */

/** Tools that only maintain the to-do list: shown as the list, never as tool steps. */
export const TODO_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet']);
/** Tools that start a sub-agent. */
export const SUBAGENT_TOOLS = new Set(['Task', 'Agent']);

const STATUSES = new Set(['pending', 'in_progress', 'completed']);
const clip = (s, n = 300) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function createTodoTracker() {
  /** @type {Array<{ id: string, content: string, activeForm?: string, status: string }>} */
  let todos = [];
  const pendingCreates = new Map(); // tool_use id -> subject, until the result names the task id
  let nextId = 1;

  const snapshot = () => todos.map((t) => ({ ...t }));

  return {
    get todos() {
      return snapshot();
    },

    /**
     * Feeds one tool call. Returns the new list when it changed, otherwise null.
     * @param {string} name tool name
     * @param {object} input tool input
     * @param {string} toolUseId
     */
    onToolUse(name, input = {}, toolUseId = '') {
      if (name === 'TodoWrite' && Array.isArray(input.todos)) {
        todos = input.todos.slice(0, 50).map((t, i) => ({
          id: String(i + 1),
          content: clip(t.content),
          ...(t.activeForm ? { activeForm: clip(t.activeForm) } : {}),
          status: STATUSES.has(t.status) ? t.status : 'pending',
        }));
        return snapshot();
      }
      if (name === 'TaskCreate' && input.subject) {
        pendingCreates.set(toolUseId, { content: clip(input.subject), activeForm: input.activeForm ? clip(input.activeForm) : undefined });
        return null;
      }
      if (name === 'TaskUpdate' && input.taskId) {
        const id = String(input.taskId);
        if (input.status === 'deleted') {
          todos = todos.filter((t) => t.id !== id);
          return snapshot();
        }
        const cur = todos.find((t) => t.id === id);
        if (!cur) return null;
        if (STATUSES.has(input.status)) cur.status = input.status;
        if (input.subject) cur.content = clip(input.subject);
        if (input.activeForm) cur.activeForm = clip(input.activeForm);
        return snapshot();
      }
      return null;
    },

    /** Feeds a tool result (TaskCreate learns its id here). Returns the new list or null. */
    onToolResult(toolUseId, text = '') {
      const created = pendingCreates.get(toolUseId);
      if (!created) return null;
      pendingCreates.delete(toolUseId);
      const id = String(text).match(/#?(\d+)/)?.[1] || String(nextId);
      nextId = Math.max(nextId, Number(id) + 1);
      const item = { id, content: created.content, status: 'pending' };
      if (created.activeForm) item.activeForm = created.activeForm;
      todos = [...todos.filter((t) => t.id !== id), item];
      return snapshot();
    },

    /** Codex `todo_list` items replace the whole list. */
    fromCodex(items = []) {
      todos = items.slice(0, 50).map((it, i) => ({ id: String(i + 1), content: clip(it.text), status: it.completed ? 'completed' : 'pending' }));
      // Codex marks only done / not done; the first open item is the one being worked on.
      const open = todos.find((t) => t.status === 'pending');
      if (open) open.status = 'in_progress';
      return snapshot();
    },
  };
}

/** A sub-agent row from the tool call that started it. */
export function subagentFromToolUse(id, input = {}) {
  return {
    id,
    description: clip(input.description || input.prompt || 'Sub-agent', 120),
    agentType: clip(input.subagent_type || '', 60),
    status: 'running',
    toolUses: 0,
    lastTool: '',
    summary: '',
  };
}

/** Thrown when the agent's plan quota is used up; carries when it comes back (if known). */
export class RateLimitError extends Error {
  /** @param {string} message @param {{ resetsAt?: number|null, kind?: string, provider?: string }} info */
  constructor(message, info = {}) {
    super(message);
    this.name = 'RateLimitError';
    this.rateLimit = { status: 'rejected', resetsAt: info.resetsAt ?? null, kind: info.kind || '', provider: info.provider || '' };
  }
}

/** Claude's rate_limit_event info, trimmed to what the UI needs. `resetsAt` is unix seconds. */
export function claudeRateLimit(info = {}) {
  return {
    status: info.status || 'allowed',
    resetsAt: typeof info.resetsAt === 'number' ? info.resetsAt : null,
    kind: info.rateLimitType || '',
    utilization: typeof info.utilization === 'number' ? info.utilization : null,
    provider: 'claude',
  };
}

/** Older Claude Code reports the limit as text: "Claude AI usage limit reached|1735700000". */
export function claudeLimitFromText(text = '') {
  const m = String(text).match(/usage limit reached\|(\d{9,11})/i);
  return m ? Number(m[1]) : null;
}

const CODEX_LIMIT_RE = /usage limit|rate limit|quota/i;

/**
 * Codex says e.g. "You've hit your usage limit. ... try again at 3:05 PM." (or "in 2 hours 5 minutes").
 * @returns {null | { resetsAt: number|null }} null when the error is not about quota
 */
export function codexLimitFromMessage(message = '', now = new Date()) {
  const text = String(message);
  if (!CODEX_LIMIT_RE.test(text)) return null;
  const inMatch = text.match(/try again in\s+(?:(\d+)\s*(?:hours?|h))?\s*(?:(\d+)\s*(?:minutes?|mins?|m))?/i);
  if (inMatch && (inMatch[1] || inMatch[2])) {
    const ms = (Number(inMatch[1] || 0) * 60 + Number(inMatch[2] || 0)) * 60_000;
    return { resetsAt: Math.round((now.getTime() + ms) / 1000) };
  }
  const at = text.match(/try again at\s+(\d{1,2}):(\d{2})\s*([AP]M)?/i);
  if (at) {
    const meridiem = (at[3] || '').toUpperCase();
    // 12-hour clock when AM/PM is given ("12:30 AM" = 00:30), otherwise 24-hour.
    const h = meridiem ? (Number(at[1]) % 12) + (meridiem === 'PM' ? 12 : 0) : Number(at[1]);
    const d = new Date(now);
    d.setHours(h, Number(at[2]), 0, 0);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    return { resetsAt: Math.round(d.getTime() / 1000) };
  }
  return { resetsAt: null };
}
