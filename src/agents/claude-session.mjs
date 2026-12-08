/**
 * Claude Code session driven through the official Claude Agent SDK (the approach T3 Code uses).
 *
 * Compared with one-shot `claude -p`, a session gives us:
 *   - live text deltas and a tool-call timeline (Bash / Edit / Read ... with results)
 *   - resumable sessions (`resume`), so Claude keeps its own context and file knowledge
 *   - a PreToolUse hook that runs before EVERY tool call — even ones the user's own Claude settings
 *     would auto-allow — which is where NodeWeare's permission modes and redline are enforced.
 *
 * The user's installed, signed-in `claude` binary is reused (their subscription, CLAUDE.md, skills, MCP).
 */
import { extname, isAbsolute, resolve as resolvePath } from 'node:path';
import { editTarget } from '../workspace/edit-journal.mjs';
import { resolveSpawnTarget } from '../providers/runner.mjs';
import { EXIT_PLAN_REPLY, PLAN_INSTRUCTIONS } from './plan-mode.mjs';
import { decideToolCall, normalizeMode } from './policy.mjs';
import {
  RateLimitError,
  SUBAGENT_TOOLS,
  TODO_TOOLS,
  claudeLimitFromText,
  claudeRateLimit,
  createTodoTracker,
  subagentFromToolUse,
} from './progress.mjs';

let sdkPromise = null;
function loadSdk() {
  sdkPromise ??= import('@anthropic-ai/claude-agent-sdk').catch((err) => {
    sdkPromise = null;
    throw new Error(`Claude Agent SDK is not installed (${err.message}). Run "npm install" in NodeWeare.`);
  });
  return sdkPromise;
}

/** Points the SDK at the user's own Claude Code install instead of its bundled copy. */
function executableOptions(binaryPath) {
  if (!binaryPath) return {};
  try {
    const target = resolveSpawnTarget(binaryPath);
    if (target.prefixArgs?.length && /\.(c|m)?js$/i.test(target.prefixArgs[0])) {
      return { pathToClaudeCodeExecutable: target.prefixArgs[0], executable: 'node' };
    }
    if (process.platform !== 'win32' || extname(target.command).toLowerCase() === '.exe') {
      return { pathToClaudeCodeExecutable: target.command };
    }
  } catch {
    // fall back to the SDK's bundled binary
  }
  return {};
}

const MAX_TOOL_OUTPUT = 1200;
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

/** Per-task model choices (empty = whatever the user's Claude Code defaults to). */
export function modelOptions({ model = '', effort = '', fallbackModel = '' } = {}) {
  const opts = {};
  if (model) opts.model = model;
  if (EFFORTS.has(effort)) opts.effort = effort;
  // The SDK rejects a fallback equal to the main model.
  if (fallbackModel && fallbackModel !== model) opts.fallbackModel = fallbackModel;
  return opts;
}

function toolResultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c?.type === 'text' ? c.text : '')).join('');
  return '';
}

/**
 * @param {{
 *   agent: object, prompt: string, cwd: string, resumeId?: string|null, mode?: string,
 *   readOnly?: boolean, systemPrompt?: string, signal?: AbortSignal,
 *   model?: string, effort?: string, fallbackModel?: string,
 *   onDelta?: (text: string) => void,
 *   onTool?: (tool: { id: string, name: string, summary: string, kind?: string, status: string, output?: string }) => void,
 *   onSession?: (sessionId: string) => void,
 *   onProgress?: (p: object) => void,  todos / subagent / compact / rateLimit (see progress.mjs)
 *   plan?: boolean,                     plan mode: investigate and reply with a plan, change nothing
 *   authorize?: (req: { toolName: string, summary: string, risk: object, reason: string }) => Promise<{ approved: boolean, note?: string }>,
 *   journal?: { before: (toolId: string, path: string) => boolean, after: (toolId: string) => boolean } | null,
 *                                       saves each edited file before / after, so one edit can be undone
 * }} args
 * @returns {Promise<{ text: string, sessionId: string|null, usage: object|null }>}
 */
