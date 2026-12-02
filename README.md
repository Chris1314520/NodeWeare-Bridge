# NodeWeare Bridge

**End-to-End Encrypted Multi-Machine MCP Bridge & Mobile Approval Gate for AI Coding Agents.**  
**跨机多 Agent 协作 MCP 桥 & 手机红线一键审批台（兼容 Codex / Claude Code / Cursor / Antigravity / 本地模型）**

> Works with **any API key, custom `ANTHROPIC_BASE_URL` relay, or local model**. Zero VPN/Tailscale setup. Zero plaintext on the relay server.

---

## Why NodeWeare Bridge?

1. **No Official Subscription Lock-In**: Native remote-control tools break when using custom API keys, third-party relays, or mixed vendors. NodeWeare Bridge works over standard **MCP (Model Context Protocol)** with Codex, Claude Code, Cursor, Antigravity, Gemini CLI, and local workers.
2. **1-Tap Mobile Redline Approval**: Built-in deterministic risk classifier + drop-in Claude Code `PreToolUse` hook catches destructive commands (`rm -rf`, `git push --force`, `DROP TABLE`, secret access) and pushes an E2EE card to your phone PWA — approve, reject, or send guidance without opening `--dangerously-skip-permissions`.
3. **Cross-Machine / Cross-Agent Handoff**: Delegate bounded JSON tasks between agents (e.g., laptop planner → desktop GPU worker) backed by a durable **SQLite UUIDv4 idempotent ledger** (network drops never duplicate execution; mismatched retries throw `409 Conflict`).
4. **Zero-Knowledge E2EE (`AES-256-GCM`)**: Your 256-bit room key stays strictly inside the QR pairing URL `#fragment` and local storage. The relay (local or Cloudflare Workers Durable Objects) routes opaque ciphertext only.

---

## Architecture

```text
[PC A: Codex / Claude Code / Cursor]
        │  Standard MCP (stdio) + Optional PreToolUse Hook
        ▼
[NodeWeare Bridge Local Client] ── AES-256-GCM E2EE (UUIDv4 Ledger)
        │
        ▼  WebSocket (Ciphertext Only)
[Local Relay / Cloudflared HTTPS / Cloudflare Workers Hibernation DO]
        ├──► [Mobile Phone PWA]  (1-Tap Approve / Reject / Away Guard / Quick Dispatch)
        └──► [PC B: Desktop / GPU Worker Agent]
```

---

## 60-Second Quickstart (1 PC + 1 Phone)

**Requirements:** Node.js `>= 22.5` (uses built-in `node:sqlite` + WebCrypto). Optional: `cloudflared` for instant HTTPS phone pairing over 4G/5G.

```bash
# 1. Install dependencies (only ws + qrcode)
npm install

# 2. Launch E2EE Relay + Mobile PWA + Instant HTTPS QR Code
npm run start:tunnel
# (Or double-click Start-NodeWeare-Bridge.cmd on Windows; use `npm start` for localhost-only)
```

Scan the terminal QR code with your phone camera → your phone pairs with E2EE automatically and scrubs the secret key from the URL bar.

### Run the 45-Second Interactive Demo (in a second terminal)

```bash
npm run demo
```

This spins up two live E2EE agents (`codex-planner` and `gpu-worker-4090`), sends a live **CRITICAL** approval card (`git push --force` + `rm -rf`) to your phone, adapts to your Reject/Guidance note, and finishes with a real cross-agent task handoff!

---

## Connect Codex / Claude Code / Cursor

Print ready-to-paste config snippets for your machine:

```bash
node ./bin/nw-bridge.mjs init-mcp --agent-id codex-laptop
```

### Exposed MCP Tools (7)
- `nw_status` — Connection status, E2EE key fingerprint, Away Guard flag, online peers count
- `nw_list_peers` — List paired devices/agents and declared capabilities
- `nw_request_approval` — Push risk-classified approval card to mobile PWA and await decision
- `nw_delegate_task` — Delegate bounded UUIDv4-idempotent task to another paired agent
- `nw_poll_inbox` — Pull pending delegated tasks assigned to this agent
- `nw_complete_task` — Return structured task results over E2EE
- `nw_check_task` — Inspect durable task/approval state by UUIDv4

---

## Deploy Your Own Zero-Cost Cloud Relay (Cloudflare Workers)

The `cloud-relay/` directory contains a production TypeScript Cloudflare Worker using **SQLite-backed Durable Objects + WebSocket Hibernation** (free tier: 100k req/day; Paid \$5/mo with 20:1 incoming WS discount & \$0 idle duration), global double-redemption protection (`RedeemRegistry`), and Paddle Billing webhook verification.

```bash
cd cloud-relay
npm install
npx wrangler login
npx wrangler secret put NWB_REDEEM_SECRET
npx wrangler deploy
```

Generate batch HMAC-SHA256 redeem codes for 面包多 / 爱发电 auto-delivery:

```bash
node ./bin/nw-bridge.mjs codes --sku PACK5K --count 50 --secret "your-16+-char-secret" --out codes.csv
```

---

## Verification

```bash
npm test
```

License: **MIT** (Open-Core Client, Hook & Local Relay).
