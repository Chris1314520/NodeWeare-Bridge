# 01 · 2026 开发者真实痛点证据与定位矩阵

> 所有结论均基于 2026 年底 Reddit（`r/ClaudeCode`, `r/ClaudeAI`）、GitHub `anthropics/claude-code` Issues、V2EX 与小红书公开讨论核查整理，拒绝臆造伪需求。

---

## 一、已验证的五大高频真痛点（可直接写成视频前 3 秒钩子）

| # | 痛点标签 | 真实社区原声与机制根源 | 我们的精准解法 |
|---|---|---|---|
| **P1** | **自定义中转 API 用不了官方远程控制** | Claude Code 官方 `/remote-control` 强制绑定 `claude.ai` 官方订阅登录，只要环境里设了 `ANTHROPIC_BASE_URL` / API Key / 第三方中转 / Bedrock / Vertex 就直接报错不可用（GitHub 多个高赞 Issue）。国内大量开发者正是靠中转/API Key 跑 Claude Code 与 Codex。 | **完全协议中立**：基于标准 MCP 与 Hook 工作，不管底层跑中转 Claude、Codex、DeepSeek、GLM 还是本地 Ollama，100% 通用。 |
| **P2** | **“保姆式盯终端”与“裸奔跳过权限”的两难** | Reddit 称为 **"The Babysitting Problem"**：长任务跑到一半弹权限确认，人去倒杯水/下楼吃饭，终端就原地干等 1 小时；但开 `--dangerously-skip-permissions` 又怕 AI 一句 `rm -rf` 或 `git push --force` 酿成事故。 | **红线自动分类 + 离席拦截（Away Guard）**：低危命令静默放行，高危命令（或开启离席模式后的中危命令）自动推结构化红线卡片到手机，1 键拒绝并附文字纠正指令。 |
| **P3** | **手机看终端/群聊体验灾难 & 断网失联** | SSH + Tmux / VibeTunnel 在 5 寸手机上看百行 Diff 像“拿显微镜”；微信/飞书机器人截断长代码、多 Agent 刷屏，且个人微信 Hook 时刻面临封号风险；官方 `/rc` 存在假在线绿灯断连、权限弹窗假死 Bug。 | **手机端原生 PWA 结构化卡片**：大按钮、Diff 着色、红线原因标签、断网自动重连 + 密文环形缓存补发，不碰个人微信风控红线。 |
| **P4** | **多设备/多厂商 Agent 互相割裂** | 轻薄本跑 Codex / Claude Code，家里高配台式机有显卡和完整环境，但官方远程只能控自家单机，没法让 Agent A 把重任务结构化交接给另一台机器的 Agent B。 | **标准 MCP 7 工具跨机接力**：`nw_list_peers` + `nw_delegate_task` + `nw_poll_inbox` + `nw_complete_task`，带 SQLite UUIDv4 幂等账本，断网重发绝不重复执行。 |
| **P5** | **代码隐私担忧（不敢用明文中转）** | 开发者极度抗拒把公司代码、Diff、命令明文发到陌生的第三方 SaaS 服务器或 IM 群。 | **零知识端到端加密（AES-256-GCM）**：密钥只在扫码 URL 的 `#fragment` 与本机浏览器里，进页即从地址栏抹除，中继服务器全程只能看到密文。 |

---

## 二、目标客户画像（先打最容易付费的 1,000 人）

1. **核心种子人群（国内首发）**：
   - 使用 **Claude Code / Codex / Cursor + 中转 API** 的独立开发者、全栈工程师、AI 副业玩家、计算机研究生/科研人员。
   - **典型付费触发瞬间**：人离开电脑前顺手开「离席拦截」，手机扫一眼防 AI 乱改代码；或想用低门槛方式打通多台设备上的 Agent。
   - **付费心理**：极其反感“每周 8 元到期清零”的消耗焦虑；对 **¥9.9 永久 5,000 次加油包** 几乎零犹豫（一杯瑞幸的价格买断长期安心）。
2. **海外高净值人群（Month 2 放量）**：
   - Reddit `r/ClaudeCode`、`r/LocalLLaMA`、X 上热衷 Vibe Coding、自建 Homelab / Mac Mini + 笔记本双机协作的开发者。
   - 习惯 **\$4.9/月** 或 **\$4.9 永久早鸟包**（Paddle 信用卡/Apple Pay 一键付款），且对 **MIT 开源客户端 + Zero-Knowledge E2EE** 高度买单。

---

## 三、核心定位差异化一句话（所有渠道保持一致）

- **中文**：`开源端到端加密的跨机 AI 协作桥 & 手机红线审批台——不挑中转 API，Codex / Claude Code 通用。`
- **English**：`Zero-knowledge E2EE MCP bridge & 1-tap mobile redline approval gate for Claude Code, Codex & local agents — works with any API/relay.`
