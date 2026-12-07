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

export const SESSION_PROVIDERS = new Set(['claude', 'codex']);

export function supportsSessions(agentOrProvider) {
  const provider = typeof agentOrProvider === 'string' ? agentOrProvider : agentOrProvider?.provider;
  return SESSION_PROVIDERS.has(provider);
}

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
    .filter((m) => m.content)
    .map((m) => (multiSpeaker && m.name ? `[${m.name}]\n${m.content}` : m.content))
    .join('\n\n');
  return systemPrompt && !resumed ? `${systemPrompt}\n\n${body}` : body;
}

/**
 * @param {{
 *   agent: object, messages: Array, systemPrompt?: string, signal?: AbortSignal,
 *   onDelta?: Function, onTool?: Function, onSession?: Function, authorize?: Function,
 *   workspace?: { cwd: string, mode?: string, resumeId?: string|null, readOnly?: boolean,
 *                 model?: string, effort?: string, fallbackModel?: string } | null,
 * }} args
 * @returns {Promise<{ text: string, sessionId?: string|null, usage?: object|null }>}
 */
export async function runAgentTurn({ agent, messages, systemPrompt = '', signal, onDelta, onTool, onSession, authorize, workspace = null }) {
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
      model: workspace.model || '',
      effort: workspace.effort || '',
    };
    if (agent.provider === 'claude') {
      return runClaudeSession({ ...common, prompt: sessionPrompt(messages, { resumed }), systemPrompt, authorize, fallbackModel: workspace.fallbackModel || '' });
    }
    return runCodexSession({ ...common, prompt: sessionPrompt(messages, { resumed, systemPrompt }) });
  }
  const text = await runProviderTurn({ agent, messages, systemPrompt, onDelta, signal, ...(workspace?.cwd ? { cwd: workspace.cwd } : {}) });
  return { text, sessionId: null, usage: null };
}
