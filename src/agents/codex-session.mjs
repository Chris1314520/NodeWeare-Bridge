/**
 * Codex CLI session via `codex exec --json` (JSONL event stream) with `resume <thread_id>`.
 *
 * Codex's non-interactive mode cannot pause for per-command approval, so permission modes map to
 * Codex's own OS sandbox instead, and the redline is enforced on the prompt before the turn starts:
 *   supervised -> read-only     edits/full -> workspace-write     remote callers / plan mode -> read-only
 */
import { spawn } from 'node:child_process';
import { killProcessTree, resolveSpawnTarget } from '../providers/runner.mjs';
import { PLAN_INSTRUCTIONS } from './plan-mode.mjs';
import { normalizeMode } from './policy.mjs';
import { RateLimitError, codexLimitFromMessage, createTodoTracker } from './progress.mjs';

const MAX_TOOL_OUTPUT = 1200;
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;

export function codexSandbox(mode, readOnly, plan = false) {
  if (readOnly || plan) return 'read-only';
  return normalizeMode(mode) === 'supervised' ? 'read-only' : 'workspace-write';
}

/** Codex has no "max"; its top reasoning level is xhigh. */
const CODEX_EFFORT = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'xhigh' };

export function codexArgs({ cwd, sandbox, resumeId, model = '', effort = '', images = [] }) {
  const safeModel = String(model || '').replace(/[^A-Za-z0-9._:\-[\]/]/g, '').replace(/^-+/, '');
  return [
    'exec',
    '--json',
    // `--image=<path>` binds exactly one value, so it can never swallow the next argument.
    ...images.map((p) => `--image=${p}`),
    '--skip-git-repo-check',
    '-s',
    sandbox,
    '-C',
    cwd,
    ...(safeModel ? ['-m', safeModel] : []),
    ...(CODEX_EFFORT[effort] ? ['-c', `model_reasoning_effort="${CODEX_EFFORT[effort]}"`] : []),
    ...(resumeId ? ['resume', resumeId] : []),
    '-',
  ];
}

/**
 * Maps one Codex JSONL event to NodeWeare session callbacks. Pure, so it can be unit-tested.
 * @returns {{ text?: string, tool?: object, sessionId?: string, usage?: object, error?: string }}
 */
export function mapCodexEvent(ev) {
  if (!ev || typeof ev !== 'object') return {};
  if (ev.type === 'thread.started' && ev.thread_id) return { sessionId: ev.thread_id };
  if (ev.type === 'turn.completed') return { usage: ev.usage || null };
  if (ev.type === 'turn.failed') return { error: ev.error?.message || 'Codex turn failed.' };
  if (ev.type === 'item.started' || ev.type === 'item.updated' || ev.type === 'item.completed') {
    if (ev.item?.type === 'todo_list') return { todos: Array.isArray(ev.item.items) ? ev.item.items : [] };
  }
  if (ev.type === 'error') return { error: ev.message || 'Codex error.' };
  if (ev.type !== 'item.started' && ev.type !== 'item.updated' && ev.type !== 'item.completed') return {};

  const item = ev.item || {};
  const done = ev.type === 'item.completed';
  switch (item.type) {
    case 'agent_message':
      return done ? { text: item.text || '' } : {};
    case 'command_execution':
      return {
        tool: {
          id: item.id,
          name: 'Shell',
          kind: 'exec',
          summary: String(item.command || '').slice(0, 400),
          status: done ? (item.exit_code === 0 || item.status === 'completed' ? 'done' : 'error') : 'running',
          output: String(item.aggregated_output || '').slice(-MAX_TOOL_OUTPUT),
        },
      };
    case 'file_change':
      return {
        tool: {
          id: item.id,
          name: 'Edit',
          kind: 'edit',
          summary: (item.changes || []).map((c) => `${c.kind || 'update'} ${c.path}`).join(', ').slice(0, 400),
          status: done ? (item.status === 'failed' ? 'error' : 'done') : 'running',
        },
      };
    case 'mcp_tool_call':
      return {
        tool: {
          id: item.id,
          name: `${item.server || 'mcp'}.${item.tool || 'tool'}`,
          kind: 'exec',
          summary: '',
          status: done ? (item.status === 'failed' ? 'error' : 'done') : 'running',
        },
      };
    case 'web_search':
      return { tool: { id: item.id, name: 'WebSearch', kind: 'network', summary: String(item.query || ''), status: done ? 'done' : 'running' } };
    case 'error':
      return { error: item.message || 'Codex reported an error.' };
    default:
      return {};
  }
}

