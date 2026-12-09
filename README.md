# NodeWeare v4.2 (MIT)

**One workspace for every AI agent on every computer — with a human on the redline.**
**一个工作台，连起每台电脑上的 AI Agent；高危操作停在红线前，等你批准。**

> Early and moving fast: the desktop layout follows Claude Code / Codex, and things will keep changing.
> Issues and ideas are welcome.

- **Agents that work, not just chat** — give Claude Code, Codex or another local agent a goal. With no folder picked it works on *this computer*; pick a project folder (optionally an **isolated git worktree**) to work on code. Every step shows live: to-do list, sub-agents, tool calls, compaction notices, quota stops with automatic "continue" once the quota is back.
- **Workbench panels** — per-conversation terminal (PowerShell), file browser, a browser panel for your local dev server, and a changes panel with diff, commit, branches, push and pull requests (via `gh`).
- **Safe edits** — undo a single edit the agent made, or go back to how the folder was *before this turn* (byte-exact checkpoints that never touch your branch or index). Three permission modes: *Supervised*, *Auto edits* (default), *Full access*; the **redline is mode-independent** — destructive or secret-touching actions always wait for a human.
- **Composer** — attachments and pasted screenshots, `@file`, `/commands` (yours from Claude / Codex too), plan mode (`Shift+Tab`).
- **Roles and group chats** — custom personas on top of any engine; multi-agent groups (`@directed` / round-robin / auto-pick / `handoff`); pull agents from other PCs over E2EE.
- **Native iOS companion** — SwiftUI, CryptoKit, Keychain, QR pairing. **Watch the agents on your computer work live** (to-dos, steps, streaming replies) and stop a turn; the phone never sends work or approves. See [iOS setup](./ios/README.md).
- **Zero-knowledge relay** — AES-256-GCM end to end; the key lives only in the pairing link's `#fragment`.

## Quick start

Requires Node.js ≥ 22.12 for development. Windows users can double-click `Start-NodeWeare-Bridge.cmd`; the desktop launches as an Electron window, not a browser. Or use the packaged executable.

```bash
npm run setup          # reproducible install + desktop build
npm start              # desktop app, this PC only
npm run start:lan      # desktop app with trusted-LAN relay
npm run package:win    # portable Windows x64 bundle under dist/desktop/
```

Switch between loopback-only and trusted LAN under **Devices & phone** in the desktop app (on macOS also in the **连接 / Connection** menu); it restarts after confirmation. The desktop renderer runs internally on loopback. The headless developer service is still available via `npm run host` or `npm run host:lan`. The web phone client has been removed; `/m/` only shows a hint to open the native iOS app. The pairing link format is unchanged.

### Coding tasks

- **New conversation**: pick an agent, then *This computer* (default, works in your home folder) or a project folder (native picker), optionally *Isolated workspace* (a `git worktree` on branch `nodeweare/<task>` under the NodeWeare data dir), a permission mode and the first instruction.
- Claude runs through the official Claude Agent SDK using **your own installed, signed-in `claude`** (your subscription, CLAUDE.md, skills, MCP). A PreToolUse hook puts every tool call through NodeWeare's policy, even calls your own Claude settings would auto-allow.
- Codex runs through `codex exec --json` with `resume`; permission modes map to its OS sandbox (`read-only` / `workspace-write`) and the redline checks the prompt before the turn.
- **Changes** opens the file list and diff of the task workspace and commits to its branch. Merging back is left to you (the branch name is shown).
- **⋯ → Fresh context** (or `/clear`) forgets the agent session so the next message starts over.
- Each edit card has **Undo**; each reply in a git project has **Go back to before this turn**.

### Remote read-only agents

In Settings → Local agents, turning on sharing for Claude Code or Codex asks for **one folder**. Paired PCs and phones can then ask that agent about the folder, but the session is read-only: only read tools, only paths inside the folder, no shell, no edits, no network, no secret files. Chat-only agents (Ollama, OpenAI-compatible APIs, simulator) are shared as before.

### Workspace features

- Sidebar with pinned items, project tree, group chats and *This computer*; right-click a chat to pin, rename in place or delete it.
- Ctrl+K is a command palette (search chats and agents, or run actions — the open conversation's first; `>` for actions only); Ctrl+F searches the open conversation; Ctrl+B hides the sidebar; Ctrl+, opens settings.
- Deleting a conversation or resetting settings happens at once with **Undo** (button or Ctrl+Z) instead of a confirmation dialog; renames show immediately and roll back if the host refuses.
- Conversations support pinning, renaming and per-conversation drafts; search, copy and Markdown export cover the entire history, not just the loaded tail.
- The iOS client supports saved computers, verified sync status, the live view of every conversation (busy ones first), stop, and host activity. Live view can be switched off in Settings → Devices & security.
- The desktop pairing panel displays the connection scope and can switch the relay to trusted LAN so a phone can reach it. Pairing links contain the shared room key; do not publish them.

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
- The phone's live view is read-only plus *stop*; its frames are encrypted, never stored by the relay, and a stop carries an authenticated send time so stale replays are refused.
- Local coding tasks: every tool call goes through the permission mode, and HIGH / CRITICAL actions (recursive deletes, force pushes, secret files, publishing, privilege changes) always need a human on the desktop. Phones may reject but not approve them.
- Settings → Pairing → **Reset pairing** rotates the room key and disconnects every paired device.
- Known limit: every device holding the pairing link shares one room key, so a paired PC could impersonate the phone role. Give pairing links only to devices you own.

## Verify

```bash
npm test
```

See [docs/UPSTREAM-REFERENCES.md](./docs/UPSTREAM-REFERENCES.md) for license boundaries and attributions.
