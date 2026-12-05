import SwiftUI

/// Center tab ("我"): Personal companion overview, live workspace telemetry & quick actions.
struct MeView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @AppStorage("nw.nickname") private var nickname = "Chris"
    @AppStorage("nw.appearance") private var appearanceRaw = AppAppearance.system.rawValue

    let onJumpTab: (AppTab) -> Void
    let onOpenPair: () -> Void

    @State private var editingName = false
    @State private var draftName = ""

    private var pendingCount: Int {
        workspace.activity.filter { $0.kind == "approval" && $0.state == "pending" }.count
    }

    private var totalMessages: Int {
        workspace.threads.values.reduce(0) { $0 + $1.count }
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        ScrollView {
            VStack(spacing: 16) {
                headerBar(palette: palette)
                profileHeroCard(palette: palette)
                telemetryStrip(palette: palette)
                quickActionsCard(palette: palette)
                securityPassportCard(palette: palette)
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, AppMetrics.tabBarBottomClearance)
        }
        .trackVerticalScrollDepth()
        .background(palette.canvas.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
        .alert("修改本机昵称", isPresented: $editingName) {
            TextField("输入昵称", text: $draftName)
            Button("保存") {
                let cleaned = draftName.trimmingCharacters(in: .whitespacesAndNewlines)
                if !cleaned.isEmpty { nickname = String(cleaned.prefix(24)) }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("仅保存在本台 iPhone，用于聊天头像与个人主页展示。")
        }
    }

    private func headerBar(palette: AppPalette) -> some View {
        HStack {
            Text("我")
                .font(.largeTitle.bold())
                .tracking(-0.4)
                .foregroundStyle(palette.ink)
            Spacer()
            ConnectionStatusPill(connection: workspace.connection)
        }
    }

    private func profileHeroCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 20) {
            HStack(spacing: 16) {
                InteractiveSpinningLogoMark(size: 62, showFrame: true, accessibilityID: "me-interactive-logo")

                VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 8) {
                        Text(nickname)
                            .font(.title3.bold())
                            .foregroundStyle(palette.ink)
                        Button {
                            draftName = nickname
                            editingName = true
                        } label: {
                            Image(systemName: "pencil")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.inkSecondary)
                                .frame(width: 28, height: 28)
                                .background(palette.surfaceMuted, in: Circle())
                        }
                        .buttonStyle(SpringPressButtonStyle(scale: 0.88))
                        .accessibilityLabel("修改昵称")
                    }

                    Text(workspace.selected == nil ? "未配对桌面主机" : "当前主机：\(workspace.hostName.isEmpty ? (workspace.selected?.label ?? "") : workspace.hostName)")
                        .font(.subheadline)
                        .foregroundStyle(palette.inkSecondary)
                        .lineLimit(1)

                    HStack(spacing: 6) {
                        Image(systemName: "lock.fill")
                            .font(.caption2)
                        Text("AES-256-GCM 零知识加密")
                            .font(.caption.weight(.medium))
                    }
                    .foregroundStyle(palette.accent)
                }
                Spacer(minLength: 0)
            }
        }
    }

    private func telemetryStrip(palette: AppPalette) -> some View {
        HStack(spacing: 10) {
            metricTile(
                title: "已配对电脑",
                value: "\(workspace.pairings.count)",
                icon: "desktopcomputer",
                tint: palette.accent,
                palette: palette
            ) { onJumpTab(.devices) }

            metricTile(
                title: "共享 Agent",
                value: "\(workspace.agents.count)",
                icon: "bubble.left.and.bubble.right.fill",
                tint: palette.online,
                palette: palette
            ) { onJumpTab(.agents) }

            metricTile(
                title: "待审红线",
                value: "\(pendingCount)",
                icon: "exclamationmark.shield.fill",
                tint: pendingCount > 0 ? palette.redline : palette.inkSecondary,
                palette: palette
            ) { onJumpTab(.activity) }
        }
        .curvedScrollDepthBlur()
    }

    private func metricTile(
        title: String,
        value: String,
        icon: String,
        tint: Color,
        palette: AppPalette,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 10) {
                Image(systemName: icon)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(tint)
                    .frame(width: 32, height: 32)
                    .background(tint.opacity(palette.isDark ? 0.20 : 0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                Text(value)
                    .font(.title2.bold().monospacedDigit())
                    .foregroundStyle(palette.ink)

                Text(title)
                    .font(.caption)
                    .foregroundStyle(palette.inkSecondary)
                    .lineLimit(1)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(palette.surface)
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(palette.hairline, lineWidth: 0.75))
                    .shadow(color: palette.cardShadow, radius: 10, y: 4)
            )
        }
        .buttonStyle(SpringPressButtonStyle(scale: 0.95))
    }

    private func quickActionsCard(palette: AppPalette) -> some View {
        let nextThemeTitle = palette.isDark ? "切换为白天模式" : "切换为黑夜模式"
        return ElevatedCard(padding: 0, scrollDepthBlur: false) {
            VStack(spacing: 0) {
                actionRow(
                    icon: "qrcode.viewfinder",
                    iconBg: palette.accent,
                    title: "扫一扫配对新电脑",
                    trailing: "即时加密",
                    palette: palette
                ) { onOpenPair() }

                Divider().overlay(palette.hairline).padding(.leading, 62)

                actionRow(
                    icon: palette.isDark ? "sun.max.fill" : "moon.stars.fill",
                    iconBg: Color(red: 0.44, green: 0.36, blue: 0.92),
                    title: nextThemeTitle,
                    trailing: palette.isDark ? "深色" : "浅色",
                    palette: palette
                ) {
                    withAnimation(.easeInOut(duration: 0.25)) {
                        appearanceRaw = palette.isDark ? AppAppearance.light.rawValue : AppAppearance.dark.rawValue
                    }
                }

                Divider().overlay(palette.hairline).padding(.leading, 62)

                actionRow(
                    icon: "message.fill",
                    iconBg: palette.online,
                    title: "本次运行消息数",
                    trailing: "\(totalMessages) 条",
                    palette: palette
                ) { onJumpTab(.agents) }

                Divider().overlay(palette.hairline).padding(.leading, 62)

                actionRow(
                    icon: "gearshape.fill",
                    iconBg: Color.gray,
                    title: "外观与系统设置",
                    trailing: nil,
                    palette: palette
                ) { onJumpTab(.settings) }
            }
        }
    }

    private func actionRow(
        icon: String,
        iconBg: Color,
        title: String,
        trailing: String?,
        palette: AppPalette,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: icon)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(width: 34, height: 34)
                    .background(iconBg, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                Text(title)
                    .font(.body.weight(.medium))
                    .foregroundStyle(palette.ink)

                Spacer()

                if let trailing {
                    Text(trailing)
                        .font(.subheadline)
                        .foregroundStyle(palette.inkSecondary)
                }

                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(palette.inkTertiary)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 54)
            .contentShape(Rectangle())
        }
        .buttonStyle(SpringPressButtonStyle(scale: 0.98))
        .curvedScrollDepthBlur(maxBlur: 8.5, maxScaleDrop: 0.03)
    }

    private func securityPassportCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Label("设备安全凭证", systemImage: "checkmark.seal.fill")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.ink)
                    Spacer()
                    Text(workspace.awayMode ? "离席拦截中" : "常规模式")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(workspace.awayMode ? palette.redline : palette.online)
                }

                if let pair = workspace.selected {
                    Text("指纹：\(pair.fingerprint)")
                        .font(.caption.monospaced())
                        .foregroundStyle(palette.inkSecondary)
                        .textSelection(.enabled)
                } else {
                    Text("尚未保存设备密钥。配对后密钥仅存储在本机系统钥匙串中，绝不上传云端。")
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                }
            }
        }
    }
}