/**
 * @returns {Promise<{ text: string, sessionId: string|null, usage: object|null }>}
 */
export function runCodexSession({
  agent,
  prompt,
  cwd,
  resumeId = null,
  mode,
  readOnly = false,
  model = '',
  effort = '',
  plan = false,
  images = [],
  signal,
  timeoutMs = 15 * 60_000,
  onDelta = () => {},
  onTool = () => {},
  onSession = () => {},
  onProgress = () => {},
}) {
  return new Promise((resolveRun, rejectRun) => {
    if (signal?.aborted) return rejectRun(new Error('Agent turn aborted by user.'));
    let target;
    try {
      target = resolveSpawnTarget(agent?.binaryPath || 'codex');
    } catch (err) {
      return rejectRun(err);
    }
    const child = spawn(target.command, [...target.prefixArgs, ...codexArgs({ cwd, sandbox: codexSandbox(mode, readOnly, plan), resumeId, model, effort, images })], {
      cwd,
      env: target.envPatch ? { ...process.env, ...target.envPatch } : process.env,
      shell: false,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.on('error', () => {});
    child.stdin.end(plan ? `${PLAN_INSTRUCTIONS}

${prompt}` : prompt, 'utf8');
    const todos = createTodoTracker();

    let sessionId = resumeId;
    let text = '';
    let usage = null;
    let failure = null;
    let buf = '';
    let bytes = 0;
    let stderr = '';
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) rejectRun(err);
      else resolveRun(value);
    };
    const onAbort = () => {
      killProcessTree(child);
      finish(new Error('Agent turn aborted by user.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(new Error(`Codex timed out after ${Math.round(timeoutMs / 60000)} min.`));
    }, timeoutMs);

    const consume = (line) => {
      if (!line.trim()) return;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      const out = mapCodexEvent(ev);
      if (out.sessionId && out.sessionId !== sessionId) {
        sessionId = out.sessionId;
        onSession(sessionId);
      }
      if (out.text) {
        const chunk = text ? `\n\n${out.text}` : out.text;
        text += chunk;
        onDelta(chunk);
      }
      if (out.tool) onTool(out.tool);
      if (out.todos) onProgress({ todos: todos.fromCodex(out.todos) });
      if (out.usage) usage = out.usage;
      if (out.error) failure = out.error;
    };

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      bytes += Buffer.byteLength(chunk, 'utf8');
      if (bytes > MAX_STDOUT_BYTES) {
        killProcessTree(child);
        return finish(new Error('Codex exceeded the output limit.'));
      }
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      lines.forEach(consume);
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 8000) stderr += chunk;
    });
    child.on('error', (err) => finish(err));
    child.on('close', (code) => {
      consume(buf);
      if (signal?.aborted) return finish(new Error('Agent turn aborted by user.'));
      const limit = failure ? codexLimitFromMessage(failure) : null;
      if (limit && !text) {
        const info = { ...limit, kind: 'codex', provider: 'codex' };
        onProgress({ rateLimit: { status: 'rejected', ...info } });
        return finish(new RateLimitError(failure, info));
      }
      if (failure && !text) return finish(new Error(failure));
      if (code !== 0 && !text) return finish(new Error(`Codex exited with code ${code}: ${stderr.trim().slice(-400)}`));
      finish(null, { text: text.trim(), sessionId, usage });
    });
  });
}
