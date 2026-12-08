/**
 * Tool-call policy for coding-agent sessions (T3 Code-style permission modes + NodeWeare's redline).
 *
 *   supervised : every edit and every command waits for a human
 *   edits      : edits run; commands wait unless they are clearly harmless (LOW risk)
 *   full       : everything runs, except the redline
 *
 * The redline is mode-independent: a HIGH/CRITICAL action ALWAYS waits for a human.
 * Remote callers (other PCs / phones sharing one room key) get `readOnly` sessions confined to the
 * workspace: read tools only, paths must stay inside the working directory, no shell, no network.
 */
import { isAbsolute, relative, resolve } from 'node:path';
import { classifyRisk } from '../risk.mjs';

export const PERMISSION_MODES = ['supervised', 'edits', 'full'];
export const DEFAULT_PERMISSION_MODE = 'edits';

// Bookkeeping and sub-agent launchers count as reads: a sub-agent's own tool calls pass this policy too.
const READ_TOOLS = new Set([
  'Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'TodoWrite', 'TodoRead', 'ExitPlanMode', 'EnterPlanMode',
  'Task', 'Agent', 'TaskOutput', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'Skill',
]);
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const NETWORK_TOOLS = new Set(['WebFetch', 'WebSearch']);

export function normalizeMode(mode) {
  return PERMISSION_MODES.includes(mode) ? mode : DEFAULT_PERMISSION_MODE;
}

/** Classifies a tool by what it can do to the machine. */
export function toolKind(toolName) {
  if (READ_TOOLS.has(toolName)) return 'read';
  if (EDIT_TOOLS.has(toolName)) return 'edit';
  if (NETWORK_TOOLS.has(toolName)) return 'network';
  return 'exec'; // Bash, PowerShell, MCP tools and anything unknown: treat as able to act
}

/** One-line human summary of a tool call (shown on tool chips and approval cards). */
export function summarizeTool(toolName, input = {}, cwd = null) {
  const pick = (...keys) => keys.map((k) => input?.[k]).find((v) => typeof v === 'string' && v.trim());
  let text = pick('command', 'file_path', 'notebook_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt') || '';
  // Paths inside the task folder read better relative to it.
  if (cwd && !input?.command && typeof text === 'string' && isAbsolute(text) && isInside(cwd, text)) {
    text = relative(resolve(cwd), resolve(text)) || '.';
  }
  return String(text).replace(/\s+/g, ' ').trim().slice(0, 400);
}

/** Human labels for why a tool call needs a person (shown on the redline card). */
export const REASON_LABELS = {
  supervised: { label: 'Supervised mode: every edit and command is confirmed', labelZh: '逐步确认模式：每次改文件、跑命令都需要你确认' },
  command: { label: 'Command with side effects', labelZh: '可能有副作用的命令' },
};

/** Paths a tool call touches, for workspace confinement. */
function touchedPaths(input = {}) {
  return ['file_path', 'notebook_path', 'path'].map((k) => input?.[k]).filter((v) => typeof v === 'string' && v);
}

export function isInside(root, target) {
  if (!root) return false;
  const abs = isAbsolute(target) ? resolve(target) : resolve(root, target);
  const rel = relative(resolve(root), abs);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * @returns {{ action: 'allow' | 'deny' | 'approve', reason: string, risk: object, summary: string, kind: string }}
 */
export function decideToolCall({ toolName, input = {}, mode = DEFAULT_PERMISSION_MODE, readOnly = false, cwd = null, plan = false }) {
  const kind = toolKind(toolName);
  const summary = summarizeTool(toolName, input, cwd);
  const risk = classifyRisk({ command: summary, action: `${toolName} ${summary}`, files: touchedPaths(input) });
  const verdict = (action, reason) => ({ action, reason, risk, summary, kind });

  if (readOnly) {
    if (kind !== 'read') return verdict('deny', 'Remote sessions are read-only on this computer.');
    if (touchedPaths(input).some((p) => !isInside(cwd, p))) return verdict('deny', 'Remote sessions cannot read outside the shared folder.');
    if (risk.requiresApprovalByDefault) return verdict('deny', 'Remote sessions cannot touch secrets.');
    return verdict('allow', 'read-only');
  }

  // Plan mode changes nothing: edits are refused, and only harmless commands may run.
  if (plan) {
    if (kind === 'edit') return verdict('deny', 'Plan mode: describe this change in the plan instead of making it.');
    if (kind === 'exec' && risk.level !== 'LOW') return verdict('deny', 'Plan mode: only read-only commands may run while planning.');
    if (risk.requiresApprovalByDefault) return verdict('approve', `${risk.level} risk`);
    return verdict('allow', 'plan mode');
  }

  if (risk.requiresApprovalByDefault) return verdict('approve', `${risk.level} risk`);
  if (kind === 'read') return verdict('allow', 'read');

  switch (normalizeMode(mode)) {
    case 'supervised':
      return verdict('approve', 'supervised');
    case 'edits':
      if (kind === 'edit') return verdict('allow', 'edits auto-accepted');
      return risk.level === 'LOW' ? verdict('allow', 'low-risk command') : verdict('approve', 'command');
    default:
      return verdict('allow', 'full access');
  }
}
