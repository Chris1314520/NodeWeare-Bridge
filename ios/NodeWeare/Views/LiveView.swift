import SwiftUI

private enum LiveFilter: String, CaseIterable, Identifiable {
    case all, working
    var id: String { rawValue }
    func title(for lang: AppLanguage) -> String {
        switch self {
        case .all: return lang.t("全部", jp: "すべて", en: "All")
        case .working: return lang.t("正在干活", jp: "作業中", en: "Working")
        }
    }
}

/// "Agent" tab: what the agents on the paired computer are doing right now. Watch only —
/// the phone can open a conversation and stop it, never send work or approve anything.
struct LiveView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang
    @Binding var path: [LiveConversation]
    let onGoToDevices: () -> Void

    @State private var filter: LiveFilter = .all

    private var rows: [LiveConversation] {
        filter == .all ? workspace.live : workspace.live.filter(\.busy)
    }
    private var workingCount: Int { workspace.live.filter(\.busy).count }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        ScrollView {
            VStack(spacing: 14) {
                header(palette: palette)
                if !workspace.live.isEmpty {
                    LiquidGlassSegmentedControl(options: LiveFilter.allCases, selection: $filter, title: { $0.title(for: lang) })
                }
                if rows.isEmpty {
                    emptyCard(palette: palette)
                } else {
                    listCard(palette: palette)
                }
                Text(lang.t(
                    "这里能实时看到电脑上每个对话的进度、步骤和回复，也可以让它停下。手机不能派活，也不能批准危险操作。",
                    jp: "PC 上の各会話の進捗・手順・返信をリアルタイムで見られ、停止もできます。スマホから作業の依頼や危険な操作の承認はできません。",
                    en: "Watch every conversation on your computer live — progress, steps and replies — and stop it if needed. The phone cannot send work or approve risky actions."
                ))
                .font(.caption)
                .foregroundStyle(palette.inkTertiary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 6)
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, AppMetrics.tabBarBottomClearance)
        }
        .refreshable { workspace.refreshLive() }
        .toolbar(.hidden, for: .navigationBar)
    }

    private func header(palette: AppPalette) -> some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 8) {
                    Text("Agent")
                        .font(.largeTitle.bold())
                        .tracking(-0.4)
                        .foregroundStyle(palette.ink)
                    if workingCount > 0 {
                        Text(lang.t("\(workingCount) 个在干活", jp: "\(workingCount) 件作業中", en: "\(workingCount) working"))
                            .font(.caption.bold())
                            .foregroundStyle(palette.accent)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(palette.accentSoft, in: Capsule())
                            .accessibilityIdentifier("live-working-count")
                    }
                }
                Text(workspace.hostName.isEmpty
                    ? (workspace.selected?.label ?? lang.t("尚未连接电脑", jp: "PC 未接続", en: "No computer connected"))
                    : workspace.hostName)
                    .font(.footnote)
                    .foregroundStyle(palette.inkSecondary)
                    .lineLimit(1)
            }
            Spacer()
            ConnectionStatusPill(connection: workspace.connection)
        }
    }

    private func listCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0, cornerRadius: 22) {
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                    Button { path.append(row) } label: {
                        LiveRow(row: row, palette: palette)
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.98))
                    .accessibilityIdentifier("live-\(row.id)")
                    if index < rows.count - 1 {
                        Divider().overlay(palette.hairline).padding(.leading, 79)
                    }
                }
            }
        }
    }

    private func emptyCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 24) {
            VStack(spacing: 14) {
                Image(systemName: workspace.selected == nil ? "desktopcomputer" : "waveform.path.ecg")
                    .font(.system(size: 34))
                    .foregroundStyle(palette.accent)
                    .padding(14)
                    .background(palette.accentSoft, in: Circle())
                Text(emptyTitle).font(.headline).foregroundStyle(palette.ink)
                Text(emptyBody)
                    .font(.subheadline)
                    .foregroundStyle(palette.inkSecondary)
                    .multilineTextAlignment(.center)
                if workspace.selected == nil {
                    Button(action: onGoToDevices) {
                        Label(lang.t("前往设备页添加电脑", jp: "デバイスから PC を追加", en: "Go to Devices to Pair"), systemImage: "desktopcomputer")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 20)
                            .frame(minHeight: 44)
                            .background(palette.accent, in: Capsule())
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.96))
                }
            }
            .frame(maxWidth: .infinity)
        }
    }

    private var emptyTitle: String {
        if workspace.selected == nil { return lang.t("还没有连接电脑", jp: "PC が未接続です", en: "No computer yet") }
        if workspace.connection != .online { return lang.t("等待电脑上线", jp: "PC のオンライン待ち", en: "Waiting for the computer") }
        if workspace.liveDisabled { return lang.t("电脑关掉了实时查看", jp: "PC 側でリアルタイム表示がオフです", en: "Live view is off on the computer") }
        if filter == .working { return lang.t("现在没有 Agent 在干活", jp: "作業中の Agent はありません", en: "No agent is working right now") }
        return lang.t("电脑上还没有对话", jp: "PC にまだ会話がありません", en: "No conversations on the computer yet")
    }

    private var emptyBody: String {
        if workspace.selected == nil {
            return lang.t("先在「设备」页扫码配对你的电脑，电脑上 Agent 干活的过程会出现在这里。",
                          jp: "まず「デバイス」で PC とペアリングすると、Agent の作業がここに表示されます。",
                          en: "Pair your computer in Devices first; what its agents do will show up here.")
        }
        if workspace.connection != .online {
            return lang.t("正在恢复加密连接，也可以下拉刷新。", jp: "暗号化接続を回復中です。下に引っ張って更新できます。", en: "Reconnecting the encrypted link. Pull down to refresh.")
        }
        if workspace.liveDisabled {
            return lang.t("在电脑的 设置 → 设备与安全 里打开「手机可以实时看 Agent 干活」。",
                          jp: "PC の 設定 → デバイスとセキュリティ でオンにしてください。",
                          en: "Turn it on in Settings → Devices & security on the computer.")
        }
        return lang.t("在电脑上新建一个对话让 Agent 干活，这里会实时出现。", jp: "PC で会話を始めると、ここにリアルタイムで表示されます。", en: "Start a conversation on the computer and it appears here live.")
    }
}

