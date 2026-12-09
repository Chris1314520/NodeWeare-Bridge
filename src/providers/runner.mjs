/**
 * Unified Streaming Provider Turn Executor.
 * Incorporates Windows process-tree killing (`taskkill /PID /T /F`), 1 MiB output caps,
 * and EPIPE guards (pattern studied from OpenMausBot/server/group-exec.ts).
 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, extname, resolve } from 'node:path';
import { renderMessage } from '../agents/message-parts.mjs';
import { loadCustomProviders } from './scanner.mjs';

const MAX_OUTPUT_BYTES = 1024 * 1024;
const HTTP_TIMEOUT_MS = 300_000;
const NPM_SHIM_TARGET_RE = /"%~?dp0%\\([^"]+)"\s*%\*/i;
const DEFAULT_CLI_CWD = () => (process.versions?.electron ? os.homedir() : process.cwd());

function buildHttpSignal(signal, timeoutMs = HTTP_TIMEOUT_MS) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/**
 * Resolves a CLI path into something `spawn(..., { shell: false })` can actually execute.
 *
 * On Windows `where claude` returns the extension-less npm shell shim first (ENOENT), and `.cmd`
 * shims throw EINVAL since Node's CVE-2024-27980 fix. Instead of routing user prompts through
 * cmd.exe (injection-prone), we read the npm shim and spawn its real target directly:
 * a native `.exe`, or `node <script.js>`.
 */
export function resolveSpawnTarget(binaryPath) {
  if (process.platform !== 'win32' || !binaryPath) return { command: binaryPath, prefixArgs: [] };
  const ext = extname(binaryPath).toLowerCase();
  if (ext === '.exe') return { command: binaryPath, prefixArgs: [] };
  if (ext === '.ps1') {
    return { command: 'powershell.exe', prefixArgs: ['-NoProfile', '-File', binaryPath] };
  }

  const shim = ext === '.cmd' ? binaryPath : `${binaryPath}.cmd`;
  if (existsSync(shim)) {
    const match = readFileSync(shim, 'utf8').match(NPM_SHIM_TARGET_RE);
    if (match) {
      const target = resolve(dirname(shim), match[1]);
      if (existsSync(target)) {
        if (/\.(c|m)?js$/i.test(target)) {
          // Inside Electron (NodeWeare.exe), process.execPath is Electron — without ELECTRON_RUN_AS_NODE=1
          // spawning it launches a second GUI window that immediately exits on single-instance lock!
          return process.versions?.electron
            ? { command: process.execPath, prefixArgs: [target], envPatch: { ELECTRON_RUN_AS_NODE: '1' } }
            : { command: process.execPath, prefixArgs: [target] };
        }
        return { command: target, prefixArgs: [] };
      }
    }
  }
  for (const candidate of [`${binaryPath}.exe`, binaryPath]) {
    if (existsSync(candidate) && extname(candidate)) return { command: candidate, prefixArgs: [] };
  }
  throw new Error(`Cannot launch "${binaryPath}" on Windows (unrecognized npm shim).`);
}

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

/**
 * Runs an agent CLI and streams stdout. When `stdinText` is given the prompt is piped through stdin,
 * which avoids the ~32 KiB Windows command-line limit and any argv quoting issues.
 */
