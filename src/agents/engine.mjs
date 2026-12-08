/**
 * Agent engine: one entry point for every turn.
 *
 *   claude / codex  -> long-lived coding sessions (workspace, tools, resume, permission modes)
 *   everything else -> one-shot chat via providers/runner.mjs
 *
 * Session providers keep their own context, so on a resumed turn we only send what the agent has not
 * seen yet (new human / teammate messages since its last reply) instead of the whole transcript.
 */
import { runProviderTurn } from '../providers/runner.mjs';
import { runClaudeSession } from './claude-session.mjs';
import { runCodexSession } from './codex-session.mjs';
import { recentImages, renderMessage } from './message-parts.mjs';
import { PLAN_INSTRUCTIONS } from './plan-mode.mjs';
import { runSimSession } from './sim-session.mjs';

export const SESSION_PROVIDERS = new Set(['claude', 'codex']);
/** Agents that can be given a project folder: real coding sessions, plus Sim-Coder's free demo session. */
export const FOLDER_PROVIDERS = new Set([...SESSION_PROVIDERS, 'simulator']);

const providerOf = (agentOrProvider) => (typeof agentOrProvider === 'string' ? agentOrProvider : agentOrProvider?.provider);

export function supportsSessions(agentOrProvider) {
  return SESSION_PROVIDERS.has(providerOf(agentOrProvider));
}

export function canWorkInFolder(agentOrProvider) {
  return FOLDER_PROVIDERS.has(providerOf(agentOrProvider));
}

/** A typed slash command / skill ("/review src") goes to Claude as is, so Claude Code expands it itself. */
const SLASH_RE = /^\/[\w:.-]+(\s|$)/;

/**
 * Builds the prompt for a session turn.
 * @param {Array<{role: string, name?: string, content: string}>} messages chronological transcript
 * @param {boolean} resumed whether the provider already holds earlier context
 */
export function sessionPrompt(messages, { resumed, systemPrompt = '' } = {}) {
  let slice = messages;
  if (resumed) {
    const lastOwn = messages.map((m) => m.role).lastIndexOf('assistant');
    slice = messages.slice(lastOwn + 1);
  } else {
    slice = messages.slice(-16);
  }
  const multiSpeaker = new Set(slice.filter((m) => m.role !== 'assistant').map((m) => m.name)).size > 1 || !resumed;
  const body = slice
    .map((m) => ({ name: m.name, text: renderMessage(m, 'paths') }))
    .filter((m) => m.text)
    .map((m) => (multiSpeaker && m.name ? `[${m.name}]\n${m.text}` : m.text))
    .join('\n\n');
  return systemPrompt && !resumed ? `${systemPrompt}\n\n${body}` : body;
}

/**
 * @param {{
 *   agent: object, messages: Array, systemPrompt?: string, signal?: AbortSignal,
 *   onDelta?: Function, onTool?: Function, onSession?: Function, onProgress?: Function, authorize?: Function,
 *   plan?: boolean,
 *   workspace?: { cwd: string, mode?: string, resumeId?: string|null, readOnly?: boolean,
 *                 model?: string, effort?: string, fallbackModel?: string,
 *                 journal?: { before: (toolId: string, path: string) => boolean, after: (toolId: string) => boolean } } | null,
 * }} args
 * @returns {Promise<{ text: string, sessionId?: string|null, usage?: object|null }>}
 */
export async function runAgentTurn({ agent, messages, systemPrompt = '', signal, onDelta, onTool, onSession, onProgress, authorize, plan = false, workspace = null }) {
  if (agent?.provider === 'simulator' && workspace?.cwd) {
    return runSimSession({ agent, messages, cwd: workspace.cwd, plan, signal, onDelta, onTool, onProgress, journal: workspace.journal || null });
  }
  if (supportsSessions(agent) && workspace?.cwd) {
    const resumed = Boolean(workspace.resumeId);
    const common = {
      agent,
      cwd: workspace.cwd,
      resumeId: workspace.resumeId || null,
      mode: workspace.mode,
      readOnly: Boolean(workspace.readOnly),
      signal,
      onDelta,
      onTool,
      onSession,
      onProgress,
      plan,
      model: workspace.model || '',
      effort: workspace.effort || '',
    };
    if (agent.provider === 'claude') {
      const last = messages[messages.length - 1];
      const prompt = last?.role === 'user' && SLASH_RE.test(last.content || '') ? renderMessage(last, 'paths') : sessionPrompt(messages, { resumed });
      return runClaudeSession({ ...common, prompt, systemPrompt, authorize, fallbackModel: workspace.fallbackModel || '', journal: workspace.journal || null });
    }
    return runCodexSession({ ...common, prompt: sessionPrompt(messages, { resumed, systemPrompt }), images: recentImages(messages) });
  }
  const text = await runProviderTurn({
    agent,
    messages,
    systemPrompt: plan ? [systemPrompt, PLAN_INSTRUCTIONS].filter(Boolean).join('\n\n') : systemPrompt,
    onDelta,
    signal,
    ...(workspace?.cwd ? { cwd: workspace.cwd } : {}),
  });
  return { text, sessionId: null, usage: null };
}
