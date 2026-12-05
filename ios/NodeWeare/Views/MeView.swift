import SwiftUI

/// Center tab ("我"): Personal companion overview, live workspace telemetry & quick actions.
struct MeView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang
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
        .toolbar(.hidden, for: .navigationBar)
        .alert(lang.t("修改本机昵称", jp: "ニックネームを変更", en: "Edit Display Name"), isPresented: $editingName) {
            TextField(lang.t("输入昵称", jp: "ニックネームを入力", en: "Enter name"), text: $draftName)
            Button(lang.t("保存", jp: "保存", en: "Save")) {
                let cleaned = draftName.trimmingCharacters(in: .whitespacesAndNewlines)
                if !cleaned.isEmpty { nickname = String(cleaned.prefix(24)) }
            }
            Button(lang.t("取消", jp: "キャンセル", en: "Cancel"), role: .cancel) {}
        } message: {
            Text(lang.t(
                "仅保存在本台 iPhone，用于聊天头像与个人主页展示。",
                jp: "この iPhone にのみ保存され、チャットアイコンとマイページに表示されます。",
                en: "Saved locally on this iPhone for your chat avatar and profile header."
            ))
        }
    }

    private func headerBar(palette: AppPalette) -> some View {
        HStack {
            Text(lang.t("我", jp: "マイ", en: "Me"))
                .font(.largeTitle.bold())
                .tracking(-0.4)
                .foregroundStyle(palette.ink)
            Spacer()
            ConnectionStatusPill(connection: workspace.connection)
        }
    }

    private func profileHeroCard(palette: AppPalette) -> some View {
        let hostDisplay = workspace.hostName.isEmpty ? (workspace.selected?.label ?? "") : workspace.hostName
        return ElevatedCard(padding: 20) {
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
                        .accessibilityLabel(lang.t("修改昵称", jp: "ニックネームを変更", en: "Edit Name"))
                    }

                    Text(workspace.selected == nil
                        ? lang.t("未配对桌面主机", jp: "デスクトップ未ペアリング", en: "No Desktop Paired")
                        : lang.t("当前主机：\(hostDisplay)", jp: "接続先：\(hostDisplay)", en: "Host: \(hostDisplay)"))
                        .font(.subheadline)
                        .foregroundStyle(palette.inkSecondary)
                        .lineLimit(1)

                    HStack(spacing: 6) {
                        Image(systemName: "lock.fill")
                            .font(.caption2)
                        Text(lang.t("AES-256-GCM 零知识加密", jp: "AES-256-GCM ゼロ知識暗号化", en: "AES-256-GCM Zero-Knowledge"))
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
                title: lang.t("已配对电脑", jp: "接続 PC", en: "Computers"),
                value: "\(workspace.pairings.count)",
                icon: "desktopcomputer",
                tint: palette.accent,
                palette: palette
            ) { onJumpTab(.devices) }

            metricTile(
                title: lang.t("共享 Agent", jp: "共有 Agent", en: "Agents"),
                value: "\(workspace.agents.count)",
                icon: "bubble.left.and.bubble.right.fill",
                tint: palette.online,
                palette: palette
            ) { onJumpTab(.agents) }

            metricTile(
                title: lang.t("待审红线", jp: "承認待ち", en: "Approvals"),
                value: "\(pendingCount)",
                icon: "exclamationmark.shield.fill",
                tint: pendingCount > 0 ? palette.redline : palette.inkSecondary,
                palette: palette
            ) { onJumpTab(.activity) }
        }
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
        let nextThemeTitle = palette.isDark
            ? lang.t("切换为白天模式", jp: "ライトモードに切替", en: "Switch to Light Mode")
            : lang.t("切换为黑夜模式", jp: "ダークモードに切替", en: "Switch to Dark Mode")

        return ElevatedCard(padding: 0) {
            VStack(spacing: 0) {
                actionRow(
                    icon: "qrcode.viewfinder",
                    iconBg: palette.accent,
                    title: lang.t("扫一扫配对新电脑", jp: "QR で新しい PC をペアリング", en: "Scan QR to Pair Computer"),
                    trailing: lang.t("即时加密", jp: "即時暗号化", en: "Instant E2EE"),
                    palette: palette
                ) { onOpenPair() }

                Divider().overlay(palette.hairline).padding(.leading, 62)

                actionRow(
                    icon: palette.isDark ? "sun.max.fill" : "moon.stars.fill",
                    iconBg: Color(red: 0.44, green: 0.36, blue: 0.92),
                    title: nextThemeTitle,
                    trailing: palette.isDark
                        ? lang.t("深色", jp: "ダーク", en: "Dark")
                        : lang.t("浅色", jp: "ライト", en: "Light"),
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
                    title: lang.t("本次运行消息数", jp: "セッション内メッセージ", en: "Session Messages"),
                    trailing: lang.t("\(totalMessages) 条", jp: "\(totalMessages) 件", en: "\(totalMessages)"),
                    palette: palette
                ) { onJumpTab(.agents) }

                Divider().overlay(palette.hairline).padding(.leading, 62)

                actionRow(
                    icon: "gearshape.fill",
                    iconBg: Color.gray,
                    title: lang.t("外观与系统设置", jp: "外観・言語と設定", en: "Appearance & Settings"),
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
    }

    private func securityPassportCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Label(lang.t("设备安全凭证", jp: "デバイス認証情報", en: "Device Security Credentials"), systemImage: "checkmark.seal.fill")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.ink)
                    Spacer()
                    Text(workspace.awayMode
                        ? lang.t("离席拦截中", jp: "離席ブロック中", en: "Away Guard On")
                        : lang.t("常规模式", jp: "通常モード", en: "Standard"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(workspace.awayMode ? palette.redline : palette.online)
                }

                if let pair = workspace.selected {
                    Text(lang.t("指纹：\(pair.fingerprint)", jp: "指紋：\(pair.fingerprint)", en: "Fingerprint: \(pair.fingerprint)"))
                        .font(.caption.monospaced())
                        .foregroundStyle(palette.inkSecondary)
                        .textSelection(.enabled)
                } else {
                    Text(lang.t(
                        "尚未保存设备密钥。配对后密钥仅存储在本机系统钥匙串中，绝不上传云端。",
                        jp: "デバイス鍵はまだ保存されていません。ペアリング後の鍵はこの端末のキーチェーンにのみ保存されます。",
                        en: "No device key saved yet. Pairing keys stay strictly inside this iPhone's Keychain."
                    ))
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                }
            }
        }
    }
}
