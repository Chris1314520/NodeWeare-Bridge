/**
 * Interactive 45-second Camera Demo Director (`nw-bridge demo`).
 * Runs 2 real E2EE agents (`codex-planner` and `gpu-worker`) on 1 PC while Chris
 * approves/rejects live from his paired mobile phone PWA.
 */
import { BridgeClient } from './bridge-client.mjs';
import { getLedgerPath } from './config.mjs';

function log(tag, msg) {
  const t = new Date().toTimeString().slice(0, 8);
  console.log(`\x1b[90m[${t}]\x1b[0m \x1b[36m[${tag}]\x1b[0m ${msg}`);
}

export async function runInteractiveDemo({ relayWsUrl, roomId, keyB64, timeoutMs = 180_000 }) {
  const planner = new BridgeClient({
    relayWsUrl,
    roomId,
    keyB64,
    agentId: 'codex-planner',
    agentName: 'Codex · Laptop Planner',
    tool: 'codex',
    capabilities: ['code.plan', 'approval.gate', 'task.delegate'],
    dbPath: getLedgerPath('demo-planner'),
  });

  const worker = new BridgeClient({
    relayWsUrl,
    roomId,
    keyB64,
    agentId: 'gpu-worker-4090',
    agentName: 'Local GPU Agent · Desktop',
    tool: 'local-worker',
    capabilities: ['test.suite', 'gpu.benchmark', 'task.review'],
    dbPath: getLedgerPath('demo-worker'),
  });

  // Worker automatically picks up delegated tasks and returns structured telemetry
  worker.on('task.submit', async (task) => {
    if (task.targetPeer !== worker.agentId) return;
    log('gpu-worker-4090', `Received E2EE delegated task "${task.title}" (${task.id.slice(0, 8)})`);
    await new Promise((r) => setTimeout(r, 1200));
    await worker.completeTask(task.id, {
      ok: true,
      output: 'All 48 unit & integration tests passed on Desktop Worker (0 regressions, 1.4s).',
      data: { passed: 48, failed: 0, durationMs: 1420, workerHost: 'Desktop-GPU-Node' },
    });
    log('gpu-worker-4090', 'Encrypted result delivered back to codex-planner & mobile console.');
  });

  try {
    await planner.connect();
    await worker.connect();
    log('DEMO', 'Both E2EE agents online! Open your paired Phone PWA now.');
    log('DEMO', 'Step 1/3: Simulating CRITICAL command interception (tap REJECT with guidance on phone)...');

    const step1 = await planner.requestApproval({
      title: 'Force-push release branch & purge dist cache',
      summary:
        'Codex finished refactoring auth middleware and wants to force-push main and wipe ./dist/prod-cache.',
      command: 'git push --force origin main && rm -rf ./dist/prod-cache',
      diff: [
        '--- a/src/auth/token.ts',
        '+++ b/src/auth/token.ts',
        '@@ -18,4 +18,5 @@ export function verifySession(jwt: string) {',
        '-  return decodeLegacy(jwt);',
        '+  return verifyEd25519(jwt, { clockToleranceSec: 30 });',
        ' }',
      ].join('\n'),
      files: ['src/auth/token.ts', 'dist/prod-cache/'],
      timeoutMs,
    });

    log(
      'codex-planner',
      `Phone decision received -> state=${step1.state.toUpperCase()} | note="${step1.decisionNote || '(none)'}"`,
    );

    if (step1.state === 'rejected') {
      log('DEMO', 'Step 2/3: Agent adapts to your phone guidance -> requesting SAFE deploy check (tap APPROVE)...');
      const step2 = await planner.requestApproval({
        title: 'Run test suite & safe dry-run deploy',
        summary: step1.decisionNote
          ? `Adjusted per mobile instruction ("${step1.decisionNote}"): running non-destructive tests and dry-run.`
          : 'Switched to safe test + dry-run deploy without force push.',
        command: 'npm test && git push origin feature/auth-v2',
        files: ['src/auth/token.ts'],
        requestedRisk: 'MEDIUM',
        timeoutMs,
      });
      log(
        'codex-planner',
        `Phone decision received -> state=${step2.state.toUpperCase()} | note="${step2.decisionNote || '(none)'}"`,
      );
    }

    log('DEMO', 'Step 3/3: Delegating verification task over E2EE to Desktop GPU Agent...');
    const handoff = await planner.delegateTask({
      targetPeer: 'gpu-worker-4090',
      capability: 'test.suite',
      title: 'Run full regression suite on Desktop Worker',
      instructions: 'Execute full auth & E2EE regression suite and return pass/fail summary.',
      context: { branch: 'feature/auth-v2', trigger: 'mobile-approved' },
      requireMobileApproval: false,
      timeoutMs,
    });

    log('DEMO', `Cross-Agent Handoff COMPLETE -> ${handoff.result?.output}`);
    log('DEMO', '45-second end-to-end demo finished cleanly!');
  } finally {
    await planner.close();
    await worker.close();
  }
}
