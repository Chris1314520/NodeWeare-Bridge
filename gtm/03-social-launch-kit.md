# 03 · 四平台首发文案与社区转化套件（直接复制即发）

> 所有文案均严格贴合各平台调性：**小红书重痛点+可视化对比、抖音重 45 秒反差演示、X 重 Build-in-Public + 架构硬核、V2EX/Reddit 重克制开源真诚分享（严防广告删帖）**。

---

## 一、小红书首发图文笔记（5 张图结构 + 正文 + 置顶评论）

### 备选标题（推荐 A/B 测第一个）
1. `用中转 API 跑 Claude Code 连不上远程？我手搓了个手机一键审批台`
2. `救命！AI 写代码差点帮我强推删库，做了个手机红线拦截器（开源）`
3. `终于不用当终端保姆了！Codex / Claude Code 跨电脑协作+手机审批`

### 5 张配图建议（全部可直接从本项目界面截屏！）
- **图 1（封面）**：深色模式手机画面，大号红边 `CRITICAL` 卡片显示 `git push --force origin main && rm -rf ./dist`，配大字标题：**《AI 差点删库，手机 1 秒拦住了》**。
- **图 2（痛点对比表）**：直接截 [web/index.html](file:///d:/Code/claude%20code/工作台/Gemini%20WorkSpace/NodeWeare-Bridge/web/index.html) 的四列对比表（为什么不是官方 `/rc`、VibeTunnel 或微信机器人）。
- **图 3（30 秒接入图）**：展示 `npm run start:tunnel` 终端二维码 + 手机扫码秒连，标红重点：**“支持任意中转 API / 国产模型 / 无需公网 IP”**。
- **图 4（跨机节点图）**：截手机 PWA「在线节点」页，展示笔记本 `Codex` 和台式机 `GPU Worker` 实时互联。
- **图 5（零知识加密原理图）**：极简三步图：`密钥只留本机与扫码 #fragment → AES-256-GCM 密文转发 → 服务器看不到一行代码`。

### 正文文案
> 最近天天用 Claude Code 和 Codex 跑长任务，遇到两个巨折磨的痛点：
> 1️⃣ 人离开工位去倒水，AI 卡在确认命令干等一小时；开跳过权限模式吧，又天天提心吊胆怕它一把 `rm -rf` 或强推主分支。
> 2️⃣ 官方 Remote Control 强制官方订阅登录，用中转 API（`ANTHROPIC_BASE_URL`）直接报错连不上；而且只能控自家一个工具，两台电脑之间没法协作。
>
> 干脆自己手搓了一个开源端到端加密桥 **NodeWeare Bridge**：
> ✅ **不挑 API**：中转 Key、Codex、Claude Code、Cursor、本地模型全通过标准 MCP 接入
> ✅ **手机红线一键审批**：内置危险命令识别 + Claude Code Hook，高危操作秒推手机 PWA（免装 App），点一下「拒绝」还能直接附一句“先跑测试再提交”让 AI 自动改方案
> ✅ **离席拦截模式**：出门前手机点开开关，低危放行、中高危全拦住等你拍板
> ✅ **跨电脑接力**：笔记本 AI 可以安全把重任务派给家里台式机 Agent，UUID 幂等防断网重复执行
> ✅ **端到端 AES-256-GCM 加密**：密钥永不上云，服务器全程只过密文
>
> 本地开源免费！想体验或一起共创功能的同学，去 GitHub 搜项目名 **NodeWeare Bridge**，或者进主页粉丝群聊你最怕 AI 误操什么命令👇
>
> `#AI编程 #ClaudeCode #Codex #独立开发者 #一人公司 #VibeCoding #效率工具`

### 置顶评论与防限流红线（必读！防被系统静默吞评）
> **⚠️ 抖音 / 小红书防封防吞评铁律**：公域评论区和私信**绝对不要直接发网址（`github.com`）、二维码图片、微信号或“9.9 元/购买”字样**（极易变成仅自己可见或触发账号限流）。统一引导去 **GitHub 搜英文名 `NodeWeare Bridge`**，并开启抖音/小红书自带的**官方粉丝群**在群公告内放完整指引！
>
> **合规置顶评论话术**：`源码已 MIT 开源，直接搜项目名 NodeWeare Bridge 就能跑起来！大家平时主力用 Claude Code 还是 Codex？最想让我加什么跨机功能，直接留言或进主页群点菜，前 50 位共创同学送长期云端体验包！`

---

## 二、X (Twitter) 英文首发 Thread（5 条连发，配 30 秒 MP4/GIF）

**Tweet 1 (Hook + 30s Demo Video)**
> Claude Code `/remote-control` breaks the moment you use a custom `ANTHROPIC_BASE_URL` or API key.
>
> And running `--dangerously-skip-permissions` while away from your desk is playing Russian roulette with `git push --force` and `rm -rf`.
>
> So I built **NodeWeare Bridge** — an open-core, zero-knowledge E2EE MCP bridge & 1-tap mobile approval gate for Codex, Claude Code & local agents.
>
> Watch it catch a force-push on my phone in real time 👇 [attach 30s demo clip]

**Tweet 2 (How it works — 3 bullets)**
> What makes it different from SSH/VibeTunnel or IM bots:
> • Works with ANY API key, relay, Codex, Claude Code, Cursor, or local GPU worker (standard MCP + drop-in `PreToolUse` hook)
> • Structured mobile risk cards (`LOW` → `CRITICAL`) + 1-tap Approve / Reject with text guidance — no squinting at raw terminal scrollback
> • Idempotent SQLite UUIDv4 task ledger: reconnects never double-execute

**Tweet 3 (Zero-Knowledge Security)**
> I wouldn't send my code diffs in plaintext through a random SaaS either.
>
> Your 256-bit AES-GCM room key lives strictly inside the QR pairing URL `#fragment` (never transmitted to HTTP servers) and gets scrubbed from the URL bar on load.
>
> The relay (local or Cloudflare Durable Objects) only routes opaque ciphertext.

**Tweet 4 (Cross-Machine Handoff)**
> Bonus: because it speaks standard MCP (`nw_list_peers`, `nw_delegate_task`, `nw_request_approval`), your laptop's Codex can safely delegate heavy test/GPU jobs to another machine's agent — optionally gated by your phone's 1-tap approval.

**Tweet 5 (Open Core + CTA)**
> Local client, MCP server & Claude hook are MIT open-source.
>
> Try it in 60 seconds (`npm run start:tunnel` -> scan QR):
> 🔗 GitHub: `<YOUR_GITHUB_REPO_URL>`
>
> For zero-config global cloud relay (Cloudflare edge), I'm offering a **$4.9 Early Bird 5,000-task pack that NEVER expires** (no weekly/monthly waste anxiety).
>
> Reply with what command you're most terrified of an agent running while you're grabbing coffee ☕

---

## 三、V2EX（`/go/create` 创造者节点）& Reddit（`r/ClaudeCode` / `r/ClaudeAI`）发帖模板

### V2EX 标题与正文要点
- **标题**：`[开源] 做了个兼容中转 API 的跨机 AI Agent MCP 桥 + 手机红线一键审批台（AES-256 端到端加密）`
- **正文原则**：直接贴架构图 + `npm run start:tunnel` 3 步体验方式 + 诚实说明免费边界（MIT 本地开源，公网中继用 Cloudflare Durable Objects 托管，每月 1,000 加密帧免费，超出提供 ¥9.9 永久不过期加油包），主动求 V 友拍砖安全边界设计（V2EX 极度欣赏真诚、代码干净、敢坦白取舍的开发者）。

### Reddit (`r/ClaudeCode` / `r/codex`) 标题与原则
- **标题**：`Show & Tell: Open-source E2EE mobile approval gate & multi-machine MCP bridge for Claude Code / Codex (works with custom ANTHROPIC_BASE_URL)`
- **发帖守则**：放 GitHub 链接为主，**正文前 80% 只讲开源工具如何解决 `ANTHROPIC_BASE_URL` + away-from-desk approval 痛点**，只在最后一行轻描淡写提一句可选托管中继，避免触发社区自推广删帖规则。

---

## 四、YouTube / B 站 5 分钟实操教程大纲（长尾搜索流量复利）

- **标题**：`如何安全离开电脑让 Claude Code / Codex 自动写代码？开源端到端加密手机审批台 + 跨电脑 MCP 实战`
- **分段**：
  1. `00:00–00:45` 实景演示：手机拦截 `git push --force` 并指挥改写 + 跨节点跑测试。
  2. `00:45–01:45` 拆解为什么官方 `/remote-control` 在中转 API 和多机场景下会失效。
  3. `01:45–03:30` 手把手安装：克隆仓库 → `npm run start:tunnel` 扫码 → `init-mcp` 配置进 Codex & Claude Code Hook。
  4. `03:30–04:30` 硬核加餐：展示浏览器 WebCrypto + Cloudflare Workers Durable Objects 零知识加密代码（建立技术信任感，直接提升付费转化）。
  5. `04:30–05:00` 简介区放 GitHub、早鸟永久包链接和共创群入口。
