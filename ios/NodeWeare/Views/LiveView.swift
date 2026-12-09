import SwiftUI

private enum LiveScope: String, CaseIterable, Identifiable {
    case current, all
    var id: String { rawValue }
}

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

    @StateObject private var fleet = LiveFleet()
    @State private var scope: LiveScope = .current
    @State private var filter: LiveFilter = .all
    @State private var query = ""
    /// nil = every place; otherwise a `LivePlace.key`.
    @State private var place: String?

    private var showsAll: Bool { scope == .all && workspace.pairings.count > 1 }
    private var otherPairings: [Pairing] { workspace.pairings.filter { $0.id != workspace.selected?.id } }

    /// The active computer's conversations (live), plus every other computer's in "All computers".
    private var everyRow: [FleetRow] {
        var out: [FleetRow] = []
        if let current = workspace.selected {
            let name = workspace.hostName.isEmpty ? current.label : workspace.hostName
            out = workspace.live.map { FleetRow(pairingID: current.id, computer: name, conversation: $0) }
        }
        guard showsAll else { return out }
        for pairing in otherPairings {
            out += (fleet.rows[pairing.id] ?? []).map { FleetRow(pairingID: pairing.id, computer: pairing.label, conversation: $0) }
        }
        return out.sorted {
            $0.conversation.busy != $1.conversation.busy ? $0.conversation.busy : $0.conversation.updatedAt > $1.conversation.updatedAt
        }
    }

    private var rows: [FleetRow] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return everyRow.filter { item in
            let row = item.conversation
            return (filter == .all || row.busy)
                && (place == nil || LivePlace(row).key == place)
                && (needle.isEmpty || row.matches(needle) || (showsAll && item.computer.localizedCaseInsensitiveContains(needle)))
        }
    }
    /// The places that have conversations, in list order, for the filter chips.
    private var places: [LivePlace] {
        var seen = Set<String>()
        return everyRow.map { LivePlace($0.conversation) }.filter { seen.insert($0.key).inserted }
    }
    private var isFiltering: Bool { place != nil || !query.trimmingCharacters(in: .whitespaces).isEmpty }
    private var workingCount: Int { everyRow.filter(\.conversation.busy).count }
    private var offlineComputers: [String] {
        guard showsAll else { return [] }
        return otherPairings.filter { fleet.states[$0.id] == .offline }.map(\.label)
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        ScrollView {
            VStack(spacing: 14) {
                header(palette: palette)
                if workspace.pairings.count > 1 {
                    LiquidGlassSegmentedControl(
                        options: LiveScope.allCases,
                        selection: $scope,
                        title: { $0 == .current ? currentComputerName : lang.t("全部电脑（\(workspace.pairings.count)）", jp: "すべての PC（\(workspace.pairings.count)）", en: "All computers (\(workspace.pairings.count))") },
                        accessibilityID: { "live-scope-\($0.rawValue)" }
                    )
                }
                if !everyRow.isEmpty {
                    LiquidGlassSegmentedControl(options: LiveFilter.allCases, selection: $filter, title: { $0.title(for: lang) })
                    searchField(palette: palette)
                    if places.count > 1 { placeChips(palette: palette) }
                }
                if rows.isEmpty {
                    emptyCard(palette: palette)
                } else {
                    listCard(palette: palette)
                }
                if !offlineComputers.isEmpty {
                    Label(lang.t("连不上：\(offlineComputers.joined(separator: "、"))", jp: "接続できません：\(offlineComputers.joined(separator: "、"))", en: "Can't reach: \(offlineComputers.joined(separator: ", "))"), systemImage: "wifi.exclamationmark")
                        .font(.caption)
                        .foregroundStyle(palette.warning)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 6)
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
        .refreshable {
            workspace.refreshLive()
            if showsAll { await fleet.refresh(otherPairings) }
        }
        .toolbar(.hidden, for: .navigationBar)
        .onChange(of: showsAll) { _, all in
            place = nil
            if all { fleet.watch(otherPairings) } else { fleet.stop() }
        }
        .onChange(of: workspace.selected?.id) { _, _ in
            if showsAll { fleet.watch(otherPairings) }
        }
        .onChange(of: workspace.pairings.count) { _, _ in
            if showsAll { fleet.watch(otherPairings) } else { fleet.stop() }
        }
        .onDisappear { fleet.stop() }
        .onAppear { if showsAll { fleet.watch(otherPairings) } }
    }

    private var currentComputerName: String {
        let name = workspace.hostName.isEmpty ? (workspace.selected?.label ?? "") : workspace.hostName
        return name.isEmpty ? lang.t("这台电脑", jp: "この PC", en: "This computer") : name
    }

    /// Opens a conversation; one on another computer first makes that computer the active connection.
    private func open(_ item: FleetRow) {
        if item.pairingID == workspace.selected?.id {
            path.append(item.conversation)
            return
        }
        guard let pairing = workspace.pairings.first(where: { $0.id == item.pairingID }) else { return }
        workspace.select(pairing)
        // The root clears the navigation path when the active computer changes; push after that.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { path.append(item.conversation) }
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

    private func searchField(palette: AppPalette) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(palette.inkTertiary)
            TextField(lang.t("搜索对话、Agent 或项目", jp: "会話・Agent・プロジェクトを検索", en: "Search conversations, agents, projects"), text: $query)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .accessibilityIdentifier("live-search")
            if !query.isEmpty {
                Button { query = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(palette.inkTertiary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(lang.t("清除搜索", jp: "検索をクリア", en: "Clear search"))
            }
        }
        .font(.subheadline)
        .padding(.horizontal, 14)
        .frame(minHeight: 42)
        .background(palette.surfaceMuted, in: Capsule())
    }

    private func placeChips(palette: AppPalette) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                chip(lang.t("全部位置", jp: "すべての場所", en: "Everywhere"), icon: "square.grid.2x2", selected: place == nil, palette: palette) { place = nil }
                ForEach(places) { item in
                    chip(item.title(lang), icon: item.icon, selected: place == item.key, palette: palette) {
                        place = place == item.key ? nil : item.key
                    }
                }
            }
            .padding(.horizontal, 2)
        }
        .accessibilityIdentifier("live-place-filter")
    }

    private func chip(_ title: String, icon: String, selected: Bool, palette: AppPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: icon)
                .font(.caption.weight(.semibold))
                .lineLimit(1)
                .foregroundStyle(selected ? Color.white : palette.inkSecondary)
                .padding(.horizontal, 12)
                .frame(minHeight: 32)
                .background(selected ? palette.accent : palette.surfaceMuted, in: Capsule())
        }
        .buttonStyle(SpringPressButtonStyle(scale: 0.96))
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func listCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0, cornerRadius: 22) {
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, item in
                    Button { open(item) } label: {
                        LiveRow(row: item.conversation, palette: palette, computer: showsAll ? item.computer : nil)
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.98))
                    .accessibilityIdentifier("live-\(item.conversation.id)")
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
        if isFiltering && !workspace.live.isEmpty { return lang.t("没有符合的对话", jp: "一致する会話はありません", en: "No matching conversations") }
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
        if isFiltering && !workspace.live.isEmpty {
            return lang.t("换个关键词，或者点「全部位置」。", jp: "別のキーワードを試すか「すべての場所」を選んでください。", en: "Try another word, or pick Everywhere.")
        }
        return lang.t("在电脑上新建一个对话让 Agent 干活，这里会实时出现。", jp: "PC で会話を始めると、ここにリアルタイムで表示されます。", en: "Start a conversation on the computer and it appears here live.")
    }
}

