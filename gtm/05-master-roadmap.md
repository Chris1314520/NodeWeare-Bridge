# 05 · NodeWeare Bridge 商业项目进度看板（活文档）

> 更新时间：2026-12-02 · 本文件随每阶段真实数据持续滚动修订。

## 已完成里程碑（本轮自动化构建与验证）
- [x] **市场与竞品深度调研**：确认 2026 年底 Claude `/rc` 不支持自定义 `ANTHROPIC_BASE_URL`、VibeTunnel/Omnara 免费红海化、Lemon Squeezy 关停倒计时、Cloudflare Durable Objects 20:1 WS 休眠成本优势。
- [x] **产品定位与商业重构**：确定「NodeWeare Bridge（开源跨机 MCP 桥 + 手机红线一键审批台）」定位；否决“8 元/周清零”，落地「Free + ¥9.9 永久 5,000 次加油包 + ¥9.9 早鸟月卡 / \$4.9 海外月卡 + Team」。
- [x] **完整核心工程构建**：
  - 端到端加密引擎（Node ↔ Browser WebCrypto AES-256-GCM 字节级兼容 + URL `#fragment` 密钥防泄漏）
  - 确定性红线风险分类器（拦截 `rm -rf`、`git push --force`、`DROP TABLE`、密钥读取等）
  - SQLite UUIDv4 幂等账本（防断网重复执行 + 409 冲突保护）
  - 标准 7 工具 MCP stdio 服务端 + Claude Code `PreToolUse` 自动拦截 Hook
  - 本地零知识 E2EE 中继 + `cloudflared` 一键 HTTPS 隧道 + 终端二维码配对
  - 手机端双语 PWA 审批台 + 产品官网 Landing Page
  - 生产级 Cloudflare Workers + Durable Objects（WebSocket 休眠 + 全局防双花 `RedeemRegistry` + Paddle Webhook 验签）
- [x] **45 秒实拍 Demo 导演模式 + 完整四平台 GTM 与收款运营手册**。

## 下一步立刻交接给 Chris 的 4 个轻动作（总耗时约 20 分钟）
1. **真机体验 3 分钟**：双击 `Start-NodeWeare-Bridge.cmd`，用手机扫二维码打开 PWA；再另开终端跑 `npm run demo`，亲手点一次手机「拒绝」和「批准」。
2. **拍 45 秒首发视频（10 分钟）**：照着 `gtm/02-video-scripts-45s.md` 的脚本 A 录屏 + 手举手机实拍。
3. **推 GitHub + 发四平台（5 分钟）**：用 `gh repo create` 推送本项目为公开仓库，按 `gtm/03-social-launch-kit.md` 同步发抖音、小红书、X。
4. **看 72 小时 Gate 0 数据**：把评论区高赞吐槽/问题截屏丢回给我，我 48 小时内帮你做进 v1.1 并一起上线 Cloudflare 云中继与面包多收款！
