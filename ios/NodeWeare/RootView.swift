import SwiftUI

private struct PagerOffsetKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}

/// Root 5-tab workspace with continuous horizontal swipe paging and a floating Liquid Glass tab slider.
/// Tab layout: 设备 (0) · Agent (1) · 我 (2, center) · 活动 (3) · 设置 (4, last).
struct RootView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme

    let onReplaySplash: () -> Void

    @State private var selectedTab: AppTab = .devices
    @State private var scrollID: AppTab? = .devices
    @State private var pageProgress: CGFloat = 0
    @State private var agentsPath: [SharedAgent] = []
    @State private var quickPairing = false

    private var isInChatDetail: Bool { !agentsPath.isEmpty }
    private var pendingApprovals: Int {
        workspace.activity.filter { $0.kind == "approval" && $0.state == "pending" }.count
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        GeometryReader { geo in
            let pageWidth = max(geo.size.width, 1)

            ZStack(alignment: .bottom) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 0) {
                        NavigationStack {
                            DevicesView()
                        }
                        .frame(width: geo.size.width, height: geo.size.height)
                        .id(AppTab.devices)

                        NavigationStack(path: $agentsPath) {
                            AgentsView(path: $agentsPath) {
                                selectTab(.devices)
                            }
                            .navigationDestination(for: SharedAgent.self) { agent in
                                ChatView(agent: agent, roomID: workspace.selected?.id ?? "")
                            }
                        }
                        .frame(width: geo.size.width, height: geo.size.height)
                        .id(AppTab.agents)

                        NavigationStack {
                            MeView(
                                onJumpTab: { selectTab($0) },
                                onOpenPair: { quickPairing = true }
                            )
                        }
                        .frame(width: geo.size.width, height: geo.size.height)
                        .id(AppTab.me)

                        NavigationStack {
                            ActivityView()
                        }
                        .frame(width: geo.size.width, height: geo.size.height)
                        .id(AppTab.activity)

                        NavigationStack {
                            SettingsView(onReplaySplash: onReplaySplash)
                        }
                        .frame(width: geo.size.width, height: geo.size.height)
                        .id(AppTab.settings)
                    }
                    .scrollTargetLayout()
                    .background(
                        GeometryReader { inner in
                            Color.clear.preference(
                                key: PagerOffsetKey.self,
                                value: -inner.frame(in: .named("RootPager")).origin.x
                            )
                        }
                    )
                }
                .coordinateSpace(name: "RootPager")
                .scrollTargetBehavior(.paging)
                .scrollPosition(id: $scrollID)
                .scrollDisabled(isInChatDetail)
                .background(palette.canvas.ignoresSafeArea())
                .onPreferenceChange(PagerOffsetKey.self) { offset in
                    let maxIdx = CGFloat(AppTab.allCases.count - 1)
                    pageProgress = min(max(offset / pageWidth, 0), maxIdx)
                }
                .onChange(of: scrollID) { _, next in
                    if let next, next != selectedTab {
                        selectedTab = next
                    }
                }
                .onChange(of: workspace.selected?.id) { _, _ in
                    agentsPath.removeAll()
                }

                // Floating iOS 26-style Liquid Glass 5-Tab Bar (auto-hides smoothly inside ChatView)
                if !isInChatDetail {
                    LiquidGlassTabBar(
                        selectedTab: selectedTab,
                        pageProgress: pageProgress,
                        pendingApprovals: pendingApprovals,
                        onSelect: { target in
                            selectTab(target)
                        },
                        onLiveScrub: { _ in }
                    )
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(AppMetrics.pillSpring, value: isInChatDetail)
        }
        .sheet(isPresented: $quickPairing) { PairView() }
        .alert("NodeWeare", isPresented: Binding(get: { workspace.error != nil }, set: { if !$0 { workspace.error = nil } })) {
            Button("知道了", role: .cancel) { workspace.error = nil }
        } message: { Text(workspace.error ?? "") }
    }

    /// Direct 1-tap jump to any tab (e.g. Tab 1 -> Tab 3 or Tab 5 without intermediate stop).
    private func selectTab(_ target: AppTab) {
        withAnimation(AppMetrics.pageSpring) {
            selectedTab = target
            scrollID = target
        }
    }
}