export async function runClaudeSession({
  agent,
  prompt,
  cwd,
  resumeId = null,
  mode,
  readOnly = false,
  systemPrompt = '',
  model = '',
  effort = '',
  fallbackModel = '',
  plan = false,
  signal,
  onDelta = () => {},
  onTool = () => {},
  onSession = () => {},
  onProgress = () => {},
  authorize = async () => ({ approved: false, note: 'No approver available.' }),
  journal = null,
}) {
  if (signal?.aborted) throw new Error('Agent turn aborted by user.');
  const { query } = await loadSdk();
  const abortController = new AbortController();
  const onAbort = () => abortController.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  const permissionMode = normalizeMode(mode);
  let sessionId = resumeId;
  let text = '';
  let usage = null;
  let resultText = null;
  // Tool timeline: the hook and the assistant message can arrive in either order, so never let a
  // late "running" overwrite an approval/blocked/finished state unless the approval itself resumed it.
  const toolState = new Map();
  const track = (patch, { resumed = false } = {}) => {
    const cur = toolState.get(patch.id) || {};
    const settled = ['approval', 'blocked', 'done', 'error'].includes(cur.status);
    const next = { ...cur, ...patch };
    if (patch.status === 'running' && settled && !resumed) next.status = cur.status;
    toolState.set(patch.id, next);
    onTool(next);
  };
  const emit = (chunk) => {
    if (!chunk) return;
    text += chunk;
    onDelta(chunk);
  };

  // To-do list, sub-agents, compaction and quota: reported beside the text, never as tool steps.
  const todos = createTodoTracker();
  const subagents = new Map();
  let limitInfo = null;
  const pushSubagent = (id, patch) => {
    const cur = subagents.get(id);
    if (!cur) return;
    const next = { ...cur, ...patch };
    subagents.set(id, next);
    onProgress({ subagent: next });
  };
  const decide = (toolName, toolInput) => decideToolCall({ toolName, input: toolInput, mode: permissionMode, readOnly, cwd, plan });
  /** tool id -> edited file, for edits whose "before" was saved (undoable once they finish). */
  const journaled = new Map();
  const remember = (toolId, toolName, toolInput) => {
    const target = journal ? editTarget(toolName, toolInput) : null;
    if (!target || journaled.has(toolId)) return;
    const path = isAbsolute(target) ? target : resolvePath(cwd, target);
    try {
      if (journal.before(toolId, path)) journaled.set(toolId, path);
    } catch {
      // the edit still runs; it just can't be undone from the chat
    }
  };

  const preToolUse = async (input) => {
    if (input.hook_event_name !== 'PreToolUse') return {};
    const deny = (reason) => ({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    });
    if (plan && input.tool_name === 'ExitPlanMode') return deny(EXIT_PLAN_REPLY);
    const decision = decide(input.tool_name, input.tool_input);
    if (decision.action === 'deny') return deny(decision.reason);
    if (decision.action === 'approve') {
      const base = { id: input.tool_use_id, name: input.tool_name, summary: decision.summary, kind: decision.kind };
      track({ ...base, status: 'approval' });
      const gate = await authorize({ toolName: input.tool_name, summary: decision.summary, risk: decision.risk, reason: decision.reason });
      if (!gate?.approved) {
        track({ ...base, status: 'blocked', output: gate?.note || '' });
        return deny(gate?.note ? `Blocked by the human operator: ${gate.note}` : 'Blocked by the human operator.');
      }
      track({ ...base, status: 'running' }, { resumed: true });
    }
    remember(input.tool_use_id, input.tool_name, input.tool_input);
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: decision.reason } };
  };

  const options = {
    cwd,
    abortController,
    includePartialMessages: true,
    settingSources: ['user', 'project'],
    permissionMode: plan ? 'plan' : 'default',
    hooks: { PreToolUse: [{ hooks: [preToolUse] }] },
    // Our hook already decided; anything still reaching the prompt path is answered here, never left hanging.
    canUseTool: async (toolName, input) => {
      if (toolName === 'AskUserQuestion') {
        return { behavior: 'deny', message: 'Ask the user directly in your reply instead; they will answer in chat.' };
      }
      if (plan && toolName === 'ExitPlanMode') return { behavior: 'deny', message: EXIT_PLAN_REPLY };
      const decision = decide(toolName, input);
      return decision.action === 'deny'
        ? { behavior: 'deny', message: decision.reason }
        : { behavior: 'allow', updatedInput: input };
    },
    ...(resumeId ? { resume: resumeId } : {}),
    ...modelOptions({ model, effort, fallbackModel }),
    ...(systemPrompt || plan
      ? { systemPrompt: { type: 'preset', preset: 'claude_code', append: [systemPrompt, plan ? PLAN_INSTRUCTIONS : ''].filter(Boolean).join('\n\n') } }
      : {}),
    ...executableOptions(agent?.binaryPath),
  };

  try {
    let lastBlockWasText = false;
    for await (const m of query({ prompt, options })) {
      if (m.type === 'system' && m.subtype === 'init') {
        if (m.session_id && m.session_id !== sessionId) {
          sessionId = m.session_id;
          onSession(sessionId);
        }
      } else if (m.type === 'system' && m.subtype === 'compact_boundary') {
        const meta = m.compact_metadata || {};
        onProgress({ compact: { trigger: meta.trigger || 'auto', preTokens: meta.pre_tokens ?? null, postTokens: meta.post_tokens ?? null, at: Date.now() } });
      } else if (m.type === 'system' && (m.subtype === 'task_progress' || m.subtype === 'task_notification')) {
        const id = m.tool_use_id;
        if (!id || !subagents.has(id)) continue;
        if (m.subtype === 'task_progress') {
          pushSubagent(id, { toolUses: m.usage?.tool_uses ?? 0, lastTool: m.last_tool_name || '', summary: m.summary || '' });
        } else {
          pushSubagent(id, { status: m.status === 'completed' ? 'done' : m.status === 'stopped' ? 'stopped' : 'error', summary: m.summary || '', toolUses: m.usage?.tool_uses ?? subagents.get(id).toolUses });
        }
      } else if (m.type === 'rate_limit_event') {
        const info = claudeRateLimit(m.rate_limit_info);
        if (info.status !== 'allowed') {
          limitInfo = info;
          onProgress({ rateLimit: info });
        }
      } else if (m.type === 'stream_event') {
        const ev = m.event;
        if (m.parent_tool_use_id) continue; // sub-agent chatter stays inside its tool chip
        if (ev?.type === 'content_block_start' && ev.content_block?.type === 'text' && text && !lastBlockWasText) emit('\n\n');
        if (ev?.type === 'content_block_start') lastBlockWasText = ev.content_block?.type === 'text';
        if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') emit(ev.delta.text);
      } else if (m.type === 'assistant' && !m.parent_tool_use_id) {
        if (m.error === 'rate_limit') limitInfo = { ...(limitInfo || claudeRateLimit({})), status: 'rejected' };
        for (const block of m.message?.content || []) {
          if (block.type !== 'tool_use') continue;
          if (TODO_TOOLS.has(block.name)) {
            const list = todos.onToolUse(block.name, block.input, block.id);
            if (list) onProgress({ todos: list });
          } else if (SUBAGENT_TOOLS.has(block.name)) {
            subagents.set(block.id, subagentFromToolUse(block.id, block.input));
            onProgress({ subagent: subagents.get(block.id) });
          } else {
            const decision = decide(block.name, block.input);
            track({ id: block.id, name: block.name, summary: decision.summary, kind: decision.kind, status: 'running' });
          }
        }
      } else if (m.type === 'user' && Array.isArray(m.message?.content)) {
        for (const block of m.message.content) {
          if (block.type !== 'tool_result') continue;
          const id = block.tool_use_id;
          const output = toolResultText(block.content);
          const list = todos.onToolResult(id, output);
          if (list) onProgress({ todos: list });
          if (subagents.has(id)) {
            if (subagents.get(id).status === 'running') pushSubagent(id, { status: block.is_error ? 'error' : 'done' });
            continue;
          }
          if (!toolState.has(id)) continue; // a to-do update
          const cur = toolState.get(id);
          const status = cur?.status === 'blocked' ? 'blocked' : block.is_error ? 'error' : 'done';
          let undo = {};
          if (status === 'done' && journaled.has(id)) {
            try {
              if (journal.after(id)) undo = { undoable: true, file: journaled.get(id) };
            } catch {
              // not undoable
            }
          }
          track({ id, status, output: output.slice(0, MAX_TOOL_OUTPUT), ...undo });
        }
      } else if (m.type === 'result') {
        usage = { costUsd: m.total_cost_usd ?? null, turns: m.num_turns ?? null, durationMs: m.duration_ms ?? null };
        if (m.subtype === 'success') resultText = m.result || null;
        else if (!signal?.aborted) {
          if (limitInfo?.status === 'rejected') throw new RateLimitError('Claude usage limit reached.', limitInfo);
          throw new Error(m.errors?.join('; ') || `Claude stopped: ${m.subtype}`);
        }
      }
    }
  } catch (err) {
    if (signal?.aborted || abortController.signal.aborted) throw new Error('Agent turn aborted by user.');
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (signal?.aborted) throw new Error('Agent turn aborted by user.');
  const finalText = text.trim() || resultText || '';
  // Quota hit: either the SDK said so, or (older Claude Code) the reply is the limit notice itself.
  const textReset = claudeLimitFromText(finalText);
  if (limitInfo?.status === 'rejected' || textReset) {
    if (textReset || finalText.length < 400) {
      throw new RateLimitError('Claude usage limit reached.', { ...(limitInfo || {}), resetsAt: textReset ?? limitInfo?.resetsAt ?? null, provider: 'claude' });
    }
  }
  return { text: finalText, sessionId, usage };
}
