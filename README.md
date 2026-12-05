# NodeWeare v2.2 (MIT)

**One workspace for every AI agent on every computer — with a human on the redline.**
**一个工作台，连起每台电脑上的 AI Agent；高危操作停在红线前，等你批准。**

- **Desktop app** — auto-detects local CLIs (Claude Code, Codex, Gemini, Cursor, Pi, OpenCode, Ollama) and OpenAI-compatible APIs; 1-on-1 chat or multi-agent groups (`@directed` / `coordinator` / `handoff`); pull agents from other PCs over E2EE.
- **Native iOS companion** — SwiftUI, CryptoKit, Keychain, QR scanning, multiple trusted computers, text chat and host-confirmed activity. Sensitive approvals stay on the desktop. See [iOS setup](./ios/README.md).
- **Zero-knowledge relay** — AES-256-GCM end to end; the key lives only in the pairing link's `#fragment`.

## Quick start

Requires Node.js ≥ 22.12 for development. Windows users can double-click `Start-NodeWeare-Bridge.cmd`; the desktop launches as an Electron window, not a browser. Or use the packaged executable.

```bash
npm run setup          # reproducible install + desktop build
npm start              # desktop app, this PC only
npm run start:lan      # desktop app with trusted-LAN relay
npm run package:win    # portable Windows x64 bundle under dist/desktop/
```

Use the desktop's **连接 / Connection** menu to switch between loopback-only and trusted LAN and restart after confirmation. The desktop renderer runs internally on loopback. The headless developer service is still available via `npm run host` or `npm run host:lan`. The legacy web phone client is no longer built or served by default; `/m/` now shows the native-app instruction. The pairing link format remains compatible.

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
mobile/                  legacy uni-app source (optional development fallback)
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

See [iOS README](./ios/README.md) for signing, simulator tests and phone pairing. Windows cannot compile or sign an IPA; GitHub Actions provides a macOS simulator test workflow. The repository retains legacy mobile source for compatibility and optional development experiments only.

See [v2.2 verification and distribution notes](./docs/RELEASE-2.2.md) for the locally tested Windows package, CI workflow and the remaining iOS release checks.

### Optional legacy development

```bash
npm --prefix mobile ci
npm run build:mobile
```

Set `NWB_ENABLE_LEGACY_H5=1` explicitly before starting the local developer service to enable the legacy H5 route. It is excluded from the portable desktop release.

## Security model

- Admin API binds to `127.0.0.1` and checks local request origins and JSON mutations. These checks are not a substitute for a separate authenticated operator session.
- Agent-running requests carry an authenticated send time; the host rejects stale requests and maintains durable task identity to prevent duplicate execution.
- Remote sharing is restricted to the simulator, Ollama and OpenAI-compatible chat providers. Local system-tool CLIs are intentionally local-only until enforceable tool isolation is available. Text-based approval is not a system-tool sandbox.
- Settings → Pairing → **Reset pairing** rotates the room key and disconnects every paired device.
- Known limit: every device holding the pairing link shares one room key, so a paired PC could impersonate the phone role. Give pairing links only to devices you own.

## Verify

```bash
npm test
```

See [docs/UPSTREAM-REFERENCES.md](./docs/UPSTREAM-REFERENCES.md) for license boundaries and attributions.
