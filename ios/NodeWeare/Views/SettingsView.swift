import SwiftUI

/// Final tab ("设置"): Day/Night theme switcher, CN/JP/EN language switcher, Liquid Glass toggles & vault management.
struct SettingsView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang

    @AppStorage("nw.appearance") private var appearanceRaw = AppAppearance.system.rawValue
    @AppStorage("nw.language") private var languageRaw = AppLanguage.cn.rawValue
    @AppStorage("nw.haptics") private var hapticsEnabled = true
    @AppStorage("nw.splash") private var splashEnabled = true
    @AppStorage(AppLock.storageKey) private var appLockEnabled = false
    @AppStorage(AgentWatch.notifyKey) private var notifyEnabled = false
    @AppStorage(AgentWatch.liveActivityKey) private var liveActivityEnabled = true

    let onReplaySplash: () -> Void

    @State private var confirmClearAll = false

    private var appearanceBinding: Binding<AppAppearance> {
        Binding(
            get: { AppAppearance(rawValue: appearanceRaw) ?? .system },
            set: { appearanceRaw = $0.rawValue }
        )
    }

    private var languageBinding: Binding<AppLanguage> {
        Binding(
            get: { AppLanguage(rawValue: languageRaw) ?? .cn },
            set: { languageRaw = $0.rawValue }
        )
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        ScrollView {
            VStack(spacing: 16) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(lang.t("设置", jp: "設定", en: "Settings"))
                            .font(.largeTitle.bold())
                            .tracking(-0.4)
                            .foregroundStyle(palette.ink)
                        Text(lang.t("外观主题、语言切换与触感交互偏好", jp: "外観テーマ・言語切替・触覚フィードバック設定", en: "Appearance, language & tactile preferences"))
                            .font(.footnote)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer()
                }

                appearanceCard(palette: palette)
                languageCard(palette: palette)
                motionAndHapticsCard(palette: palette)
                alertsCard(palette: palette)
                privacyCard(palette: palette)
                connectionAndVaultCard(palette: palette)
                aboutCard(palette: palette)
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, AppMetrics.tabBarBottomClearance)
        }
        .toolbar(.hidden, for: .navigationBar)
        .confirmationDialog(
            lang.t("清空所有已保存电脑？", jp: "保存済みの PC をすべて削除しますか？", en: "Clear All Saved Computers?"),
            isPresented: $confirmClearAll,
            titleVisibility: .visible
        ) {
            Button(lang.t("清空全部配对", jp: "すべて削除", en: "Clear All Pairings"), role: .destructive) {
                for pair in workspace.pairings {
                    workspace.remove(pair)
                }
            }
            Button(lang.t("取消", jp: "キャンセル", en: "Cancel"), role: .cancel) {}
        } message: {
            Text(lang.t(
                "仅删除本台 iPhone 钥匙串内的配对记录，电脑端数据保持不变。",
                jp: "この iPhone のキーチェーンにあるペアリングのみ削除されます。PC 側のデータはそのまま残ります。",
                en: "Removes only the pairings stored in this iPhone's Keychain. Desktop data remains untouched."
            ))
        }
    }

    private func appearanceCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            VStack(alignment: .leading, spacing: 14) {
                Label(lang.t("外观模式", jp: "外観モード", en: "Appearance"), systemImage: palette.isDark ? "moon.stars.fill" : "sun.max.fill")
                    .font(.headline)
                    .foregroundStyle(palette.ink)

                LiquidGlassSegmentedControl(
                    options: AppAppearance.allCases,
                    selection: appearanceBinding,
                    title: { $0.title(for: lang) },
                    icon: { $0.icon },
                    accessibilityID: { "theme-\($0.rawValue)" }
                )

                Text(lang.t(
                    "支持白天温润纸白与黑夜深邃炭黑两套视觉，也可自动跟随系统切换。",
                    jp: "ライト（磁器ホワイト）とダーク（ディープ OLED）の2テーマに対応。システム設定に自動追従もできます。",
                    en: "Switch between warm porcelain Light and true OLED Dark, or follow your iPhone system setting."
                ))
                    .font(.caption)
                    .foregroundStyle(palette.inkSecondary)
            }
        }
    }

    private func languageCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            VStack(alignment: .leading, spacing: 14) {
                Label(lang.t("显示语言", jp: "表示言語", en: "Language"), systemImage: "globe")
                    .font(.headline)
                    .foregroundStyle(palette.ink)

                LiquidGlassSegmentedControl(
                    options: AppLanguage.allCases,
                    selection: languageBinding,
                    title: { $0.shortTitle },
                    accessibilityID: { $0.accessibilityID }
                )

                Text(lang.t(
                    "即时切换中文、日本語与 English，无需重启应用。",
                    jp: "中文・日本語・English をアプリ再起動なしで即座に切り替えられます。",
                    en: "Switch instantaneously between Chinese, Japanese, and English without restarting."
                ))
                    .font(.caption)
                    .foregroundStyle(palette.inkSecondary)
            }
        }
    }

    private func motionAndHapticsCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0) {
            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    iconBadge("hand.tap.fill", color: palette.accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(lang.t("触觉微回弹反馈", jp: "触覚マイクロバウンス", en: "Tactile Haptics"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Text(lang.t("滑动液态玻璃滑块与点击控件时的震动触感", jp: "リキッドグラス操作やタップ時の触覚フィードバック", en: "Haptic feedback when scrubbing Liquid Glass & tapping controls"))
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 8)
                    LiquidGlassToggle(isOn: $hapticsEnabled, accessibilityLabelText: lang.t("触觉微回弹反馈", jp: "触覚マイクロバウンス", en: "Tactile Haptics"))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                Divider().overlay(palette.hairline).padding(.leading, 62)

                HStack(spacing: 12) {
                    iconBadge("sparkles", color: Color(red: 0.45, green: 0.34, blue: 0.92))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(lang.t("启动曲线旋转开屏", jp: "起動スピン・スプラッシュ", en: "Launch Spin Splash"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Text(lang.t("每次打开 App 时展示 Logo 变速旋转与高斯渐变入场", jp: "アプリを開くたびにロゴ回転とガウスぼかし遷移を再生", en: "Play curved triangle spin & Gaussian blur handoff on every open"))
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 8)
                    LiquidGlassToggle(isOn: $splashEnabled, accessibilityLabelText: lang.t("启动曲线旋转开屏", jp: "起動スピン・スプラッシュ", en: "Launch Spin Splash"))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                Divider().overlay(palette.hairline).padding(.leading, 62)

                Button {
                    onReplaySplash()
                } label: {
                    HStack(spacing: 12) {
                        iconBadge("play.fill", color: palette.online)
                        Text(lang.t("立即预览开屏动画", jp: "スプラッシュを今すぐ再生", en: "Preview Launch Splash"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Spacer()
                        Image(systemName: "chevron.right")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.inkTertiary)
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 54)
                    .contentShape(Rectangle())
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.98))
                .accessibilityIdentifier("replay-splash-button")
            }
        }
    }

    /// Turning the lock on asks for Face ID first, so nobody locks themselves out by accident.
    private var appLockBinding: Binding<Bool> {
        Binding(
            get: { appLockEnabled },
            set: { wanted in
                guard wanted else { appLockEnabled = false; return }
                Task {
                    let reason = lang.t("开启 NodeWeare 应用锁", jp: "NodeWeare のアプリロックをオン", en: "Turn on the NodeWeare app lock")
                    if await AppLock.authenticate(reason: reason) { appLockEnabled = true }
                }
            }
        )
    }

    /// Notifications need the system permission first; asked only when the user turns them on.
    private var notifyBinding: Binding<Bool> {
        Binding(
            get: { notifyEnabled },
            set: { wanted in
                guard wanted else { notifyEnabled = false; return }
                Task { notifyEnabled = await AgentWatch.requestPermission() }
            }
        )
    }

    private func alertsCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0) {
            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    iconBadge("bell.badge.fill", color: palette.redline)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(lang.t("通知", jp: "通知", en: "Notifications"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Text(lang.t("Agent 做完、或有操作等你回电脑确认时提醒你", jp: "Agent の完了や、PC での確認待ちをお知らせ", en: "When an agent finishes, or an action waits for you at the computer"))
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 8)
                    LiquidGlassToggle(isOn: notifyBinding, accessibilityLabelText: lang.t("通知", jp: "通知", en: "Notifications"))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                Divider().overlay(palette.hairline).padding(.leading, 62)

                HStack(spacing: 12) {
                    iconBadge("platter.filled.top.iphone", color: palette.accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(lang.t("锁屏与灵动岛", jp: "ロック画面と Dynamic Island", en: "Lock Screen & Dynamic Island"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Text(lang.t("有 Agent 在干活时显示进度", jp: "Agent の作業中に進捗を表示", en: "Show progress while agents work"))
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 8)
                    LiquidGlassToggle(isOn: $liveActivityEnabled, accessibilityLabelText: lang.t("锁屏与灵动岛", jp: "ロック画面と Dynamic Island", en: "Lock Screen & Dynamic Island"))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                Text(lang.t("App 关着时，iPhone 会不定时在后台看一眼（通常 15 分钟到几小时一次，由系统决定）。",
                            jp: "アプリを閉じている間は、iPhone がときどきバックグラウンドで確認します（通常 15 分〜数時間ごと、システムが決定）。",
                            en: "With the app closed, iPhone checks in the background now and then (usually every 15 minutes to a few hours; iOS decides)."))
                    .font(.caption2)
                    .foregroundStyle(palette.inkTertiary)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .onChange(of: liveActivityEnabled) { _, on in if !on { AgentWatch.shared.endLiveActivity() } }
        .accessibilityIdentifier("settings-alerts")
    }

    private func privacyCard(palette: AppPalette) -> some View {
        let available = AppLock.available
        let method = AppLock.biometryName(lang)
        return ElevatedCard(padding: 0) {
            HStack(spacing: 12) {
                iconBadge("lock.fill", color: palette.ink.opacity(0.85))
                VStack(alignment: .leading, spacing: 2) {
                    Text(lang.t("应用锁", jp: "アプリロック", en: "App Lock"))
                        .font(.body.weight(.medium))
                        .foregroundStyle(palette.ink)
                    Text(available
                         ? lang.t("每次回到 App 都要用\(method)解锁", jp: "アプリに戻るたびに\(method)で解除", en: "Unlock with \(method) every time you come back")
                         : lang.t("先在 iPhone 上设置锁屏密码", jp: "先に iPhone のパスコードを設定してください", en: "Set a passcode on this iPhone first"))
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                }
                Spacer(minLength: 8)
                LiquidGlassToggle(isOn: appLockBinding, disabled: !available, accessibilityLabelText: lang.t("应用锁", jp: "アプリロック", en: "App Lock"))
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .accessibilityIdentifier("settings-app-lock")
    }

    private func connectionAndVaultCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0) {
            VStack(spacing: 0) {
                Button {
                    workspace.refresh()
                } label: {
                    HStack(spacing: 12) {
                        iconBadge("arrow.triangle.2.circlepath", color: palette.accent)
                        Text(lang.t("重新同步当前主机", jp: "現在の PC を再同期", en: "Resync Active Host"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Spacer()
                        Text(workspace.connection.label(for: lang))
                            .font(.subheadline)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 54)
                    .contentShape(Rectangle())
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.98))
                .disabled(workspace.selected == nil)
                .opacity(workspace.selected == nil ? 0.5 : 1)

                Divider().overlay(palette.hairline).padding(.leading, 62)

                Button {
                    confirmClearAll = true
                } label: {
                    HStack(spacing: 12) {
                        iconBadge("trash.fill", color: palette.redline)
                        Text(lang.t("清空全部本机配对", jp: "保存済みペアリングを全削除", en: "Clear All Saved Pairings"))
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.redline)
                        Spacer()
                        Text(lang.t("\(workspace.pairings.count) 台", jp: "\(workspace.pairings.count) 台", en: "\(workspace.pairings.count)"))
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(palette.inkSecondary)
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 54)
                    .contentShape(Rectangle())
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.98))
                .disabled(workspace.pairings.isEmpty)
                .opacity(workspace.pairings.isEmpty ? 0.45 : 1)
            }
        }
    }

    private func aboutCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            HStack(spacing: 14) {
                InteractiveSpinningLogoMark(size: 46, showFrame: true, accessibilityID: "about-interactive-logo")
                VStack(alignment: .leading, spacing: 3) {
                    Text("NodeWeare Companion")
                        .font(.headline)
                        .foregroundStyle(palette.ink)
                    Text(lang.t("v\(appVersion) · 纯原生 SwiftUI · MIT 开源", jp: "v\(appVersion) · ネイティブ SwiftUI · MIT", en: "v\(appVersion) · Native SwiftUI · MIT"))
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                }
                Spacer()
            }
        }
    }

    private var appVersion: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
    }

    private func iconBadge(_ symbol: String, color: Color) -> some View {
        Image(systemName: symbol)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.white)
            .frame(width: 34, height: 34)
            .background(color, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}