/// One conversation row: who is working, where, and what it said last.
struct LiveRow: View {
    @Environment(\.appLanguage) private var lang
    let row: LiveConversation
    let palette: AppPalette
    /// Set in "All computers": which computer the conversation runs on.
    var computer: String? = nil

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
                    if let computer {
                        Label(computer, systemImage: "desktopcomputer")
                            .labelStyle(.titleAndIcon)
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(palette.inkSecondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(palette.surfaceMuted, in: Capsule())
                            .lineLimit(1)
                    }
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

/// Where a conversation runs, as a filter: this computer, one project folder, group chats, or other chats.
struct LivePlace: Identifiable, Hashable {
    let key: String
    let kind: String
    let folder: String?
    var id: String { key }

    init(_ row: LiveConversation) {
        kind = row.place
        folder = row.place == "folder" ? row.folder : nil
        key = row.place == "folder" ? "folder:" + (row.folder ?? "") : row.place
    }

    var icon: String {
        switch kind {
        case "computer": return "desktopcomputer"
        case "folder": return "folder"
        case "group": return "person.3"
        default: return "bubble.left"
        }
    }

    func title(_ lang: AppLanguage) -> String {
        switch kind {
        case "computer": return lang.t("本计算机", jp: "この PC", en: "This computer")
        case "folder": return folder ?? lang.t("项目", jp: "プロジェクト", en: "Project")
        case "group": return lang.t("群聊", jp: "グループ", en: "Groups")
        default: return lang.t("聊天", jp: "チャット", en: "Chats")
        }
    }
}

extension LiveConversation {
    /// Search over what the row shows: title, agents, project, branch and the last reply.
    func matches(_ needle: String) -> Bool {
        [title, preview, folder ?? "", branch ?? "", agents.joined(separator: " ")]
            .contains { $0.localizedCaseInsensitiveContains(needle) }
    }
}
