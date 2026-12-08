/** Small agent helpers shared by the Agents page, profile cards, dialogs and the composer. */
import type { AgentInfo } from '../types';

export const SESSION_PROVIDERS = new Set(['claude', 'codex']);

/** Claude model ids offered in pickers; anything else can be typed in. */
export const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'];

export function providerLabel(provider: string) {
  return (
    { claude: 'Claude Code', codex: 'Codex', 'openai-compat': 'API', simulator: 'Demo', ollama: 'Ollama', gemini: 'Gemini', pi: 'Pi', opencode: 'OpenCode', cursor: 'Cursor' }[provider] ||
    provider
  );
}

/** Installed local agents a role can run on (never another role). */
export function engineChoices(agents: AgentInfo[]) {
  return agents.filter((a) => a.origin === 'local' && !a.persona && a.installed && a.authStatus !== 'not_installed' && a.authStatus !== 'unsupported');
}

/** Can this agent work inside a folder rather than only chat? Real coding sessions, plus Sim-Coder's free demo session (it never touches files). */
export const FOLDER_PROVIDERS = new Set([...SESSION_PROVIDERS, 'simulator']);
export const canWorkInFolder = (agent: Pick<AgentInfo, 'provider' | 'origin'>) => agent.origin === 'local' && FOLDER_PROVIDERS.has(agent.provider);
