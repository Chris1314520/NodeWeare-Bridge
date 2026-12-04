/**
 * Unified Streaming Provider Turn Executor.
 * Incorporates Windows process-tree killing (`taskkill /PID /T /F`), 1 MiB output caps,
 * and EPIPE guards (pattern studied from OpenMausBot/server/group-exec.ts).
 */
import { execFile, spawn } from 'node:child_process';
import { loadCustomProviders } from './scanner.mjs';

const MAX_OUTPUT_BYTES = 1024 * 1024;

export function killProcessTree(child) {
  if (!child || !child.pid) return;
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

function buildCliPrompt(messages, systemPrompt) {
  const parts = [];
  if (systemPrompt) parts.push(`[System]\n${systemPrompt}`);
  for (const m of messages.slice(-12)) {
    const label = m.role === 'assistant' ? m.name || 'Assistant' : m.name || 'User';
    parts.push(`[${label}]\n${m.content}`);
  }
  return parts.join('\n\n');
}

function runStreamingCli(command, args, { cwd = process.cwd(), timeoutMs = 120_000, onDelta = () => {}, signal } = {}) {
  return new Promise((resolveRun, rejectRun) => {
    const isWinPs1 = process.platform === 'win32' && command.toLowerCase().endsWith('.ps1');
    const spawnCmd = isWinPs1 ? 'powershell.exe' : command;
    const spawnArgs = isWinPs1 ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', command, ...args] : args;
    const child = spawn(spawnCmd, spawnArgs, {
      cwd,
      shell: false,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (err, text) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) rejectRun(err);
      else resolveRun(text);
    };

    const onAbort = () => {
      killProcessTree(child);
      finish(new Error('Agent turn aborted by user.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(new Error(`Agent CLI timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (stdout.length + chunk.length > MAX_OUTPUT_BYTES) {
        killProcessTree(child);
        return finish(new Error('Agent CLI exceeded 1 MiB output limit.'));
      }
      stdout += chunk;
      onDelta(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 16_384) stderr += chunk;
    });
    child.on('error', (err) => finish(err));
    child.on('close', (code) => {
      if (code === 0 || stdout.trim().length > 0) {
        finish(null, stdout.trim() || '(No output)');
      } else {
        finish(new Error(`${command} exited with code ${code}: ${stderr.trim().slice(0, 400)}`));
      }
    });
  });
}

async function runOpenAiCompatTurn({ baseUrl, apiKey, model, messages, systemPrompt, onDelta, signal }) {
  const payloadMessages = [];
  if (systemPrompt) payloadMessages.push({ role: 'system', content: systemPrompt });
  for (const m of messages.slice(-20)) {
    payloadMessages.push({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.name && m.role !== 'assistant' ? `[${m.name}]: ${m.content}` : m.content,
    });
  }

  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({ model, messages: payloadMessages, stream: true }),
    signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Provider HTTP ${res.status}: ${errText.slice(0, 240)}`);
  }

  // Handle non-streaming JSON fallback gracefully
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const json = await res.json();
    const full = json?.choices?.[0]?.message?.content || '';
    if (full) onDelta(full);
    return full;
  }

  let fullText = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(dataStr);
        const delta = parsed?.choices?.[0]?.delta?.content || '';
        if (delta) {
          fullText += delta;
          onDelta(delta);
        }
      } catch {
        // ignore keepalive comments
      }
    }
  }
  return fullText.trim();
}

async function runOllamaTurn({ model, messages, systemPrompt, onDelta, signal }) {
  const payloadMessages = [];
  if (systemPrompt) payloadMessages.push({ role: 'system', content: systemPrompt });
  for (const m of messages.slice(-20)) {
    payloadMessages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
  }
  const res = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: payloadMessages, stream: true }),
    signal,
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);

  let full = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const chunk = JSON.parse(line);
        const delta = chunk?.message?.content || '';
        if (delta) {
          full += delta;
          onDelta(delta);
        }
      } catch {
        // ignore
      }
    }
  }
  return full.trim();
}

async function runSimulatorTurn({ agent, messages, systemPrompt, onDelta }) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const isCoordinator = systemPrompt?.includes('TEAM COORDINATOR');
  let reply;

  if (isCoordinator && systemPrompt.includes('Available teammates:')) {
    const afterRoster = systemPrompt.split('Available teammates:')[1] || '';
    const match = afterRoster.match(/@([a-zA-Z0-9\u4e00-\u9fa5_-]+)/);
    const peerMention = match ? `@${match[1]}` : '';
    reply = peerMention
      ? `[Simulated Coordinator · ${agent.name}] 已收到目标「${lastUser.slice(0, 60)}」。拆解任务并委派给 ${peerMention} 执行检查与验证。`
      : `[Simulated · ${agent.name}] 已收到：${lastUser.slice(0, 120)}`;
  } else {
    reply = `[Simulated · ${agent.name}] 已在 ${agent.hostName || '本机'} 收到任务：「${lastUser.slice(0, 120)}」。本地测试链路通畅（接入真实 Claude/Codex/API 后此处将输出真实流式结果）。`;
  }

  for (const part of reply.match(/.{1,12}/g) || [reply]) {
    onDelta(part);
    await new Promise((r) => setTimeout(r, 15));
  }
  return reply;
}

export async function runProviderTurn({ agent, messages, systemPrompt = '', cwd = process.cwd(), onDelta = () => {}, signal }) {
  if (!agent) throw new Error('Agent definition is required.');

  switch (agent.provider) {
    case 'simulator':
      return runSimulatorTurn({ agent, messages, systemPrompt, onDelta });

    case 'openai-compat': {
      const stored = loadCustomProviders().find((p) => p.id === agent.id);
      if (!stored) throw new Error(`Custom provider "${agent.id}" not found in providers.json.`);
      return runOpenAiCompatTurn({
        baseUrl: stored.baseUrl,
        apiKey: stored.apiKey,
        model: stored.model,
        messages,
        systemPrompt,
        onDelta,
        signal,
      });
    }

    case 'ollama':
      if (!agent.model) throw new Error('No Ollama model downloaded. Run `ollama pull qwen2.5-coder` first.');
      return runOllamaTurn({ model: agent.model, messages, systemPrompt, onDelta, signal });

    case 'claude': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'claude', ['-p', prompt, '--output-format', 'text'], { cwd, onDelta, signal });
    }

    case 'codex': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'codex', ['exec', prompt], { cwd, onDelta, signal });
    }

    case 'gemini': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'gemini', ['-p', prompt], { cwd, onDelta, signal });
    }

    case 'pi': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'pi', ['-p', prompt], { cwd, onDelta, signal });
    }

    case 'opencode': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'opencode', ['run', prompt], { cwd, onDelta, signal });
    }

    default:
      throw new Error(`Unsupported provider runtime: ${agent.provider}`);
  }
}

/**
 * Opens the provider's native interactive login terminal on Windows/macOS/Linux
 * (Bring-Your-Own-Subscription model, inspired by t3code).
 */
export function launchProviderInteractiveLogin(loginCommand) {
  if (!loginCommand || !/^[a-z0-9 _-]+$/i.test(loginCommand)) {
    throw new Error('Unsafe or empty login command.');
  }
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', 'cmd.exe', '/k', loginCommand], { detached: true, stdio: 'ignore' }).unref();
    return { launched: true, command: loginCommand };
  }
  return { launched: false, command: loginCommand, hint: `Run "${loginCommand}" in your terminal.` };
}
