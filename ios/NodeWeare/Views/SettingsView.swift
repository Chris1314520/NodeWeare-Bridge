import SwiftUI

/// Final tab ("设置"): Day/Night theme switcher, Liquid Glass toggles, splash preview & vault management.
struct SettingsView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme

    @AppStorage("nw.appearance") private var appearanceRaw = AppAppearance.system.rawValue
    @AppStorage("nw.haptics") private var hapticsEnabled = true
    @AppStorage("nw.splash") private var splashEnabled = true

    let onReplaySplash: () -> Void

    @State private var confirmClearAll = false

    private var appearanceBinding: Binding<AppAppearance> {
        Binding(
            get: { AppAppearance(rawValue: appearanceRaw) ?? .system },
            set: { appearanceRaw = $0.rawValue }
        )
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        ScrollView {
            VStack(spacing: 16) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("设置")
                            .font(.largeTitle.bold())
                            .tracking(-0.4)
                            .foregroundStyle(palette.ink)
                        Text("外观主题、触感交互与安全偏好")
                            .font(.footnote)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer()
                }

                appearanceCard(palette: palette)
                motionAndHapticsCard(palette: palette)
                connectionAndVaultCard(palette: palette)
                aboutCard(palette: palette)
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, AppMetrics.tabBarBottomClearance)
        }
        .trackVerticalScrollDepth()
        .background(palette.canvas.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
        .confirmationDialog("清空所有已保存电脑？", isPresented: $confirmClearAll, titleVisibility: .visible) {
            Button("清空全部配对", role: .destructive) {
                for pair in workspace.pairings {
                    workspace.remove(pair)
                }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("仅删除本台 iPhone 钥匙串内的配对记录，电脑端数据保持不变。")
        }
    }

    private func appearanceCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            VStack(alignment: .leading, spacing: 14) {
                Label("外观模式", systemImage: palette.isDark ? "moon.stars.fill" : "sun.max.fill")
                    .font(.headline)
                    .foregroundStyle(palette.ink)

                LiquidGlassSegmentedControl(
                    options: AppAppearance.allCases,
                    selection: appearanceBinding,
                    title: { $0.title },
                    icon: { $0.icon },
                    accessibilityID: { "theme-\($0.rawValue)" }
                )

                Text("支持白天温润纸白与黑夜深邃炭黑两套视觉，也可自动跟随系统切换。")
                    .font(.caption)
                    .foregroundStyle(palette.inkSecondary)
            }
        }
    }

    private func motionAndHapticsCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0, scrollDepthBlur: false) {
            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    iconBadge("hand.tap.fill", color: palette.accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("触觉微回弹反馈")
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Text("滑动液态玻璃滑块与点击控件时的震动触感")
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 8)
                    LiquidGlassToggle(isOn: $hapticsEnabled, accessibilityLabelText: "触觉微回弹反馈")
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .curvedScrollDepthBlur(maxBlur: 8.5, maxScaleDrop: 0.03)

                Divider().overlay(palette.hairline).padding(.leading, 62)

                HStack(spacing: 12) {
                    iconBadge("sparkles", color: Color(red: 0.45, green: 0.34, blue: 0.92))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("启动曲线旋转开屏")
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Text("打开 App 时展示 Logo 变速旋转与高斯渐变入场")
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 8)
                    LiquidGlassToggle(isOn: $splashEnabled, accessibilityLabelText: "启动曲线旋转开屏")
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .curvedScrollDepthBlur(maxBlur: 8.5, maxScaleDrop: 0.03)

                Divider().overlay(palette.hairline).padding(.leading, 62)

                Button {
                    onReplaySplash()
                } label: {
                    HStack(spacing: 12) {
                        iconBadge("play.fill", color: palette.online)
                        Text("立即预览开屏动画")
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
                .curvedScrollDepthBlur(maxBlur: 8.5, maxScaleDrop: 0.03)
            }
        }
    }

    private func connectionAndVaultCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0) {
            VStack(spacing: 0) {
                Button {
                    workspace.refresh()
                } label: {
                    HStack(spacing: 12) {
                        iconBadge("arrow.triangle.2.circlepath", color: palette.accent)
                        Text("重新同步当前主机")
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.ink)
                        Spacer()
                        Text(workspace.connection.rawValue)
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
                        Text("清空全部本机配对")
                            .font(.body.weight(.medium))
                            .foregroundStyle(palette.redline)
                        Spacer()
                        Text("\(workspace.pairings.count) 台")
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
                    Text("v2.2.0 · 纯原生 SwiftUI · MIT 开源")
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                }
                Spacer()
            }
        }
    }

    private func iconBadge(_ symbol: String, color: Color) -> some View {
        Image(systemName: symbol)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.white)
            .frame(width: 34, height: 34)
            .background(color, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}
