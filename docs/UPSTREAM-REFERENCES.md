# Upstream Open-Source References & License Boundaries

NodeWeare Bridge v2.0 is an **original MIT-licensed implementation**. During architecture design (December 2026), we studied the following public open-source repositories for design idioms and protocol boundaries without vendoring their source code or infringing their trademarks:

| Repository | License | Architectural Patterns Studied | Strict Boundaries Observed |
|---|---|---|---|
| **[pingdotgg/t3code](https://github.com/pingdotgg/t3code)** | MIT (`TRADEMARK.md` restricts branding) | `packages/provider-core` unified local agent discovery, bring-your-own-subscription auth state reporting (never leaking raw tokens to UI), and multi-provider adapter boundary. | Zero T3 branding/trademarks reused; no Effect-TS monorepo bloat copied. |
| **[milind-soni/OpenMausBot](https://github.com/milind-soni/OpenMausBot)** | Apache-2.0 (`enterprise/` is source-available proprietary) | `server/group-task-state.ts` (DM vs. Group thread state & unread tracking) and `server/group-exec.ts` (Windows `taskkill /PID /T /F` process-tree cleanup & output caps). | **Strictly excluded `enterprise/`**; did not vendor or copy Apache-2.0 files; reimplemented cleanly in MIT. |
| **[leepokai/Codync](https://github.com/leepokai/Codync)** | Apache-2.0 | Remote-control style device listing + local 6-digit approval code (`access.rs`), `@name` group chat turn routing, and explicit per-computer trust boundary. | Studied UX & interaction model only (different language stack: Rust vs. Node/TypeScript). |
