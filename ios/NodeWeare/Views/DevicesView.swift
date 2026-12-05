import SwiftUI
import UIKit

struct ConnectionStatusPill: View {
    let connection: Workspace.Connection
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let color: Color = {
            switch connection {
            case .online: return palette.online
            case .connecting: return palette.warning
            case .idle, .offline: return palette.inkTertiary
            }
        }()

        HStack(spacing: 6) {
            Circle()
                .fill(color)
                .frame(width: 8, height: 8)
            Text(connection.rawValue)
                .font(.caption.weight(.semibold))
                .foregroundStyle(connection == .online ? palette.online : palette.inkSecondary)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(
            Capsule()
                .fill(connection == .online ? palette.onlineSoft : palette.surfaceMuted)
                .overlay(Capsule().strokeBorder(palette.hairline, lineWidth: 0.6))
        )
    }
}

struct DevicesView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @State private var adding = false
    @State private var removeCandidate: Pairing?
    @State private var copiedFingerprint = false

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        ScrollView {
            VStack(spacing: 16) {
                headerBar(palette: palette)

                if workspace.pairings.isEmpty {
                    emptyOnboardingCard(palette: palette)
                } else {
                    if let active = workspace.selected {
                        activeConnectionCard(pair: active, palette: palette)
                    }
                    savedComputersCard(palette: palette)
                    if workspace.selected != nil {
                        awayGuardCard(palette: palette)
                    }
                }

                privacyCard(palette: palette)
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, AppMetrics.tabBarBottomClearance)
        }
        .background(palette.canvas.ignoresSafeArea())
        .refreshable { workspace.refresh() }
        .toolbar(.hidden, for: .navigationBar)
        .sheet(isPresented: $adding) { PairView() }
        .confirmationDialog(
            "移除已保存配对？",
            isPresented: Binding(get: { removeCandidate != nil }, set: { if !$0 { removeCandidate = nil } }),
            titleVisibility: .visible
        ) {
            Button("移除", role: .destructive) {
                if let pair = removeCandidate { workspace.remove(pair) }
                removeCandidate = nil
            }
            Button("取消", role: .cancel) { removeCandidate = nil }
        } message: {
            Text("仅清除此 iPhone 保存的配对，电脑上的数据不会删除。")
        }
    }

    private func headerBar(palette: AppPalette) -> some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 3) {
                Text("设备")
                    .font(.largeTitle.bold())
                    .tracking(-0.4)
                    .foregroundStyle(palette.ink)
                Text(workspace.pairings.isEmpty ? "端到端加密连接你的桌面端" : "已保存 \(workspace.pairings.count) 台受信任电脑")
                    .font(.footnote)
                    .foregroundStyle(palette.inkSecondary)
            }
            Spacer()
            Button {
                adding = true
            } label: {
                Image(systemName: "plus")
                    .font(.headline.weight(.semibold))
                    .foregroundStyle(palette.accent)
                    .frame(width: 44, height: 44)
                    .background(
                        Circle()
                            .fill(palette.surface)
                            .overlay(Circle().strokeBorder(palette.hairline, lineWidth: 0.8))
                            .shadow(color: palette.cardShadow, radius: 8, y: 3)
                    )
            }
            .buttonStyle(SpringPressButtonStyle(scale: 0.90))
            .accessibilityLabel("添加电脑")
            .accessibilityIdentifier("add-computer-button")
        }
        .padding(.bottom, 2)
    }

    private func emptyOnboardingCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 22) {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 14) {
                    NodeWeareLogoMark(size: 56, showFrame: true)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("连接你的电脑")
                            .font(.title3.bold())
                            .foregroundStyle(palette.ink)
                        Text("零账号 · 零公网明文 · 扫码即连")
                            .font(.caption)
                            .foregroundStyle(palette.accent)
                    }
                }

                Text("在 Windows 桌面端打开配对二维码，用手机直接扫描即可开始对话与红线审批，无需打开网页。")
                    .font(.subheadline)
                    .foregroundStyle(palette.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)

                Button {
                    adding = true
                } label: {
                    Label("扫描二维码添加电脑", systemImage: "qrcode.viewfinder")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .background(
                            RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous)
                                .fill(palette.accent)
                                .shadow(color: palette.accent.opacity(0.32), radius: 10, y: 4)
                        )
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.97))
                .accessibilityIdentifier("empty-add-computer-button")
            }
        }
    }

    private func activeConnectionCard(pair: Pairing, palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 12) {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(palette.accentSoft)
                        .frame(width: 46, height: 46)
                        .overlay(
                            Image(systemName: "desktopcomputer")
                                .font(.title3.weight(.semibold))
                                .foregroundStyle(palette.accent)
                        )

                    VStack(alignment: .leading, spacing: 3) {
                        Text(workspace.hostName.isEmpty ? pair.label : workspace.hostName)
                            .font(.headline)
                            .foregroundStyle(palette.ink)
                            .lineLimit(1)
                        Text(pair.relay.scheme == "wss" ? "TLS · 端到端加密中继" : "局域网 · 端到端加密直连")
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 6)
                    ConnectionStatusPill(connection: workspace.connection)
                }

                Divider().overlay(palette.hairline)

                VStack(spacing: 10) {
                    HStack {
                        Text("密钥指纹")
                            .font(.subheadline)
                            .foregroundStyle(palette.inkSecondary)
                        Spacer()
                        Button {
                            UIPasteboard.general.string = pair.fingerprint
                            TactileHaptics.notification(.success)
                            withAnimation(AppMetrics.bounceSpring) { copiedFingerprint = true }
                            Task {
                                try? await Task.sleep(for: .seconds(1.5))
                                withAnimation { copiedFingerprint = false }
                            }
                        } label: {
                            HStack(spacing: 5) {
                                Text(pair.fingerprint)
                                    .font(.caption.monospaced())
                                    .foregroundStyle(palette.ink)
                                Image(systemName: copiedFingerprint ? "checkmark.circle.fill" : "doc.on.doc")
                                    .font(.caption)
                                    .foregroundStyle(copiedFingerprint ? palette.online : palette.accent)
                            }
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(palette.surfaceMuted, in: Capsule())
                        }
                        .buttonStyle(SpringPressButtonStyle(scale: 0.94, haptic: false))
                    }

                    if let date = workspace.lastSync {
                        HStack {
                            Text("上次同步")
                                .font(.subheadline)
                                .foregroundStyle(palette.inkSecondary)
                            Spacer()
                            Text(date, style: .relative)
                                .font(.subheadline.monospacedDigit())
                                .foregroundStyle(palette.ink)
                        }
                    }
                }

                Button {
                    workspace.refresh()
                } label: {
                    Label("立即重新同步", systemImage: "arrow.clockwise")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.accent)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(palette.accentSoft, in: RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous))
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.97))
            }
        }
    }

    private func savedComputersCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0) {
            VStack(alignment: .leading, spacing: 0) {
                Text("已保存的电脑")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(palette.inkSecondary)
                    .padding(.horizontal, 18)
                    .padding(.top, 14)
                    .padding(.bottom, 8)

                ForEach(Array(workspace.pairings.enumerated()), id: \.element.id) { index, pair in
                    let isSelected = workspace.selected?.id == pair.id
                    HStack(spacing: 12) {
                        Button {
                            if !isSelected { workspace.select(pair) }
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: isSelected ? "checkmark.circle.fill" : "desktopcomputer")
                                    .font(.title3)
                                    .foregroundStyle(isSelected ? palette.accent : palette.inkSecondary)
                                    .frame(width: 28)

                                VStack(alignment: .leading, spacing: 3) {
                                    Text(pair.label)
                                        .font(.headline)
                                        .foregroundStyle(palette.ink)
                                    Text(pair.relay.host ?? "")
                                        .font(.caption.monospaced())
                                        .foregroundStyle(palette.inkSecondary)
                                }
                                Spacer()
                            }
                            .frame(minHeight: 52)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(SpringPressButtonStyle(scale: 0.98))

                        Button {
                            removeCandidate = pair
                        } label: {
                            Image(systemName: "trash")
                                .font(.subheadline)
                                .foregroundStyle(palette.inkTertiary)
                                .frame(width: 40, height: 40)
                                .background(palette.surfaceMuted, in: Circle())
                        }
                        .buttonStyle(SpringPressButtonStyle(scale: 0.90))
                        .accessibilityLabel("移除 \(pair.label)")
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 6)

                    if index < workspace.pairings.count - 1 {
                        Divider().overlay(palette.hairline).padding(.leading, 58)
                    }
                }
            }
            .padding(.bottom, 8)
        }
    }

    private func awayGuardCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 18) {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Label("离席保护", systemImage: "lock.shield.fill")
                        .font(.headline)
                        .foregroundStyle(palette.ink)
                    Spacer()
                    Text(workspace.awayMode ? "已开启" : "未开启")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(workspace.awayMode ? palette.redline : palette.inkSecondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(workspace.awayMode ? palette.redlineSoft : palette.surfaceMuted, in: Capsule())
                }

                Text("关闭离席保护、批准敏感操作和重置全部配对需在电脑端完成，确保手机丢失时主机仍安全。")
                    .font(.footnote)
                    .foregroundStyle(palette.inkSecondary)

                if !workspace.awayMode {
                    Button {
                        workspace.enableAway()
                    } label: {
                        Label("一键开启离席保护", systemImage: "hand.raised.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(palette.redline)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(palette.redlineSoft, in: RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous))
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.97))
                    .disabled(workspace.connection != .online)
                    .opacity(workspace.connection == .online ? 1 : 0.45)
                }
            }
        }
    }

    private func privacyCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 16) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "key.fill")
                    .font(.headline)
                    .foregroundStyle(palette.accent)
                    .frame(width: 34, height: 34)
                    .background(palette.accentSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    Text("配对密钥存于系统钥匙串")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.ink)
                    Text("会话仅保留在本次运行内存中，中继节点无法解密任何消息内容。")
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                }
            }
        }
    }
}