function runStreamingCli(
  command,
  args,
  { cwd = DEFAULT_CLI_CWD(), timeoutMs = 300_000, onDelta = () => {}, signal, stdinText = null } = {},
) {
  return new Promise((resolveRun, rejectRun) => {
    if (signal?.aborted) return rejectRun(new Error('Agent turn aborted by user.'));
    let target;
    try {
      target = resolveSpawnTarget(command);
    } catch (err) {
      return rejectRun(err);
    }
    const child = spawn(target.command, [...target.prefixArgs, ...args], {
      cwd,
      env: target.envPatch ? { ...process.env, ...target.envPatch } : process.env,
      shell: false,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: [stdinText === null ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    if (stdinText !== null) {
      child.stdin.on('error', () => {}); // EPIPE when the CLI exits early
      child.stdin.end(stdinText, 'utf8');
    }

    let stdout = '';
    let stdoutBytes = 0;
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
      if (settled) return;
      stdoutBytes += Buffer.byteLength(chunk, 'utf8');
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        killProcessTree(child);
        return finish(new Error('Agent CLI exceeded 1 MiB output limit.'));
      }
      stdout += chunk;
      onDelta(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 16_384) stderr += chunk.slice(0, 16_384 - stderr.length);
    });
    child.on('error', (err) => finish(err));
    child.on('close', (code, signalName) => {
      if (code === 0) {
        finish(null, stdout.trim() || '(No output)');
      } else {
        finish(new Error(`${command} exited with ${signalName ? `signal ${signalName}` : `code ${code}`}: ${stderr.trim().slice(0, 400)}`));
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
    signal: buildHttpSignal(signal),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Provider HTTP ${res.status}: ${errText.slice(0, 240)}`);
  }

  // Handle non-streaming JSON fallback gracefully
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const json = await res.json();
    const full = String(json?.choices?.[0]?.message?.content || '').slice(0, MAX_OUTPUT_BYTES);
    if (full) onDelta(full);
    return full;
  }

  let fullText = '';
  let totalBytes = 0;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  const consumeLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const dataStr = trimmed.slice(5).trim();
    if (dataStr === '[DONE]') return;
    try {
      const parsed = JSON.parse(dataStr);
      const delta = parsed?.choices?.[0]?.delta?.content || '';
      if (delta) {
        totalBytes += Buffer.byteLength(delta, 'utf8');
        if (totalBytes > MAX_OUTPUT_BYTES) throw new Error('Provider exceeded 1 MiB output limit.');
        fullText += delta;
        onDelta(delta);
      }
    } catch (err) {
      if (err?.message?.includes('output limit')) throw err;
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) consumeLine(line);
    }
    buf += decoder.decode();
    if (buf.trim()) consumeLine(buf);
  } finally {
    await reader.cancel().catch(() => {});
  }
  return fullText.trim();
}

async function runOllamaTurn({ model, messages, systemPrompt, onDelta, signal }) {
  const payloadMessages = [];
  if (systemPrompt) payloadMessages.push({ role: 'system', content: systemPrompt });
  for (const m of messages.slice(-20)) {
    payloadMessages.push({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.name && m.role !== 'assistant' ? `[${m.name}]: ${m.content}` : m.content,
    });
  }
  const ollamaBase = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const ollamaUrl = ollamaBase.startsWith('http') ? `${ollamaBase}/api/chat` : `http://${ollamaBase}/api/chat`;
  const res = await fetch(ollamaUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: payloadMessages, stream: true }),
    signal: buildHttpSignal(signal),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);

  let full = '';
  let totalBytes = 0;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const consumeLine = (line) => {
    if (!line.trim()) return;
    try {
      const chunk = JSON.parse(line);
      const delta = chunk?.message?.content || '';
      if (delta) {
        totalBytes += Buffer.byteLength(delta, 'utf8');
        if (totalBytes > MAX_OUTPUT_BYTES) throw new Error('Ollama exceeded 1 MiB output limit.');
        full += delta;
        onDelta(delta);
      }
    } catch (err) {
      if (err?.message?.includes('output limit')) throw err;
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) consumeLine(line);
    }
    buf += decoder.decode();
    if (buf.trim()) consumeLine(buf);
  } finally {
    await reader.cancel().catch(() => {});
  }
  return full.trim();
}

async function runSimulatorTurn({ agent, messages, systemPrompt, onDelta, signal }) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const isCoordinator = systemPrompt?.includes('TEAM COORDINATOR');
  const roundtable = systemPrompt?.match(/ROUNDTABLE discussion, round (\d) of (\d)/);
  let reply;

  if (systemPrompt?.includes('PLAN MODE')) {
    reply = `[Simulated · ${agent.name}] 方案（演示）：\n\n1. 先弄清「${lastUser.slice(0, 40)}」要什么。\n2. 分两步做，每步做完给你看。\n\n要你决定：先做哪一步？`;
  } else if (systemPrompt?.includes('NODEWEARE DISPATCHER')) {
    // Demo dispatcher: whoever the message names, otherwise the first member that isn't the dispatcher.
    const self = systemPrompt.match(/you are @([^\s,]+)/)?.[1] || '';
    const roster = [...systemPrompt.matchAll(/^- @([^\s]+) — (.*)$/gm)].map((m) => ({ handle: m[1], about: m[2].toLowerCase() }));
    const text = lastUser.toLowerCase();
    const named = roster.find((r) => text.includes(r.handle.toLowerCase()) || text.includes(r.about.split(';')[0]));
    const pick = named || roster.find((r) => r.handle !== self) || roster[0];
    reply = pick ? `@${pick.handle} - 模拟判断：这个问题交给它` : '';
  } else if (roundtable && Number(roundtable[1]) >= 3) {
    reply = 'PASS';
  } else if (roundtable && Number(roundtable[1]) === 2) {
    reply = `[Simulated · ${agent.name}] 第 2 轮：同意前面的看法，补充一点——先做最小可用版本再迭代。`;
  } else if (isCoordinator && systemPrompt.includes('Available teammates:')) {
    const afterRoster = systemPrompt.split('Available teammates:')[1] || '';
    const match = afterRoster.match(/@([a-zA-Z0-9\u4e00-\u9fa5_-]+)/);
    const peerMention = match ? `@${match[1]}` : '';
    reply = peerMention
      ? `[Simulated Coordinator · ${agent.name}] 已收到目标「${lastUser.slice(0, 60)}」。拆解任务并委派给 ${peerMention} 执行检查与验证。`
      : `[Simulated · ${agent.name}] 已收到：${lastUser.slice(0, 120)}`;
  } else {
    reply = /[\u3400-\u9fff]/.test(lastUser)
      ? `[Simulated · ${agent.name}] 已在 ${agent.hostName || '本机'} 收到任务：「${lastUser.slice(0, 120)}」。本地测试链路通畅（接入真实 Claude/Codex/API 后此处将输出真实流式结果）。`
      : `[Simulated · ${agent.name}] Got the task on ${agent.hostName || 'this computer'}: "${lastUser.slice(0, 120)}". The local test path works; with a real Claude / Codex / API agent the real streamed answer appears here.`;
  }

  for (const part of reply.match(/.{1,12}/gs) || [reply]) {
    if (signal?.aborted) throw new Error('Agent turn aborted by user.');
    onDelta(part);
    await new Promise((r) => setTimeout(r, 15));
  }
  return reply;
}

export async function runProviderTurn({ agent, messages: rawMessages, systemPrompt = '', cwd = DEFAULT_CLI_CWD(), onDelta = () => {}, signal }) {
  if (!agent) throw new Error('Agent definition is required.');
  // Chat-only agents read attachments and @files pasted into the text (small text files) or named.
  const messages = rawMessages.map((m) => (m.attachments?.length || m.refs?.length ? { ...m, content: renderMessage(m, 'inline') } : m));

  switch (agent.provider) {
    case 'simulator':
      return runSimulatorTurn({ agent, messages, systemPrompt, onDelta, signal });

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

    // Prompts go through stdin for CLIs that support it (no argv length / quoting limits).
    case 'claude': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'claude', ['-p', '--output-format', 'text'], {
        cwd,
        onDelta,
        signal,
        stdinText: prompt,
      });
    }

    case 'codex': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'codex', ['exec', '-'], { cwd, onDelta, signal, stdinText: prompt });
    }

    case 'gemini': {
      const prompt = buildCliPrompt(messages, systemPrompt);
      return runStreamingCli(agent.binaryPath || 'gemini', [], { cwd, onDelta, signal, stdinText: prompt });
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
    spawn('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k', loginCommand], { detached: true, stdio: 'ignore' }).unref();
    return { launched: true, command: loginCommand };
  }
  return { launched: false, command: loginCommand, hint: `Run "${loginCommand}" in your terminal.` };
}
