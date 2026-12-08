/**
 * Terminal panel: one shell per conversation, started in the conversation's folder, on this computer
 * only (never reachable from a phone or a remote PC).
 *
 * It is a line terminal, not a full-screen one: each line the user enters runs in a long-lived
 * PowerShell (Windows) or sh, so `cd`, variables and dev servers persist between lines. Output is
 * streamed as SSE `terminal.output` events and the last ~200 KB is kept for a panel that opens later.
 */
import { spawn } from 'node:child_process';

const MAX_BUFFER = 200_000;
const MAX_TERMINALS = 12;
const LOCALHOST_URL_RE = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d{2,5})?(?:\/[^\s"'<>`)\]]*)?/g;

// eslint-disable-next-line no-control-regex
const stripAnsi = (s) => s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '');

function shellCommand() {
  if (process.platform === 'win32') {
    // `-Command -` runs stdin line by line in one session. Without a console, stdin is decoded with the
    // OEM code page, so every line is sent as ASCII base64 and decoded as UTF-8 inside PowerShell.
    const init = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'";
    return {
      cmd: 'powershell.exe',
      args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-'],
      name: 'PowerShell',
      init,
      encode: (line) => `Invoke-Expression ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(line, 'utf8').toString('base64')}')))`,
    };
  }
  return { cmd: process.env.SHELL || '/bin/sh', args: ['-s'], name: 'sh', init: '', encode: (line) => line };
}

/**
 * @param {{ broadcast: (evt: object) => void }} deps
 */
export function createTerminals({ broadcast }) {
  /** conversationId -> { proc, cwd, buffer, shell, startedAt, urls:Set, exited } */
  const terms = new Map();

  function view(id) {
    const t = terms.get(id);
    if (!t) return { running: false, output: '', shell: shellCommand().name, urls: [] };
    return { running: !t.exited, output: t.buffer, shell: t.shell, cwd: t.cwd, urls: [...t.urls].slice(-8), startedAt: t.startedAt };
  }

  function append(id, t, text) {
    const clean = stripAnsi(text).replace(/\r\n/g, '\n');
    if (!clean) return;
    t.buffer = (t.buffer + clean).slice(-MAX_BUFFER);
    for (const m of clean.matchAll(LOCALHOST_URL_RE)) {
      const url = m[0].replace('0.0.0.0', 'localhost').replace('[::1]', 'localhost').replace(/[.,;:]+$/, '');
      if (!t.urls.has(url)) {
        t.urls.add(url);
        broadcast({ type: 'terminal.url', conversationId: id, url });
      }
    }
    broadcast({ type: 'terminal.output', conversationId: id, data: clean });
  }

  function start(id, cwd) {
    const existing = terms.get(id);
    if (existing && !existing.exited) return view(id);
    if (!existing && terms.size >= MAX_TERMINALS) {
      // Drop the oldest finished terminal; refuse if all are live.
      const dead = [...terms.entries()].find(([, t]) => t.exited);
      if (!dead) throw new Error(`At most ${MAX_TERMINALS} terminals can run at once; close one first.`);
      terms.delete(dead[0]);
    }
    const sh = shellCommand();
    const proc = spawn(sh.cmd, sh.args, { cwd, windowsHide: true, env: { ...process.env, TERM: 'dumb', NO_COLOR: '1', FORCE_COLOR: '0' } });
    const t = { proc, cwd, buffer: existing?.buffer || '', shell: sh.name, encode: sh.encode, startedAt: Date.now(), urls: existing?.urls || new Set(), exited: false };
    terms.set(id, t);
    if (sh.init) proc.stdin.write(`${sh.init}\n`);
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (d) => append(id, t, d));
    proc.stderr.on('data', (d) => append(id, t, d));
    proc.on('error', (err) => {
      append(id, t, `\n[${err.message}]\n`);
      t.exited = true;
      broadcast({ type: 'terminal.exit', conversationId: id, code: null });
    });
    proc.on('exit', (code) => {
      t.exited = true;
      append(id, t, `\n[shell exited${code === null ? '' : ` (${code})`}]\n`);
      broadcast({ type: 'terminal.exit', conversationId: id, code });
    });
    return view(id);
  }

  /** Runs one line in the conversation's shell (starting it if needed). */
  function input(id, cwd, line) {
    const text = String(line ?? '').replace(/\r?\n/g, ' ').slice(0, 4000);
    let t = terms.get(id);
    if (!t || t.exited) {
      start(id, cwd);
      t = terms.get(id);
    }
    append(id, t, `\n> ${text}\n`);
    t.proc.stdin.write(`${t.encode(text)}\n`);
    return view(id);
  }

  /** Ctrl+C: stops what is running by restarting the shell in the same folder (pipes carry no signals on Windows). */
  function interrupt(id) {
    const t = terms.get(id);
    if (!t) return view(id);
    kill(id, { keepBuffer: true });
    append(id, terms.get(id) || t, '\n^C\n');
    return start(id, t.cwd);
  }

  function kill(id, { keepBuffer = false } = {}) {
    const t = terms.get(id);
    if (!t) return false;
    if (!t.exited) {
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/pid', String(t.proc.pid), '/T', '/F'], { windowsHide: true });
        else t.proc.kill('SIGTERM');
      } catch {
        // already gone
      }
      t.exited = true;
    }
    if (!keepBuffer) terms.delete(id);
    return true;
  }

  function clear(id) {
    const t = terms.get(id);
    if (t) t.buffer = '';
    return view(id);
  }

  return {
    view,
    start,
    input,
    interrupt,
    clear,
    kill,
    closeAll() {
      for (const id of [...terms.keys()]) kill(id);
    },
  };
}
