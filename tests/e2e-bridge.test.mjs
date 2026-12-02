import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLocalRelayServer } from '../src/local-relay.mjs';
import { BridgeClient } from '../src/bridge-client.mjs';
import { generateRoomId, generateSecretKey } from '../src/crypto.mjs';
import { generateRedeemCode } from '../src/quota-codes.mjs';
import { evaluateHookInput } from '../hooks/claude-pretool-hook.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const CLI_PATH = resolve(__dirname, '../bin/nw-bridge.mjs');

test('End-to-End E2EE Relay: Mobile Approval, Cross-Agent Handoff, Claude Hook, Redeem API, and MCP stdio', async () => {
  const redeemSecret = 'e2e-test-redeem-secret-123456';
  const relay = createLocalRelayServer({ host: '127.0.0.1', port: 0, redeemSecret });
  const { port } = await relay.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  const relayWsUrl = `ws://127.0.0.1:${port}`;
  const roomId = generateRoomId();
  const keyB64 = generateSecretKey();

  const agentA = new BridgeClient({
    relayWsUrl,
    roomId,
    keyB64,
    agentId: 'codex-laptop',
    agentName: 'Codex Laptop',
    role: 'agent',
    tool: 'codex',
  });
  const agentB = new BridgeClient({
    relayWsUrl,
    roomId,
    keyB64,
    agentId: 'gpu-desktop',
    agentName: 'GPU Desktop',
    role: 'agent',
    tool: 'local-worker',
  });
  const mobile = new BridgeClient({
    relayWsUrl,
    roomId,
    keyB64,
    agentId: 'mobile-phone',
    agentName: 'Mobile PWA',
    role: 'mobile',
    tool: 'pwa',
  });

  try {
    await Promise.all([agentA.connect(), agentB.connect(), mobile.connect()]);
    await new Promise((r) => setTimeout(r, 120));

    // 1) Presence discovery across E2EE room
    const peersFromA = agentA.listPeers({ includeSelf: false }).map((p) => p.agentId);
    assert.ok(peersFromA.includes('gpu-desktop'), 'Agent A should see Agent B');
    assert.ok(peersFromA.includes('mobile-phone'), 'Agent A should see Mobile PWA');

    // 2) Mobile Approval Gate (CRITICAL command -> Rejected with operator guidance)
    mobile.once('approval.request', async (item) => {
      assert.equal(item.riskLevel, 'CRITICAL');
      await mobile.decideApproval(item.id, { approved: false, note: 'Use safe push after tests' });
    });
    const decision = await agentA.requestApproval({
      title: 'Force push release',
      command: 'git push --force origin main',
      timeoutMs: 5000,
    });
    assert.equal(decision.state, 'rejected');
    assert.equal(decision.decisionNote, 'Use safe push after tests');

    // 3) Cross-Agent Handoff (Agent A -> Agent B -> structured result)
    agentB.once('task.submit', async (task) => {
      assert.equal(task.targetPeer, 'gpu-desktop');
      const inbox = agentB.pollInbox({ onlyPending: true });
      assert.equal(inbox.length, 1);
      await agentB.completeTask(task.id, { ok: true, output: 'Benchmark complete: 98.4%' });
    });
    const handoff = await agentA.delegateTask({
      targetPeer: 'gpu-desktop',
      title: 'Run benchmark',
      instructions: 'Evaluate quantized model accuracy',
      timeoutMs: 5000,
    });
    assert.equal(handoff.state, 'completed');
    assert.equal(handoff.result.output, 'Benchmark complete: 98.4%');

    // 4) Claude Code PreToolUse Hook real interception
    mobile.once('approval.request', async (item) => {
      assert.equal(item.riskLevel, 'CRITICAL');
      await mobile.decideApproval(item.id, { approved: false, note: 'Do not wipe dist' });
    });
    const hookDenied = await evaluateHookInput(
      { tool_name: 'Bash', tool_input: { command: 'rm -rf ./dist' } },
      { relayWsUrl, roomId, keyB64, timeoutMs: 5000 },
    );
    assert.equal(hookDenied.intercepted, true);
    assert.equal(hookDenied.decision, 'deny');
    assert.ok(hookDenied.reason.includes('Do not wipe dist'));

    // Safe command passes straight through without bothering mobile
    const hookSafe = await evaluateHookInput(
      { tool_name: 'Bash', tool_input: { command: 'git status' } },
      { relayWsUrl, roomId, keyB64, timeoutMs: 5000 },
    );
    assert.equal(hookSafe.intercepted, false);

    // 5) Redeem API endpoint + double-redemption 409 guard
    const validCode = generateRedeemCode('PACK5K', redeemSecret);
    const r1 = await fetch(`${baseHttp}/api/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId, code: validCode }),
    });
    assert.equal(r1.status, 200);
    const j1 = await r1.json();
    assert.equal(j1.quota.packCredits, 25_000);

    const r2 = await fetch(`${baseHttp}/api/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId, code: validCode }),
    });
    assert.equal(r2.status, 409);

    // 6) Real MCP stdio JSON-RPC 2.0 subprocess test
    const mcpProc = spawn(
      process.execPath,
      [CLI_PATH, 'mcp', '--agent-id', 'mcp-subproc', '--relay', relayWsUrl, '--room', roomId, '--key', keyB64],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    const rpcResponses = [];
    let buffer = '';
    const waitForCount = (n) =>
      new Promise((resolveWait, rejectWait) => {
        const timer = setTimeout(() => rejectWait(new Error(`Timed out waiting for ${n} MCP responses`)), 5000);
        const check = () => {
          if (rpcResponses.length >= n) {
            clearTimeout(timer);
            resolveWait();
          }
        };
        mcpProc.stdout.on('data', (chunk) => {
          buffer += chunk.toString('utf8');
          const lines = buffer.split('\n');
          buffer = lines.pop();
          for (const line of lines) {
            if (line.trim()) rpcResponses.push(JSON.parse(line));
          }
          check();
        });
        check();
      });

    mcpProc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
    mcpProc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`);
    mcpProc.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nw_status', arguments: {} } })}\n`,
    );

    await waitForCount(3);
    mcpProc.kill();

    assert.equal(rpcResponses[0].result.serverInfo.name, 'nodeweare-bridge');
    assert.equal(rpcResponses[1].result.tools.length, 7);
    const statusJson = JSON.parse(rpcResponses[2].result.content[0].text);
    assert.equal(statusJson.roomId, roomId);
    assert.equal(statusJson.agentId, 'mcp-subproc');
  } finally {
    await agentA.close();
    await agentB.close();
    await mobile.close();
    await relay.stop();
  }
});