/// One conversation row: who is working, where, and what it said last.
struct LiveRow: View {
    @Environment(\.appLanguage) private var lang
    let row: LiveConversation
    let palette: AppPalette

    var body: some View {
        HStack(spacing: 13) {
            AgentAvatarView(name: row.agents.first ?? row.title, provider: row.kind == "group" ? "openai-compat" : "claude", isOnline: true, isStreaming: row.busy, size: 50)
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(row.title.isEmpty ? (row.agents.first ?? "Agent") : row.title)
                        .font(.headline)
                        .foregroundStyle(palette.ink)
                        .lineLimit(1)
                    Spacer(minLength: 6)
                    if row.busy {
                        Text(lang.t("干活中", jp: "作業中", en: "Working"))
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.accent)
                    } else {
                        Text(row.updatedDate, style: .time)
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(palette.inkTertiary)
                    }
                }
                HStack(spacing: 6) {
                    Text(placeLabel)
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(palette.accent)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(palette.accentSoft, in: Capsule())
                        .lineLimit(1)
                    Text(row.preview.isEmpty ? row.agents.joined(separator: "、") : row.preview.replacingOccurrences(of: "\n", with: " "))
                        .font(.subheadline)
                        .foregroundStyle(palette.inkSecondary)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    if row.busy {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "chevron.right")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.inkTertiary)
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 13)
        .contentShape(Rectangle())
    }

    private var placeLabel: String {
        switch row.place {
        case "computer": return lang.t("本计算机", jp: "この PC", en: "This computer")
        case "folder": return row.folder ?? lang.t("项目", jp: "プロジェクト", en: "Project")
        case "group": return lang.t("群聊", jp: "グループ", en: "Group")
        default: return row.agents.first ?? "Agent"
        }
    }
}
