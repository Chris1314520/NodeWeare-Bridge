<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.webp">
    <img src="docs/assets/banner-light.webp" alt="NodeWeare — one workspace for every AI agent on every computer" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Chris1314520/NodeWeare-Bridge/releases/latest"><img src="https://img.shields.io/github/v/release/Chris1314520/NodeWeare-Bridge?color=1b4ed8&label=release" alt="Release"></a>
  <a href="https://github.com/Chris1314520/NodeWeare-Bridge/actions/workflows/windows-check.yml"><img src="https://github.com/Chris1314520/NodeWeare-Bridge/actions/workflows/windows-check.yml/badge.svg" alt="Windows build"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%C2%B7%20iOS-27272a" alt="Platform">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-27272a" alt="MIT"></a>
</p>

<p align="center">
  <a href="#download">Download</a> · <a href="#what-it-does">Features</a> · <a href="#watch-from-your-phone">Phone</a> · <a href="#the-redline">The redline</a> · <a href="#run-from-source">Run from source</a>
</p>

<br>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.webp">
    <img src="docs/assets/hero-light.webp" alt="NodeWeare desktop: chats and projects on the left, the agent's to-do list and steps in the middle, the files it changed on the right" width="100%">
  </picture>
</p>

**NodeWeare** puts Claude Code, Codex and other local agents into one desktop workspace. Give an agent a goal and it works on this computer or in a project folder; every step and every changed file shows up live, and any of it can be undone. Destructive or secret-touching actions stop at the **redline** in every mode and wait for you. The phone app watches; it never sends work. Connections are end-to-end encrypted, so the relay never sees content.

> Early and moving fast: the layout follows Claude Code / Codex and will keep changing. Issues and ideas are welcome.

## Watch it work

<p align="center">
  <img src="docs/assets/demo.gif" alt="Demo: after a request, the agent lists its to-dos, starts a sub-agent to find files, runs the tests and edits a file; the right panel shows the change" width="100%">
</p>

<p align="center"><sub>The demo uses the built-in <code>Sim-Coder [Demo]</code> agent: it costs no quota and only appends a line to a demo file.</sub></p>

## Download

