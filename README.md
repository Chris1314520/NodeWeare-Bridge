# NodeWeare v2.3 (MIT)

**One workspace for every AI agent on every computer — with a human on the redline.**
**一个工作台，连起每台电脑上的 AI Agent；高危操作停在红线前，等你批准。**

- **Coding tasks** (T3 Code / Orca style) — give Claude Code or Codex a folder and a goal. Each task keeps its own agent session (resumable), can run in an **isolated git worktree** on its own branch, shows every tool call live (read / edit / command, expandable output), and ends with a diff review and one-click commit. Three permission modes: *Supervised* (confirm every edit and command), *Auto edits* (default) and *Full access*; the **redline is mode-independent** — destructive or secret-touching actions always wait for a human.
- **Desktop app** — auto-detects local CLIs (Claude Code, Codex, Gemini, Cursor, Pi, OpenCode, Ollama) and OpenAI-compatible APIs; 1-on-1 chat or multi-agent groups (`@directed` / `coordinator` / `handoff`); pull agents from other PCs over E2EE.
- **Native iOS companion** — SwiftUI, CryptoKit, Keychain, QR scanning, multiple trusted computers, chat and host-confirmed activity; coding agents a desktop shares appear read-only. Sensitive approvals stay on the desktop. See [iOS setup](./ios/README.md).
- **Zero-knowledge relay** — AES-256-GCM end to end; the key lives only in the pairing link's `#fragment`.

## Quick start

Requires Node.js ≥ 22.12 for development. Windows users can double-click `Start-NodeWeare-Bridge.cmd`; the desktop launches as an Electron window, not a browser. Or use the packaged executable.

```bash
npm run setup          # reproducible install + desktop build
npm start              # desktop app, this PC only
npm run start:lan      # desktop app with trusted-LAN relay
npm run package:win    # portable Windows x64 bundle under dist/desktop/
```

Use the desktop's **连接 / Connection** menu to switch between loopback-only and trusted LAN and restart after confirmation. The desktop renderer runs internally on loopback. The headless developer service is still available via `npm run host` or `npm run host:lan`. The web phone client has been removed; `/m/` only shows a hint to open the native iOS app. The pairing link format is unchanged.

### Coding tasks

- **New task**: pick Claude Code or Codex, a folder (native picker in the desktop app), optionally *Isolated workspace* (a `git worktree` on branch `nodeweare/<task>` under the NodeWeare data dir), a permission mode and the first instruction.
- Claude runs through the official Claude Agent SDK using **your own installed, signed-in `claude`** (your subscription, CLAUDE.md, skills, MCP). A PreToolUse hook puts every tool call through NodeWeare's policy, even calls your own Claude settings would auto-allow.
- Codex runs through `codex exec --json` with `resume`; permission modes map to its OS sandbox (`read-only` / `workspace-write`) and the redline checks the prompt before the turn.
- **Changes** opens the file list and diff of the task workspace and commits to its branch. Merging back is left to you (the branch name is shown).
- **⋯ → Fresh context** forgets the agent session so the next message starts over.

### Remote read-only agents

In Settings → Local agents, turning on sharing for Claude Code or Codex asks for **one folder**. Paired PCs and phones can then ask that agent about the folder, but the session is read-only: only read tools, only paths inside the folder, no shell, no edits, no network, no secret files. Chat-only agents (Ollama, OpenAI-compatible APIs, simulator) are shared as before.

### Workspace features

- Click the NodeWeare wordmark to return to the workspace overview.
- Search conversations and agents, or filter active conversations; a conversation also supports searching and copying its loaded messages.
- Desktop conversations support pinned sort, renaming, Markdown export of loaded messages, per-conversation in-memory drafts and jumping to the newest message. Ctrl+K (⌘K on macOS) focuses workspace search.
- The iOS client supports saved devices, verified sync status, search and active-response filtering, streaming replies, explicit export, and host activity.
- The desktop pairing panel displays the connection scope. Pairing links contain the shared room key; do not publish them.

## Layout

```
src/
  host-server.mjs        composition root (admin + public listeners)
  host/                  http guard · route table · SSE hub · approval gate · phone bridge
  orchestrator/          conversations (SQLite) · group router · remote PCs
  providers/             local agent discovery + execution (Windows npm-shim aware)
  local-relay.mjs        E2EE WebSocket relay (bounded, replay-safe)
  static-files.mjs       serves ui/ build on localhost; native-client pairing landing page
ui/                      desktop UI (React + Vite)       -> web-dist/
desktop/                 Electron desktop launcher
ios/                     native SwiftUI iPhone / iPad client + tests
cloud-relay/             optional Cloudflare Worker relay
DESIGN.md                shared design tokens & motion rules
```

## iOS builds

On macOS use Xcode and XcodeGen:

```bash
cd ios
xcodegen generate
open NodeWeare.xcodeproj
```

See [iOS README](./ios/README.md) for signing, simulator tests and phone pairing. Windows cannot compile or sign an IPA; GitHub Actions provides a macOS simulator test workflow.

See [v2.2 verification and distribution notes](./docs/RELEASE-2.2.md) for the locally tested Windows package, CI workflow and the remaining iOS release checks.

## Security model

- Admin API binds to `127.0.0.1` and checks local request origins and JSON mutations. These checks are not a substitute for a separate authenticated operator session.
- Agent-running requests carry an authenticated send time; the host rejects stale requests and maintains durable task identity to prevent duplicate execution.
- Remote callers never get write or shell access: chat-only providers are shared as chat, and Claude Code / Codex only as read-only sessions confined to an explicitly shared folder (enforced per tool call for Claude, by Codex's `read-only` sandbox for Codex).
- Local coding tasks: every tool call goes through the permission mode, and HIGH / CRITICAL actions (recursive deletes, force pushes, secret files, publishing, privilege changes) always need a human on the desktop. Phones may reject but not approve them.
- Settings → Pairing → **Reset pairing** rotates the room key and disconnects every paired device.
- Known limit: every device holding the pairing link shares one room key, so a paired PC could impersonate the phone role. Give pairing links only to devices you own.

## Verify

```bash
npm test
```

See [docs/UPSTREAM-REFERENCES.md](./docs/UPSTREAM-REFERENCES.md) for license boundaries and attributions.
