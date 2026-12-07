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
import { extname } from 'node:path';
import { resolveSpawnTarget } from '../providers/runner.mjs';
import { decideToolCall, normalizeMode } from './policy.mjs';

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
 *   authorize?: (req: { toolName: string, summary: string, risk: object, reason: string }) => Promise<{ approved: boolean, note?: string }>,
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
  signal,
  onDelta = () => {},
  onTool = () => {},
  onSession = () => {},
  authorize = async () => ({ approved: false, note: 'No approver available.' }),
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

  const preToolUse = async (input) => {
    if (input.hook_event_name !== 'PreToolUse') return {};
    const decision = decideToolCall({ toolName: input.tool_name, input: input.tool_input, mode: permissionMode, readOnly, cwd });
    const deny = (reason) => ({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    });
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
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: decision.reason } };
  };

  const options = {
    cwd,
    abortController,
    includePartialMessages: true,
    settingSources: ['user', 'project'],
    permissionMode: 'default',
    hooks: { PreToolUse: [{ hooks: [preToolUse] }] },
    // Our hook already decided; anything still reaching the prompt path is answered here, never left hanging.
    canUseTool: async (toolName, input) => {
      if (toolName === 'AskUserQuestion') {
        return { behavior: 'deny', message: 'Ask the user directly in your reply instead; they will answer in chat.' };
      }
      const decision = decideToolCall({ toolName, input, mode: permissionMode, readOnly, cwd });
      return decision.action === 'deny'
        ? { behavior: 'deny', message: decision.reason }
        : { behavior: 'allow', updatedInput: input };
    },
    ...(resumeId ? { resume: resumeId } : {}),
    ...modelOptions({ model, effort, fallbackModel }),
    ...(systemPrompt ? { systemPrompt: { type: 'preset', preset: 'claude_code', append: systemPrompt } } : {}),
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
      } else if (m.type === 'stream_event') {
        const ev = m.event;
        if (m.parent_tool_use_id) continue; // sub-agent chatter stays inside its tool chip
        if (ev?.type === 'content_block_start' && ev.content_block?.type === 'text' && text && !lastBlockWasText) emit('\n\n');
        if (ev?.type === 'content_block_start') lastBlockWasText = ev.content_block?.type === 'text';
        if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') emit(ev.delta.text);
      } else if (m.type === 'assistant' && !m.parent_tool_use_id) {
        for (const block of m.message?.content || []) {
          if (block.type === 'tool_use') {
            const decision = decideToolCall({ toolName: block.name, input: block.input, mode: permissionMode, readOnly, cwd });
            track({ id: block.id, name: block.name, summary: decision.summary, kind: decision.kind, status: 'running' });
          }
        }
      } else if (m.type === 'user' && Array.isArray(m.message?.content)) {
        for (const block of m.message.content) {
          if (block.type !== 'tool_result') continue;
          const cur = toolState.get(block.tool_use_id);
          track({
            id: block.tool_use_id,
            status: cur?.status === 'blocked' ? 'blocked' : block.is_error ? 'error' : 'done',
            output: toolResultText(block.content).slice(0, MAX_TOOL_OUTPUT),
          });
        }
      } else if (m.type === 'result') {
        usage = { costUsd: m.total_cost_usd ?? null, turns: m.num_turns ?? null, durationMs: m.duration_ms ?? null };
        if (m.subtype === 'success') resultText = m.result || null;
        else if (!signal?.aborted) throw new Error(m.errors?.join('; ') || `Claude stopped: ${m.subtype}`);
      }
    }
  } catch (err) {
    if (signal?.aborted || abortController.signal.aborted) throw new Error('Agent turn aborted by user.');
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (signal?.aborted) throw new Error('Agent turn aborted by user.');
  return { text: text.trim() || resultText || '', sessionId, usage };
}