| Platform | How |
| --- | --- |
| **Windows** | Get `NodeWeare-…-win32-x64.zip` from the [latest release](https://github.com/Chris1314520/NodeWeare-Bridge/releases/latest), unzip, run `NodeWeare.exe`. Portable, no installer.<br>It is unsigned, so SmartScreen may ask you to confirm (*More info → Run anyway*). |
| **iPhone / iPad** | Build it with Xcode for now; see the [iOS README](./ios/README.md). |

For Claude Code or Codex to do work, install and sign in to their own CLIs on the computer. NodeWeare uses **your own account and setup** (subscription, CLAUDE.md, skills, MCP). To just look around, the bundled `Sim-Coder [Demo]` agent needs no account.

## What it does

### Agents that work, not just chat

- With no folder picked, an agent works on **this computer**; pick a project folder to work on code, optionally in an **isolated workspace** (its own git worktree branch, never your checked-out one).
- Every step shows live: to-do list, sub-agents, tool calls, context compaction, and a pause when the quota runs out, with an automatic "continue" once it is back.
- The composer takes attachments and pasted screenshots, `@file`, `/commands` (your own Claude / Codex commands and skills too) and plan mode (`Shift+Tab`).

### Changes you can see and take back

- Undo a **single edit** from its card, or **go back to before this turn** (byte-exact checkpoints that never touch your branch or index).
- The workbench panel: **To-dos · Process · Changes** (diff, commit, branches, push, pull requests) **· Terminal · Files · Browser** (preview your local dev server).

### Keyboard first, undo instead of confirm

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/assets/palette-dark.webp">
        <img src="docs/assets/palette-light.webp" alt="Ctrl+K command palette">
      </picture>
      <p><b>Ctrl+K command palette</b>: what you can do with the open conversation comes first, each with its shortcut; start with <code>&gt;</code> for actions only. <b>Ctrl+F</b> searches the whole conversation, <b>Ctrl+B</b> hides the sidebar.</p>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/assets/home-dark.webp">
        <img src="docs/assets/home-light.webp" alt="New conversation">
      </picture>
      <p><b>Start with one sentence</b>: pick an agent, where it works (this computer or a project folder) and a permission mode, then write the first instruction.</p>
    </td>
  </tr>
</table>

- Deleting a conversation or resetting settings happens at once, with **Undo** (or **Ctrl+Z**) instead of a confirmation dialog. Renames show immediately and roll back if they fail.
- Right-click in the sidebar for an in-place menu, **F2** to rename in place. Search, copy and export cover the **whole conversation**, not just the latest few hundred messages.
- A clean, Mac-like window: no title bar or menu bar, and scrollbars only while you scroll.

### Roles, groups and other computers

- Custom personas on top of any engine; multi-agent group chats (`@directed` / round-robin / auto-pick / `handoff`).
- Pull in **agents on other computers** over end-to-end encryption. A shared Claude Code / Codex opens **one folder, read-only**: read tools only, no shell, no edits, no network, no secret files.

## Watch from your phone

<table>
  <tr>
    <td align="center"><img src="docs/assets/ios-devices.webp" width="190" alt="Devices"><br><sub>Pair a computer by QR</sub></td>
    <td align="center"><img src="docs/assets/ios-live.webp" width="190" alt="Live list"><br><sub>Every conversation, busy first, searchable</sub></td>
    <td align="center"><img src="docs/assets/ios-thread.webp" width="190" alt="Live conversation"><br><sub>To-dos, steps, changed files, live</sub></td>
    <td align="center"><img src="docs/assets/ios-settings-dark.webp" width="190" alt="Settings, dark"><br><sub>Notifications, app lock, light and dark</sub></td>
  </tr>
</table>

A native iOS / iPadOS companion (SwiftUI, CryptoKit, Keychain, QR pairing). The phone **watches** every agent on your computers and can **stop** a turn. It never sends work; it can reject redline actions, and approve them with **Face ID** once you allow that phone on the computer.

- Search and filter conversations by project, or list **all your computers** together.
- Each turn shows its to-dos, sub-agents, tool steps, a read-only list of **changed files**, and a countdown when it stopped for quota.
- **Notifications** when an agent finishes or an action waits for you at the computer, a **home-screen widget**, and a **Lock Screen / Dynamic Island** card while agents work. With the app closed, iOS checks in the background now and then; there is no push server.
- **Approve with Face ID**: the phone keeps a signing key in its Secure Enclave that only works after Face ID. You allow the phone once on the desktop (*Devices*), and from then on the computer accepts an approval only with a fresh signature for that exact action. Remove the phone there at any time.
- Optional **Face ID app lock**, and a side-by-side layout on **iPad**.

Live frames are encrypted and never stored by the relay; turn the live view off under *Settings → Devices & security* on the desktop.

## The redline

- **The redline does not depend on the mode**: recursive deletes, force pushes, secret files, publishing and privilege changes (HIGH / CRITICAL) always wait for a human: on the desktop, or on a phone you allowed to approve with Face ID. Any paired phone can reject them.
- Three permission modes: **Supervised**, **Auto edits** (default), **Full access**. Every Claude tool call goes through NodeWeare's policy, even calls your own Claude settings would auto-allow; Codex maps onto its OS sandbox (read-only / workspace-write).
- **Zero-knowledge relay**: AES-256-GCM end to end; the key lives only in the pairing link's `#fragment`.
- The admin API binds to `127.0.0.1` and checks local origins; agent-running requests carry an authenticated send time, so stale or replayed requests are refused.
- *Settings → Pairing → Reset pairing* rotates the room key and disconnects every paired device.
- Known limit: every device holding the pairing link shares one room key, so a paired computer could impersonate the phone role. **Give pairing links only to devices you own.**

## Run from source

Requires Node.js ≥ 22.12. On Windows you can also double-click `Start-NodeWeare-Bridge.cmd`.

```bash
npm run setup          # install and build the desktop UI
npm start              # desktop app, this computer only
npm run start:lan      # desktop app, phones on the same LAN can connect
npm run package:win    # portable Windows x64 build in dist/desktop/
npm test               # backend, crypto, security and relay tests
```

Switch between *this computer only* and *trusted LAN* under **More → Devices & phone** in the desktop app (on macOS also in the **Connection** menu); it restarts after you confirm. The headless service is `npm run host` or `npm run host:lan`.

iOS needs Xcode and XcodeGen on macOS:

```bash
cd ios
xcodegen generate
open NodeWeare.xcodeproj
```

See the [iOS README](./ios/README.md) for signing, simulator tests and pairing. Windows cannot compile or sign an IPA; GitHub Actions runs the macOS simulator tests.

<details>
<summary><b>Layout</b></summary>

```
src/
  host-server.mjs        composition root (admin + public listeners)
  host/                  http guard · routes · SSE hub · approval gate · phone bridge
  orchestrator/          conversations (SQLite) · group router · remote PCs
  providers/             local agent discovery + execution (Windows npm-shim aware)
  agents/                progress, plan mode, commands, demo session
  workspace/             checkpoints, edit journal, file browser, git remote
  local-relay.mjs        E2EE WebSocket relay (bounded, replay-safe)
ui/                      desktop UI (React + Vite)       -> web-dist/
desktop/                 Electron desktop shell
ios/                     native SwiftUI iPhone / iPad client + tests
cloud-relay/             optional Cloudflare Worker relay
DESIGN.md                shared design tokens & motion rules
```

</details>

## Credits and license

Designed, built and tested by [@Chris1314520](https://github.com/Chris1314520) together with **Claude** (Anthropic). License boundaries and attributions for upstream projects: [docs/UPSTREAM-REFERENCES.md](./docs/UPSTREAM-REFERENCES.md).

Released under the [MIT](LICENSE) license.
