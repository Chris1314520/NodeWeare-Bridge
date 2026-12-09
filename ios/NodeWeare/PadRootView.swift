import SwiftUI

/// Picks the layout by width: the phone pager on compact widths, a sidebar + columns layout on iPad
/// (and on large iPhones in landscape, where the system reports a regular width).
struct AdaptiveRootView: View {
    @Environment(\.horizontalSizeClass) private var sizeClass
    let onReplaySplash: () -> Void

    var body: some View {
        if sizeClass == .regular {
            PadRootView(onReplaySplash: onReplaySplash)
        } else {
            RootView(onReplaySplash: onReplaySplash)
        }
    }
}

/// iPad: sections in a sidebar; the Agent section shows the conversation list and the watched
/// conversation side by side.
struct PadRootView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang

    let onReplaySplash: () -> Void

    @State private var section: AppTab? = .agents
    @State private var watched: LiveConversation?
    @State private var quickPairing = false
    @State private var columns: NavigationSplitViewVisibility = .all

    private var pendingApprovals: Int {
        workspace.activity.filter { $0.kind == "approval" && $0.state == "pending" }.count
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        NavigationSplitView(columnVisibility: $columns) {
            List(AppTab.allCases, selection: $section) { tab in
                NavigationLink(value: tab) {
                    Label(tab.title(for: lang), systemImage: tab.symbol)
                }
                .badge(tab == .activity ? pendingApprovals : (tab == .agents ? workspace.live.filter(\.busy).count : 0))
                .accessibilityIdentifier("pad-\(tab.id)")
            }
            .navigationTitle("NodeWeare")
            .navigationSplitViewColumnWidth(min: 200, ideal: 230, max: 280)
        } detail: {
            detail(palette: palette)
        }
        .tint(palette.accent)
        .onChange(of: workspace.selected?.id) { _, _ in watched = nil }
        .sheet(isPresented: $quickPairing) { PairView() }
        .alert("NodeWeare", isPresented: Binding(get: { workspace.error != nil }, set: { if !$0 { workspace.error = nil } })) {
            Button(lang.t("知道了", jp: "閉じる", en: "OK"), role: .cancel) { workspace.error = nil }
        } message: { Text(workspace.error ?? "") }
    }

    @ViewBuilder private func detail(palette: AppPalette) -> some View {
        switch section ?? .agents {
        case .agents:
            HStack(spacing: 0) {
                NavigationStack {
                    LiveView(path: watchedPath) { section = .devices }
                }
                .frame(width: 400)
                Divider()
                NavigationStack {
                    if let watched {
                        LiveThreadView(conversation: watched)
                            .id(watched.id)
                    } else {
                        ContentUnavailableView(
                            lang.t("选一个对话", jp: "会話を選択", en: "Pick a conversation"),
                            systemImage: "bubble.left.and.bubble.right",
                            description: Text(lang.t("左边点一个对话，就能在这里实时看 Agent 干活。", jp: "左の会話を選ぶと、ここで Agent の作業をリアルタイムで見られます。", en: "Choose one on the left to watch its agent work live."))
                        )
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .background(palette.canvas.ignoresSafeArea())
        case .devices:
            NavigationStack { DevicesView() }
        case .me:
            NavigationStack {
                MeView(onJumpTab: { section = $0 }, onOpenPair: { quickPairing = true })
            }
        case .activity:
            NavigationStack { ActivityView() }
        case .settings:
            NavigationStack { SettingsView(onReplaySplash: onReplaySplash) }
        }
    }

    /// LiveView appends the tapped conversation to its path; on iPad that selects the right-hand column.
    private var watchedPath: Binding<[LiveConversation]> {
        Binding(get: { watched.map { [$0] } ?? [] }, set: { watched = $0.last })
    }
}
