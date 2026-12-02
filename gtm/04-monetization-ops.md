# 04 · 商业变现、低成本部署与 30 天复利运营手册

---

## 一、零研发成本收款上线指南（Day 5–10 就能收真钱）

> [!CAUTION]
> **2026 关键避坑**：Lemon Squeezy 已停止新用户注册并计划 2027-03-31 停服，**不要接 Lemon Squeezy**；纯国内个人身份无法直接申请微信官方商户号。先用**卡密自动发货（面包多/爱发电）+ 海外 Paddle（MoR）**，零营业执照即可合法启动收款！

### 1. 生成可自动发货的 HMAC-SHA256 签名兑换码
先准备一个 ≥24 位随机签名密钥（**绝对不要提交到 Git！**），存入本地密码管理器，并通过 `wrangler secret put NWB_REDEEM_SECRET` 写入 Cloudflare Worker：

```bash
# 生成 50 个 ¥9.9 永久 5,000 次跨机任务加油包兑换码
node ./bin/nw-bridge.mjs codes --sku PACK5K --count 50 --secret "<你的生产密钥>" --out redeem-codes-PACK5K.txt

# 生成 30 个 Pro 月卡兑换码
node ./bin/nw-bridge.mjs codes --sku PRO30D --count 30 --secret "<你的生产密钥>" --out redeem-codes-PRO30D.txt
```

### 2. 面包多 / 爱发电 商品上架文案（直接复制）

#### 商品 1（主推破冰单品）：`NodeWeare Bridge 早鸟加油包｜5,000 次公网加密中继（永不过期）`
- **定价**：**¥9.9**（原价 ¥19.9，早鸟限量 100 份）
- **发货方式**：上传 `redeem-codes-PACK5K.txt` 开启**平台自动发卡密**（每单自动发 1 行 `NWB-PACK5K-...`）。
- **商品介绍**：
  > 专为 Claude Code / Codex / Cursor / 本地 Agent 打造的端到端加密公网中继额度包。
  > - 包含 **25,000 条端到端加密转发帧**（折合约 **5,000 次完整跨机任务/手机审批往返**）
  > - **永久有效，绝不按周或按月清零**，轻度用户可用大半年，彻底告别消耗焦虑
  > - 兼容任意中转 API Key 与国产模型，服务器零明文日志（AES-256-GCM）
  > - **使用方式**：下单自动获取 `NWB-PACK5K-...` 兑换码 → 打开手机 NodeWeare PWA「额度兑换」页粘贴提交即秒到账！
  > - 售后与共创群：购买后加微信/进内测群，优先响应你的新功能需求。

#### 商品 2（高频重度用户）：`NodeWeare Bridge Pro 早鸟月卡｜30 天不限次全球加密中继`
- **定价**：**¥9.9 / 月**（早鸟锁定价，后期涨至 ¥14.9/月）
- **发货方式**：上传 `redeem-codes-PRO30D.txt` 自动发卡密。

