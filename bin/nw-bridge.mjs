#!/usr/bin/env node
/**
 * NodeWeare Bridge CLI (`nw-bridge`)
 *
 * Commands:
 *   up        Start local E2EE relay + Mobile PWA + QR pairing (optional --tunnel for instant HTTPS)
 *   mcp       Start spec-compliant MCP stdio server for Codex / Claude Code / Cursor / Antigravity
 *   demo      Run interactive 45-second camera demo (PC Agents <-> Mobile PWA)
 *   init-mcp  Print ready-to-paste MCP & Claude Hook configuration snippets
 *   codes     Generate HMAC-SHA256 signed redeem codes for 面包多 / 爱发电 auto-delivery
 *   status    Show current local room ID & E2EE key fingerprint
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { buildPairingUrl, keyFingerprint } from '../src/crypto.mjs';
import { loadOrCreateProfile, saveProfile, updateProfileFields, getLedgerPath } from '../src/config.mjs';
import { createLocalRelayServer, startCloudflaredTunnel } from '../src/local-relay.mjs';
import { BridgeClient } from '../src/bridge-client.mjs';
import { runMcpStdioServer } from '../src/mcp-server.mjs';
import { generateBatchCodes, CODE_PLANS } from '../src/quota-codes.mjs';
import { runInteractiveDemo } from '../src/demo-scenario.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, inlineVal] = a.slice(2).split('=');
      if (inlineVal !== undefined) {
        flags[k] = inlineVal;
      } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        flags[k] = argv[++i];
      } else {
        flags[k] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { cmd: positional[0] || 'help', positional, flags };
}

function printHelp() {
  console.log(`
NodeWeare Bridge v1.0 — E2EE Multi-Machine MCP Bridge & Mobile Approval Gate

Usage:
  nw-bridge up [--port 8780] [--host 127.0.0.1] [--tunnel] [--reset-room]
      Start local zero-knowledge E2EE relay, Landing Page, and Mobile PWA with QR code.
      Add --tunnel to auto-launch cloudflared HTTPS so your phone connects over 4G/5G immediately.

  nw-bridge mcp [--agent-id codex-main] [--name "Codex · PC"] [--relay ws://...]
      Start MCP stdio server (configure in Codex / Claude Code / Cursor / Antigravity).

  nw-bridge demo
      Run the interactive 45-second 2-Agent + Mobile Approval demo against your live relay.

  nw-bridge init-mcp [--agent-id codex-main]
      Print copy-paste MCP config and Claude Code PreToolUse Hook config.

  nw-bridge codes --sku PACK5K|PRO30D|PRO365D|TEAM30D --count 50 --secret <16+chars> [--out file.csv]
      Generate HMAC-SHA256 signed redeem codes ready for 面包多 / 爱发电 auto-delivery.

  nw-bridge status
      Show active room ID, E2EE fingerprint, and relay URL.
`);
}

async function cmdUp(flags) {
  const port = Number(flags.port) || 8780;
  const host = typeof flags.host === 'string' ? flags.host : '127.0.0.1';
  const useTunnel = Boolean(flags.tunnel);
  const reset = Boolean(flags['reset-room']);

  const profile = loadOrCreateProfile({ reset, relayWsUrl: `ws://127.0.0.1:${port}` });
  if (typeof flags['notify-url'] === 'string') {
    profile.notifyUrl = flags['notify-url'];
    saveProfile(profile);
  }
  const server = createLocalRelayServer({
    host,
    port,
    onLog: (line) => console.log(`\x1b[90m${line}\x1b[0m`),
  });
  const bound = await server.start();
  const localOrigin = `http://127.0.0.1:${bound.port}`;
  let publicOrigin = localOrigin;
  let tunnel = null;

  if (useTunnel) {
    console.log('\x1b[36m[tunnel]\x1b[0m Launching cloudflared HTTPS quick tunnel (HTTP/2)...');
    try {
      tunnel = await startCloudflaredTunnel(bound.port);
      publicOrigin = tunnel.publicUrl;
      profile.publicUrl = publicOrigin;
      profile.relayWsUrl = `ws://127.0.0.1:${bound.port}`;
      saveProfile(profile);
    } catch (err) {
      console.error(`\x1b[33m[tunnel]\x1b[0m Could not start cloudflared (${err.message}). Staying on ${localOrigin}`);
    }
  }

  // Keep a local sync listener alive so toggling Away Guard on phone updates ~/.nodeweare-bridge/profile.json!
  const localAnchor = new BridgeClient({
    relayWsUrl: `ws://127.0.0.1:${bound.port}`,
    roomId: profile.roomId,
    keyB64: profile.keyB64,
    agentId: 'host-daemon',
    agentName: 'Host Relay Daemon',
    tool: 'daemon',
    capabilities: ['sync.anchor'],
    dbPath: getLedgerPath('host-daemon'),
    notifyUrl: profile.notifyUrl || '',
    onAwayModeChange: (enabled) => updateProfileFields({ awayMode: enabled }),
  });
  await localAnchor.connect();

  const pairUrl = buildPairingUrl({
    webOrigin: publicOrigin,
    relayWsUrl: null, // PWA auto-derives ws/wss from its own origin
    roomId: profile.roomId,
    keyB64: profile.keyB64,
  });
  const remoteWss = publicOrigin.startsWith('https://')
    ? publicOrigin.replace(/^https:/, 'wss:')
    : `ws://127.0.0.1:${bound.port}`;

  console.log('\n==============================================================');
  console.log('  NodeWeare Bridge · E2EE Zero-Knowledge Relay ONLINE');
  console.log('==============================================================');
  console.log(`  Landing Page : ${publicOrigin}/`);
  console.log(`  Room ID      : ${profile.roomId}`);
  console.log(`  E2EE Key FP  : ${keyFingerprint(profile.keyB64)}`);
  console.log(`  Local Relay  : ws://127.0.0.1:${bound.port}/ws/${profile.roomId}`);
  console.log(`  Phone Pair   : ${pairUrl}`);
  if (publicOrigin.startsWith('https://')) {
    console.log(`  Second PC MCP: nw-bridge mcp --agent-id pc-2 --relay ${remoteWss} --room ${profile.roomId} --key ${profile.keyB64}`);
  }
  console.log('  (Secret key stays in #fragment — never sent to HTTP servers)');
  console.log('==============================================================\n');

  const qrText = await QRCode.toString(pairUrl, { type: 'terminal', small: true });
  console.log(qrText);
  console.log('Scan the QR code above with your phone camera (or open the Phone Pair URL).');
  console.log('In another terminal, run `npm run demo` to trigger live mobile approval cards!\n');

  const shutdown = async () => {
    console.log('\nShutting down NodeWeare Bridge...');
    await localAnchor.close();
    if (tunnel) tunnel.stop();
    await server.stop();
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

  const mcpJson = {
    mcpServers: {
      'nodeweare-bridge': {
        command: 'node',
        args: [cliPath, 'mcp', '--agent-id', agentId, '--name', `${agentId} (Local)`],
        env: {
          NWB_RELAY_URL: profile.relayWsUrl,
        },
      },
    },
  };

  const claudeHookJson = {
    hooks: {
      PreToolUse: [
        {
          matcher: 'Bash|Write|Edit',
          hooks: [{ type: 'command', command: `node "${hookPath}"` }],
        },
      ],
    },
  };

  console.log('\n--- 1) MCP Config (Claude Code / Cursor / Antigravity / Codex MCP) ---');
  console.log(JSON.stringify(mcpJson, null, 2));
  console.log('\n--- 2) Codex CLI (~/.codex/config.toml) ---');
  console.log(`[mcp_servers.nodeweare_bridge]\ncommand = "node"\nargs = [${JSON.stringify(cliPath)}, "mcp", "--agent-id", ${JSON.stringify(agentId)}]`);
  console.log('\n--- 3) Claude Code Auto-Approval Guard (~/.claude/settings.json) ---');
  console.log(JSON.stringify(claudeHookJson, null, 2));
  console.log('');
}

function cmdCodes(flags) {
  const sku = String(flags.sku || 'PACK5K').toUpperCase();
  const count = Number(flags.count) || 20;
  const secret = String(flags.secret || process.env.NWB_REDEEM_SECRET || '');
  if (!CODE_PLANS[sku]) {
    console.error(`Invalid --sku. Choose one of: ${Object.keys(CODE_PLANS).join(', ')}`);
    process.exit(2);
  }
  if (secret.length < 16) {
    console.error('Provide --secret (at least 16 chars) or set NWB_REDEEM_SECRET env var.');
    process.exit(2);
  }
  const codes = generateBatchCodes(sku, count, secret);
  if (typeof flags.out === 'string') {
    const content = flags.out.endsWith('.csv')
      ? ['code,sku,price_cny,price_usd', ...codes.map((c) => `${c},${sku},${CODE_PLANS[sku].priceCny},${CODE_PLANS[sku].priceUsd}`)].join('\n')
      : codes.join('\n');
    writeFileSync(flags.out, `${content}\n`, 'utf8');
    console.log(`Generated ${codes.length} ${sku} redeem codes -> ${flags.out}`);
  } else {
    console.log(codes.join('\n'));
  }
}

function cmdStatus() {
  const profile = loadOrCreateProfile();
  console.log(
    JSON.stringify(
      {
        roomId: profile.roomId,
        keyFingerprint: keyFingerprint(profile.keyB64),
        relayWsUrl: profile.relayWsUrl,
        publicUrl: profile.publicUrl || null,
        createdAt: profile.createdAt,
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
  case 'codes':
    cmdCodes(flags);
    break;
  case 'status':
    cmdStatus();
    break;
  default:
    printHelp();
    break;
}
