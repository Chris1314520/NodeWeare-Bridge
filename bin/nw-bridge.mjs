#!/usr/bin/env node
/**
 * NodeWeare v2.0 CLI (`nw-bridge`) — Pure Open-Source (MIT).
 *
 * Commands:
 *   up        Start Unified Host (ToDesk-style Desktop UI + Local Agent Scanner + DM/Group Chat + E2EE Relay + Mobile PWA)
 *   mcp       Start spec-compliant MCP stdio server for Codex / Claude Code / Cursor / Antigravity
 *   demo      Run interactive 45-second 2-Agent + Mobile Approval demo
 *   init-mcp  Print ready-to-paste MCP & Claude Code PreToolUse Hook configuration snippets
 *   status    Show Device ID, Room ID, E2EE key fingerprint, and detected local agents
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { keyFingerprint } from '../src/crypto.mjs';
import { loadOrCreateProfile, updateProfileFields, getLedgerPath } from '../src/config.mjs';
import { createNodeWeareHost } from '../src/host-server.mjs';
import { BridgeClient } from '../src/bridge-client.mjs';
import { runMcpStdioServer } from '../src/mcp-server.mjs';
import { runInteractiveDemo } from '../src/demo-scenario.mjs';
import { scanLocalAgents } from '../src/providers/scanner.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, inlineVal] = a.slice(2).split('=');
      if (inlineVal !== undefined) flags[k] = inlineVal;
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) flags[k] = argv[++i];
      else flags[k] = true;
    } else {
      positional.push(a);
    }
  }
  return { cmd: positional[0] || 'help', positional, flags };
}

function printHelp() {
  console.log(`
NodeWeare v2.0 (MIT Open Source)
Remote-Control Desktop Workspace · Local Agent Unifier · Multi-Agent Group Chat · E2EE MCP Bridge

Usage:
  nw-bridge up [--port 8780] [--host 127.0.0.1] [--tunnel] [--notify-url <url>]
      Launch the unified Desktop Web UI, Local Agent Scanner, Group Orchestrator, E2EE Relay & Mobile PWA.
      Add --tunnel to auto-launch cloudflared HTTPS (HTTP/2) for instant remote PC & mobile QR pairing.

  nw-bridge mcp [--agent-id codex-main] [--name "Codex · PC"] [--relay ws://...]
      Start spec-compliant MCP stdio server (Codex / Claude Code / Cursor / Antigravity).

  nw-bridge demo
      Run interactive 2-Agent + Mobile Redline Approval demo against your live relay.

  nw-bridge init-mcp [--agent-id codex-main]
      Print copy-paste MCP and Claude Code PreToolUse Hook configs.

  nw-bridge status
      Show Device ID, pairing PIN, E2EE fingerprint, and detected local agents.
`);
}

async function cmdUp(flags) {
  const port = Number(flags.port) || 8780;
  const relayPort = flags['relay-port'] ? Number(flags['relay-port']) : null;
  const host = typeof flags.host === 'string' ? flags.host : '127.0.0.1';
  const useTunnel = Boolean(flags.tunnel);
  if (typeof flags['notify-url'] === 'string') {
    updateProfileFields({ notifyUrl: flags['notify-url'] });
  }

  const instance = await createNodeWeareHost({
    host,
    port,
    relayPort,
    useTunnel,
    onLog: (line) => console.log(`\x1b[90m${line}\x1b[0m`),
  });

  const pairUrl = instance.getPairUrl();
  console.log('\n==============================================================');
  console.log('  NodeWeare v2.0 · Open-Source Remote Agent Workspace ONLINE');
  console.log('==============================================================');
  console.log(`  Desktop UI   : http://127.0.0.1:${instance.port}/  (Local Admin Only)`);
  console.log(`  Mobile / E2EE: ${instance.publicOrigin}/app.html  (Relay Port ${instance.relayPort})`);
  console.log(`  Offline Demo : ${instance.publicOrigin}/mobile-demo.html`);
  console.log(`  Device ID    : ${instance.profile.deviceId}   |   PIN: ${instance.profile.pairingPin}`);
  console.log(`  E2EE Key FP  : ${keyFingerprint(instance.profile.keyB64)}`);
  console.log(`  Pair URL     : ${pairUrl}`);
  console.log('  (Secret key stays in #fragment — Admin API is isolated from relay)');
  console.log('==============================================================\n');

  const qrText = await QRCode.toString(pairUrl, { type: 'terminal', small: true });
  console.log(qrText);
  console.log('Open Desktop UI in your browser or scan QR on your phone / paste Pair URL on another PC.\n');

  const shutdown = async () => {
    console.log('\nShutting down NodeWeare...');
    await instance.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function cmdMcp(flags) {
  const profile = loadOrCreateProfile();
  const relayWsUrl = typeof flags.relay === 'string' ? flags.relay : process.env.NWB_RELAY_URL || profile.relayWsUrl;
  const roomId = typeof flags.room === 'string' ? flags.room : process.env.NWB_ROOM_ID || profile.roomId;
  const keyB64 = typeof flags.key === 'string' ? flags.key : process.env.NWB_KEY || profile.keyB64;
  const agentId = typeof flags['agent-id'] === 'string' ? flags['agent-id'] : process.env.NWB_AGENT_ID || 'local-agent';
  const agentName = typeof flags.name === 'string' ? flags.name : process.env.NWB_AGENT_NAME || agentId;

  const client = new BridgeClient({
    relayWsUrl,
    roomId,
    keyB64,
    agentId,
    agentName,
    tool: typeof flags.tool === 'string' ? flags.tool : 'mcp',
    dbPath: getLedgerPath(agentId),
    notifyUrl: profile.notifyUrl || process.env.NWB_NOTIFY_URL || '',
    onAwayModeChange: (enabled) => updateProfileFields({ awayMode: enabled }),
  });

  try {
    await client.connect();
    process.stderr.write(`[nodeweare-mcp] Connected to ${relayWsUrl} room=${roomId} as ${agentId}\n`);
  } catch (err) {
    process.stderr.write(`[nodeweare-mcp] Initial connect deferred (${err.message}); auto-reconnecting...\n`);
  }

  runMcpStdioServer(client);
  process.on('SIGINT', async () => {
    await client.close();
    process.exit(0);
  });
}

async function cmdDemo(flags) {
  const profile = loadOrCreateProfile();
  const relayWsUrl = typeof flags.relay === 'string' ? flags.relay : profile.relayWsUrl;
  await runInteractiveDemo({
    relayWsUrl,
    roomId: profile.roomId,
    keyB64: profile.keyB64,
  });
}

function cmdInitMcp(flags) {
  const profile = loadOrCreateProfile();
  const agentId = typeof flags['agent-id'] === 'string' ? flags['agent-id'] : 'codex-pc';
  const cliPath = resolve(PROJECT_ROOT, 'bin/nw-bridge.mjs');
  const hookPath = resolve(PROJECT_ROOT, 'hooks/claude-pretool-hook.mjs');

  console.log('\n--- 1) MCP Config (Claude Code / Cursor / Antigravity) ---');
  console.log(
    JSON.stringify(
      {
        mcpServers: {
          'nodeweare-bridge': {
            command: 'node',
            args: [cliPath, 'mcp', '--agent-id', agentId, '--name', `${agentId} (Local)`],
            env: { NWB_RELAY_URL: profile.relayWsUrl },
          },
        },
      },
      null,
      2,
    ),
  );
  console.log('\n--- 2) Codex CLI (~/.codex/config.toml) ---');
  console.log(`[mcp_servers.nodeweare_bridge]\ncommand = "node"\nargs = [${JSON.stringify(cliPath)}, "mcp", "--agent-id", ${JSON.stringify(agentId)}]`);
  console.log('\n--- 3) Claude Code Auto-Approval Hook (~/.claude/settings.json) ---');
  console.log(
    JSON.stringify(
      {
        hooks: {
          PreToolUse: [
            {
              matcher: 'Bash|Write|Edit',
              hooks: [{ type: 'command', command: `node "${hookPath}"` }],
            },
          ],
        },
      },
      null,
      2,
    ),
  );
}

async function cmdStatus() {
  const profile = loadOrCreateProfile();
  const agents = await scanLocalAgents();
  console.log(
    JSON.stringify(
      {
        deviceId: profile.deviceId,
        hostName: profile.hostName,
        pairingPin: profile.pairingPin,
        roomId: profile.roomId,
        keyFingerprint: keyFingerprint(profile.keyB64),
        relayWsUrl: profile.relayWsUrl,
        detectedLocalAgents: agents
          .filter((a) => a.installed)
          .map((a) => ({ ref: a.ref, name: a.name, authStatus: a.authStatus, sharedToRemote: a.sharedToRemote })),
      },
      null,
      2,
    ),
  );
}

const { cmd, flags } = parseArgs(process.argv.slice(2));
switch (cmd) {
  case 'up':
    await cmdUp(flags);
    break;
  case 'mcp':
    await cmdMcp(flags);
    break;
  case 'demo':
    await cmdDemo(flags);
    break;
  case 'init-mcp':
    cmdInitMcp(flags);
    break;
  case 'status':
    await cmdStatus();
    break;
  default:
    printHelp();
    break;
}