### 3. 海外收款（Month 2 启动）：Paddle（MoR）
1. 注册 [Paddle](https://www.paddle.com/)（支持中国个人身份证/护照 KYC，Paddle 作为代理商户自动代缴全球 VAT/GST，标准费率 `5% + $0.50`）。
2. 创建 2 个海外产品：`PACK5K`（\$4.9 一次性永久包）、`PRO30D`（\$4.9/月 订阅）。
3. 在 Paddle Checkout 传入 `custom_data: { roomId, sku }`，Webhook 指向 `https://<your-worker>/api/webhooks/paddle`，并用 `npx wrangler secret put PADDLE_WEBHOOK_SECRET` 填入签名密钥——后端已在 [cloud-relay/src/index.ts](file:///d:/Code/claude%20code/工作台/Gemini%20WorkSpace/NodeWeare-Bridge/cloud-relay/src/index.ts) 写好验签与防重入发放逻辑！

---

## 二、Cloudflare 生产部署与国内直连必做配置（起步 ¥7 域名，规模化 \$5/月）

> [!IMPORTANT]
> **国内 4G/5G 直连必做（防退费头号关键点）**：中国大陆移动网络普遍污染阻断 Cloudflare 默认的 `*.workers.dev` 域名。**正式向国内抖音/小红书用户收款前，必须花 ¥7~¥50/年注册一个干净自定义域名接入 Cloudflare DNS**，将中继绑定到 `relay.你的域名`、将 PWA 绑定到 `app.你的域名`，即可大幅恢复国内蜂窝网直连可用性！

```bash
# 1. 部署全球零知识 E2EE 中继 Worker + Durable Objects
cd cloud-relay
npm install
npx wrangler login
npx wrangler secret put NWB_REDEEM_SECRET   # 粘贴你的生产签名密钥
npx wrangler deploy
# 在 Cloudflare 后台 -> Workers -> Triggers -> Custom Domains 绑定 relay.<你的域名>

# 2. 部署官网 Landing Page + 手机 PWA 到 Cloudflare Pages（永久免费、不限流量）
cd ..
npx wrangler pages deploy ./web --project-name nodeweare-bridge
# 在 Cloudflare Pages -> Custom domains 绑定 app.<你的域名>
```

### 附：开启手机锁屏响铃唤醒（Bark / ntfy.sh / 飞书机器人，零明文泄露）
由于手机锁屏切后台 30 秒后系统会冻结网页，已内置零知识脱敏唤醒推送（只推 `"NodeWeare · CRITICAL Approval Needed"`，**绝不含任何代码或命令**）：
- **iOS 推荐免费装 App Store 的 `Bark`**：复制 Bark 推送链接，启动时加 `--notify-url https://api.day.app/<你的BarkKey>`（或设环境变量 `NWB_NOTIFY_URL`），锁屏也能秒响时间敏感通知！
- **安卓 / 团队推荐**：同样支持 `https://ntfy.sh/<你的频道>` 或飞书群自定义机器人 Webhook 地址。

> **国内低延迟升级时机**：不要提前买服务器！等国内实收满 **20 单（回款 ≥ ¥200）** 后，再花 **¥38~¥60/年** 买一台国内轻量云（阿里云/腾讯云 2C2G）+ 走 ICP 备案，部署同一份 `src/local-relay.mjs` 作为国内直连中继节点。

---

## 三、单品财务模型与单位经济效益（Unit Economics）

| 规模阶段 | 付费用户数 | 月均收入 | 基础设施成本 | 毛利率 | 关键动作 |
|---|---|---|---|---|---|
| **验证期 (M1)** | 10~30 单（¥9.9） | ¥100 ~ ¥300 | **¥0**（CF Free Tier：10 万请求/天 + Pages 免费） | **~94%**（仅扣面包多 6% 抽佣） | 验证真实付费意愿 + 拉种子共创群 |
| **破冰期 (M2)** | 100 付费（国内+海外） | ¥1,500 ~ ¥3,500 | **\$5/月**（CF Paid：100 万请求 + 20:1 WS 入站折扣） | **>90%** | 开源冲 Star + X/Reddit/V2EX 导流 + 接 Paddle |
| **复利期 (M3+)** | 300 个人 + 15 团队 | ¥6,000 ~ ¥12,000 | **\$5/月 CF + ¥50/年国内轻量云** | **>92%** | 推 Team 版（飞书/企微审批）+ 用沉淀流量池推第二产品 |

---

## 四、30 天可复现 + 可复利执行日历（每周仅需 6–8 小时）

| 周期 | 核心目标 | 具体动作 | 硬性 Gate 指标（数据驱动决策） |
|---|---|---|---|
| **Day 1–3** | **推 GitHub + 首发实拍测需求** | ① 建公开 GitHub 仓库推入本项目；② 按 `02-video-scripts-45s.md` 拍脚本 A（45 秒）；③ 同步发 **抖音 + 小红书 + X**；④ 建腾讯问卷/微信群承接内测报名。 | **Gate 0**：72 小时内跨平台 **≥30 条真实评论/私信/Star** → 进下一周；若不足，立刻换脚本 B（主打“中转 API 连不上官方远程”）重测！ |
| **Day 4–7** | **上线云中继 + 收第一笔陌生人的钱** | ① 5 分钟跑通 Cloudflare Workers + Pages 部署；② 上架面包多/爱发电 ¥9.9 永久包 + ¥9.9 早鸟月卡；③ 发 V2EX `/go/create` + Reddit `r/ClaudeCode`。 | **Gate 1**：跑通真实手机 4G + 电脑联调，拿到 **首笔陌生人付费订单**！ |
| **Week 2** | **花叔式评论区共创飞轮** | ① 拉进群的 20~50 个种子用户调研最痛缺失点（例如：飞书 Webhook 通知 / 多机文件摘要 / Windows 托盘图标）；② 48 小时做出 2 个高呼声需求；③ 拍脚本 C（迭代日志短视频）再发 4 平台。 | **Gate 2**：累计 **≥10 笔陌生人付费** 且次周仍有 ≥5 名用户真实活跃使用。 |
| **Week 3–4** | **海外放量 + 复利沉淀** | ① 拍 1 条 5 分钟 B站/YouTube 深度实操教程（承接长尾搜索）；② 注册 Paddle 跑通 \$4.9 英文结账；③ 上 Product Hunt / Hacker News Show HN；④ 复盘哪条渠道 ROI 最高，把 80% 精力聚焦到前 2 个最高转化渠道。 | **Gate 3**：月收入破 ¥1,500 或 GitHub Star 破 300 → 启动国内轻量云节点与 Team 版飞书/企微审批卡片。 |
