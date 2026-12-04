# NodeWeare v2.0 (MIT Open Source)

**Remote-control simplicity for every local & remote AI agent.**  
**像远程控制软件一样极简的跨电脑多 Agent 桌面工作台：本机 Agent 自动识别与登录统合 + 远程 PC 加密拉入 + 单聊/群组协作 + 红线审批。**

> 100% Free & Open Source (**MIT License**). Zero paywalls, zero token markup, zero plaintext on relays.

---

## Core Capabilities

1. **ToDesk-Style Simple Desktop Workspace**: Open the app → see your **9-digit Device ID**, **6-digit Pairing PIN**, and QR code. Paste a remote PC's E2EE link to pull its shared agents straight into your sidebar.
2. **Local Agent Auto-Discovery & Unified Auth (`t3code`-inspired)**: Automatically scans installed local CLIs (**Claude Code, Codex CLI, Gemini CLI, Cursor, Pi, OpenCode, Ollama**) and custom OpenAI-compatible/relay API endpoints without leaking raw keys to the UI. Toggle per-agent **"Share to Remote PCs"**.
3. **1-on-1 Direct Chat & Multi-Agent Groups (`Grok Bot` / `OpenMausBot` / `Codync`-inspired)**:
   - Open a **1-on-1 DM** with any Local or Remote Pulled Agent.
   - Mix **Local + Remote Agents** into a **Group Chat** with 3 anti-token-burn routing modes:
     - **`@Directed` (`@点名`)**: Only explicitly `@mentioned` agents run.
     - **`Coordinator` (`组长拆单`)**: Lead agent decomposes tasks, delegates to local/remote teammates, and synthesizes results.
     - **`Handoff` (`流水线接力`)**: Agents pass the baton via `@handle` up to a hard `maxAutoHops` cap (default `3`).
4. **Zero-Knowledge E2EE & Redline Approval Guardrails**:
   - **AES-256-GCM + Room HMAC Admission Token** (`key` lives strictly in URL `#fragment` and local storage).
   - Deterministic **Redline Risk Engine** (`rm -rf`, `git push --force`, `DROP TABLE`, secret exfil) pauses destructive steps with inline Desktop + Mobile PWA approval cards.
   - Drop-in **MCP stdio server** (`nw-bridge mcp`) + sub-1ms **Claude Code `PreToolUse` Hook** + zero-knowledge lock-screen wakeup (Bark / `ntfy.sh` / Feishu).
5. **Optional Account Login**: 1-Click GitHub CLI (`gh`) sign-in or Local Guest mode — account login never bypasses local E2EE pairing.

---

## Quickstart (60 Seconds)

**Requires:** Node.js `>= 22.5` (built-in `node:sqlite` + WebCrypto). Optional: `cloudflared` for instant HTTPS tunneling across CGNAT/4G.

```bash
# 1. Install core & build desktop UI
npm install
npm --prefix ui install
npm run build:ui

# 2. Launch Unified Desktop Workspace + E2EE Relay + Mobile PWA
npm start
# Or with instant free HTTPS tunnel & QR code for Remote PC / Phone:
npm run start:tunnel
```

Open `http://127.0.0.1:8780/` (or run `npx electron ./desktop/main.cjs` for a standalone desktop window).

### Connect Codex / Claude Code / Cursor via MCP & Hook

```bash
node ./bin/nw-bridge.mjs init-mcp --agent-id codex-laptop
```

### Self-Host Free Cloudflare E2EE Relay (Optional)

`cloud-relay/` is a pure MIT Cloudflare Worker (SQLite Durable Objects + WebSocket Hibernation + 6-digit Pairing Directory) that runs comfortably on Cloudflare's Free Tier:

```bash
cd cloud-relay && npm install && npx wrangler deploy
```

---

## Verification

```bash
npm test
```

See [docs/UPSTREAM-REFERENCES.md](./docs/UPSTREAM-REFERENCES.md) for license boundaries and architectural attributions.
