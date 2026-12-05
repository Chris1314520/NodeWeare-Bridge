# NodeWeare v2.2 开发验收（2026-12-05）

## 交付物

- Windows x64 便携包：`dist/desktop/NodeWeare-win32-x64/NodeWeare.exe`。分发时须保留整个目录，不能单独复制 exe。
- 原生 iOS 工程：`ios/project.yml`、`ios/NodeWeare/`，在 macOS 使用 XcodeGen 生成工程后用 Xcode 构建。
- 旧的 uni-app / H5 手机端已在 v2.2 删除（提交 21cea86），手机端只保留原生 iOS。
- Windows 和 macOS GitHub Actions 工作流已配置，尚未在远程 CI 执行。

## 本机验收结果

| 项目 | 结果 |
| --- | --- |
| TypeScript 编译、Vite 生产构建 | 通过 |
| Electron Windows x64 便携打包 | 通过 |
| 启动打包后的 EXE（隔离配置，纯本机） | 通过，应用版本 2.2.0 |
| 桌面工作台、模拟 Agent 聊天、置顶、重命名、切换保留草稿、Ctrl+K 搜索 | 通过 |
| Markdown 导出 | 通过，导出内容包含发送文本与模拟回复 |
| 950×700 窗口 | 通过，未发现横向溢出 |
| 本机/模拟远程单聊及混合群组、持久存储 | 现有正常业务测试通过 |
| 手机快照分批、当前请求关联 ID 与完成标志 | 通过，本地真实加密中继与模拟客户端验证 |
| iOS 固定密文测试样本 / plist | Node 端固定 AES-GCM/HMAC 测试向量核对、plist 静态解析通过 |
| iOS Xcode 编译、模拟器及实机扫码 | 尚未验证；当前电脑为 Windows |

开发测试使用模拟 Agent 与独立临时配置，没有发送付费模型请求。便携包包含运行时和 UI，不包含用户配置、会话、环境文件或 iOS 工程。Windows 便携包未经发行签名。

## 发布边界

- 桌面默认只开放本机。用户在菜单中明确切换可信局域网模式后才允许局域网配对，管理 API 依然保持本机。
- 远程共享仅限显式共享的纯文本 Agent；本机 CLI、工具执行及敏感批准保留在电脑端。
- 配对二维码含共享房间密钥，仅用于可信设备。重置配对会撤销所有旧链接，暂未实现逐设备身份认证。
- `npm run package:win` 会覆盖 `dist/desktop/` 下的同名旧包；要保留旧版，请在重新打包前先把它移走或改名。
- iOS 真机交付需要 macOS/Xcode、自己的开发者签名与实际局域网连接验收；不得把尚未编译的源代码当作已签名 IPA。
