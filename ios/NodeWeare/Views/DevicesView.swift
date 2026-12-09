import SwiftUI
import UIKit

struct ConnectionStatusPill: View {
    let connection: Workspace.Connection
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang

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
            Text(connection.label(for: lang))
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
    @Environment(\.appLanguage) private var lang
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
        .refreshable { workspace.refresh() }
        .toolbar(.hidden, for: .navigationBar)
        .sheet(isPresented: $adding) { PairView() }
        .confirmationDialog(
            lang.t("移除已保存配对？", jp: "保存済みのペアリングを削除しますか？", en: "Remove Saved Pairing?"),
            isPresented: Binding(get: { removeCandidate != nil }, set: { if !$0 { removeCandidate = nil } }),
            titleVisibility: .visible
        ) {
            Button(lang.t("移除", jp: "削除", en: "Remove"), role: .destructive) {
                if let pair = removeCandidate { workspace.remove(pair) }
                removeCandidate = nil
            }
            Button(lang.t("取消", jp: "キャンセル", en: "Cancel"), role: .cancel) { removeCandidate = nil }
        } message: {
            Text(lang.t(
                "仅清除此 iPhone 保存的配对，电脑上的数据不会删除。",
                jp: "この iPhone に保存されたペアリングのみ削除されます。PC 側のデータはそのまま残ります。",
                en: "Removes only the pairing saved on this iPhone. Data on your computer stays untouched."
            ))
        }
    }

    private func headerBar(palette: AppPalette) -> some View {
        let count = workspace.pairings.count
        return HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 3) {
                Text(lang.t("设备", jp: "デバイス", en: "Devices"))
                    .font(.largeTitle.bold())
                    .tracking(-0.4)
                    .foregroundStyle(palette.ink)
                Text(workspace.pairings.isEmpty
                    ? lang.t("端到端加密连接你的桌面端", jp: "デスクトップとエンドツーエンド暗号化接続", en: "End-to-end encrypted link to your desktop")
                    : lang.t("已保存 \(count) 台受信任电脑", jp: "\(count) 台の信頼済み PC を保存中", en: "\(count) trusted computer\(count == 1 ? "" : "s") saved"))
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
                    .glassCircleControl(palette: palette)
            }
            .buttonStyle(SpringPressButtonStyle(scale: 0.90))
            .accessibilityLabel(lang.t("添加电脑", jp: "PC を追加", en: "Add Computer"))
            .accessibilityIdentifier("add-computer-button")
        }
        .padding(.bottom, 2)
    }

    private func emptyOnboardingCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 22) {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 14) {
                    InteractiveSpinningLogoMark(size: 56, showFrame: true, accessibilityID: "devices-interactive-logo")
                    VStack(alignment: .leading, spacing: 4) {
                        Text(lang.t("连接你的电脑", jp: "PC を接続", en: "Connect Your Computer"))
                            .font(.title3.bold())
                            .foregroundStyle(palette.ink)
                        Text(lang.t("零账号 · 零公网明文 · 扫码即连", jp: "アカウント不要 · 平文ゼロ · QR ですぐ接続", en: "No Account · Zero Plaintext · Instant QR"))
                            .font(.caption)
                            .foregroundStyle(palette.accent)
                    }
                }

                Text(lang.t(
                    "在电脑上打开配对二维码，用手机扫一下，就能实时看到电脑上的 Agent 在做什么，必要时让它停下。",
                    jp: "PC でペアリング用 QR コードを開いて iPhone でスキャンすると、PC 上の Agent の作業をリアルタイムで見られ、必要なら止められます。",
                    en: "Open the pairing QR code on your computer and scan it to watch your agents work live, and stop them if needed."
                ))
                    .font(.subheadline)
                    .foregroundStyle(palette.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)

                Button {
                    adding = true
                } label: {
                    Label(lang.t("扫描二维码添加电脑", jp: "QR コードをスキャンして PC を追加", en: "Scan QR to Add Computer"), systemImage: "qrcode.viewfinder")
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
                    InteractiveSpinningLogoMark(size: 46, showFrame: true, accessibilityID: "connected-interactive-logo")

                    VStack(alignment: .leading, spacing: 3) {
                        Text(workspace.hostName.isEmpty ? pair.label : workspace.hostName)
                            .font(.headline)
                            .foregroundStyle(palette.ink)
                            .lineLimit(1)
                        Text(pair.relay.scheme == "wss"
                            ? lang.t("TLS · 端到端加密中继", jp: "TLS · E2EE 暗号化リレー", en: "TLS · E2EE Relay")
                            : lang.t("局域网 · 端到端加密直连", jp: "LAN · E2EE 直接接続", en: "LAN · E2EE Direct"))
                            .font(.caption)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer(minLength: 6)
                    ConnectionStatusPill(connection: workspace.connection)
                }

                Divider().overlay(palette.hairline)

                VStack(spacing: 10) {
                    HStack {
                        Text(lang.t("密钥指纹", jp: "鍵フィンガープリント", en: "Key Fingerprint"))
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
                            Text(lang.t("上次同步", jp: "最終同期", en: "Last Sync"))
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
                    Label(lang.t("立即重新同步", jp: "今すぐ再同期", en: "Sync Now"), systemImage: "arrow.clockwise")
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
                Text(lang.t("已保存的电脑", jp: "保存済みの PC", en: "Saved Computers"))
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
                        .accessibilityLabel(lang.t("移除 \(pair.label)", jp: "\(pair.label) を削除", en: "Remove \(pair.label)"))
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
                    Label(lang.t("离席保护", jp: "離席ガード", en: "Away Guard"), systemImage: "lock.shield.fill")
                        .font(.headline)
                        .foregroundStyle(palette.ink)
                    Spacer()
                    Text(workspace.awayMode
                        ? lang.t("已开启", jp: "オン", en: "Active")
                        : lang.t("未开启", jp: "オフ", en: "Off"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(workspace.awayMode ? palette.redline : palette.inkSecondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(workspace.awayMode ? palette.redlineSoft : palette.surfaceMuted, in: Capsule())
                }

                Text(lang.t(
                    "关闭离席保护、批准敏感操作和重置全部配对需在电脑端完成，确保手机丢失时主机仍安全。",
                    jp: "離席ガードの解除・重要操作の承認・全ペアリングのリセットは PC 側のみ実行でき、端末紛失時も安全です。",
                    en: "Disabling Away Guard, approving sensitive actions, and resetting pairings can only be completed on your computer."
                ))
                    .font(.footnote)
                    .foregroundStyle(palette.inkSecondary)

                if !workspace.awayMode {
                    Button {
                        workspace.enableAway()
                    } label: {
                        Label(lang.t("一键开启离席保护", jp: "離席ガードを有効にする", en: "Enable Away Guard"), systemImage: "hand.raised.fill")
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
                    Text(lang.t("配对密钥存于系统钥匙串", jp: "ペアリング鍵はキーチェーンに保存", en: "Keys Stored in iOS Keychain"))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(palette.ink)
                    Text(lang.t(
                        "会话仅保留在本次运行内存中，中继节点无法解密任何消息内容。",
                        jp: "チャット履歴はこの起動中のメモリのみに保持され、リレーは一切復号できません。",
                        en: "Conversations stay in memory for the current session only; relays cannot decrypt any payload."
                    ))
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                }
            }
        }
    }
}
