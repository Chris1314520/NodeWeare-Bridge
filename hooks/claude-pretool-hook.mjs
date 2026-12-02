#!/usr/bin/env node
/**
 * Drop-in Claude Code `PreToolUse` Hook for NodeWeare Bridge.
 *
 * Reads Claude Code hook payload from stdin:
 *   { "tool_name": "Bash", "tool_input": { "command": "git push --force ..." }, ... }
 *
 * Behavior:
 * - Classifies risk deterministically via src/risk.mjs.
 * - Intercepts HIGH/CRITICAL commands always, or MEDIUM+ commands when Away Guard is enabled.
 * - Sends an E2EE Risk Card to the paired mobile PWA and blocks until human Approve/Reject.
 * - Returns official Claude Code hook JSON (`permissionDecision: "allow" | "deny"`).
 * - Fail-open by default when bridge relay is offline (falls back to normal Claude terminal prompt)
 *   unless NWB_STRICT=1 is set in env.
 */
import { classifyRisk, isHigherOrEqualRisk } from '../src/risk.mjs';
import { loadOrCreateProfile, getLedgerPath } from '../src/config.mjs';
import { BridgeClient } from '../src/bridge-client.mjs';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8').trim();
}

function extractInspectionFields(hookInput) {
  const toolName = String(hookInput?.tool_name || 'UnknownTool');
  const input = hookInput?.tool_input || {};
  const command =
    typeof input.command === 'string'
      ? input.command
      : typeof input.cmd === 'string'
        ? input.cmd
        : '';
  const files = [];
  for (const key of ['file_path', 'path', 'target_file']) {
    if (typeof input[key] === 'string') files.push(input[key]);
  }
  const summary =
    typeof input.description === 'string'
      ? input.description
      : `Claude Code requested tool "${toolName}"`;
  return { toolName, command, files, summary, rawInput: input };
}

function emitHookDecision(decision, reason) {
  const payload = {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  };
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

export async function evaluateHookInput(
  hookInput,
  { relayWsUrl = null, roomId = null, keyB64 = null, awayMode = null, timeoutMs = 180_000 } = {},
) {
  const { toolName, command, files, summary, rawInput } = extractInspectionFields(hookInput);
  const risk = classifyRisk({ command, action: `${toolName}: ${summary}`, files });

  const minLevel = process.env.NWB_HOOK_MIN_RISK || 'HIGH';
  const profile = roomId && keyB64 ? { roomId, keyB64, relayWsUrl, awayMode: false } : loadOrCreateProfile();
  const isAway = awayMode !== null ? Boolean(awayMode) : Boolean(profile.awayMode);
  const effectiveThreshold = isAway ? 'MEDIUM' : minLevel;

  // Sub-millisecond local fast-path: safe edits/commands never open SQLite or WebSocket
  // and consume zero cloud relay credits.
  if (!isHigherOrEqualRisk(risk.level, effectiveThreshold)) {
    return { intercepted: false, decision: 'passthrough', risk };
  }

  const targetRelay = relayWsUrl || process.env.NWB_RELAY_URL || profile.relayWsUrl;
  const client = new BridgeClient({
    relayWsUrl: targetRelay,
    roomId: profile.roomId,
    keyB64: profile.keyB64,
    agentId: process.env.NWB_AGENT_ID || 'claude-code-hook',
    agentName: process.env.NWB_AGENT_NAME || 'Claude Code (Hook)',
    tool: 'claude-code',
    capabilities: ['approval.gate'],
    dbPath: getLedgerPath('claude-hook'),
    autoReconnect: false,
    notifyUrl: profile.notifyUrl || process.env.NWB_NOTIFY_URL || '',
  });

  try {
    await client.connect();
    const decision = await client.requestApproval({
      title: `[Claude Code · ${toolName}] ${risk.level} action requires approval`,
      summary,
      command: command || JSON.stringify(rawInput).slice(0, 800),
      files,
      requestedRisk: risk.level,
      timeoutMs,
      wait: true,
    });

    if (decision.state === 'approved') {
      const note = decision.decisionNote ? ` Operator note: ${decision.decisionNote}` : '';
      return {
        intercepted: true,
        decision: 'allow',
        reason: `Approved via NodeWeare Mobile Guard.${note}`,
        item: decision,
      };
    }

    const note = decision.decisionNote || 'Rejected by operator on mobile device.';
    return {
      intercepted: true,
      decision: 'deny',
      reason: `Blocked by NodeWeare Mobile Guard: ${note}`,
      item: decision,
    };
  } finally {
    await client.close();
  }
}

async function main() {
  const raw = await readStdin();
  if (!raw) process.exit(0);

  let hookInput;
  try {
    hookInput = JSON.parse(raw);
  } catch {
    process.exit(0);
  }

  try {
    const result = await evaluateHookInput(hookInput);
    if (result.intercepted) {
      emitHookDecision(result.decision, result.reason);
    }
    process.exit(0);
  } catch (err) {
    if (process.env.NWB_STRICT === '1') {
      emitHookDecision('deny', `NodeWeare strict mode: relay unreachable (${err?.message || err})`);
      process.exit(0);
    }
    // Fail-open to Claude Code's native local prompt when bridge relay isn't running
    process.stderr.write(`[nodeweare-hook] relay offline, falling back to local prompt: ${err?.message}\n`);
    process.exit(0);
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('claude-pretool-hook.mjs')) {
  main();
}
