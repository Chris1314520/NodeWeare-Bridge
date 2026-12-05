import SwiftUI

private struct PagerOffsetKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}

/// Root 5-tab workspace with continuous horizontal swipe paging, curved distance-based Gaussian blur
/// on horizontal swipes, and a floating genuine iOS 26 Liquid Glass 5-Tab Bar.
/// Tab order: 设备 (0) · Agent (1) · 我 (2, center) · 活动 (3) · 设置 (4, last).
struct RootView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme

    let onReplaySplash: () -> Void

    @State private var selectedTab: AppTab = .devices
    @State private var scrollID: AppTab? = .devices
    @State private var pageProgress: CGFloat = 0
    @State private var agentsPath: [SharedAgent] = []
    @State private var quickPairing = false

    private var pendingApprovals: Int {
        workspace.activity.filter { $0.kind == "approval" && $0.state == "pending" }.count
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        NavigationStack(path: $agentsPath) {
            GeometryReader { geo in
                let pageWidth = max(geo.size.width, 1)

                ZStack(alignment: .bottom) {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 0) {
                            horizontalPage(.devices, width: geo.size.width, height: geo.size.height) {
                                DevicesView()
                            }
                            .background(
                                GeometryReader { firstPageProxy in
                                    Color.clear.preference(
                                        key: PagerOffsetKey.self,
                                        value: -firstPageProxy.frame(in: .named("RootPagerViewport")).minX
                                    )
                                }
                            )
                            .id(AppTab.devices)

                            horizontalPage(.agents, width: geo.size.width, height: geo.size.height) {
                                AgentsView(path: $agentsPath) {
                                    selectTab(.devices)
                                }
                            }
                            .id(AppTab.agents)

                            horizontalPage(.me, width: geo.size.width, height: geo.size.height) {
                                MeView(
                                    onJumpTab: { selectTab($0) },
                                    onOpenPair: { quickPairing = true }
                                )
                            }
                            .id(AppTab.me)

                            horizontalPage(.activity, width: geo.size.width, height: geo.size.height) {
                                ActivityView()
                            }
                            .id(AppTab.activity)

                            horizontalPage(.settings, width: geo.size.width, height: geo.size.height) {
                                SettingsView(onReplaySplash: onReplaySplash)
                            }
                            .id(AppTab.settings)
                        }
                        .scrollTargetLayout()
                    }
                    .scrollTargetBehavior(.paging)
                    .scrollPosition(id: $scrollID)
                    .background(palette.canvas.ignoresSafeArea())
                    .onPreferenceChange(PagerOffsetKey.self) { offset in
                        let maxIdx = CGFloat(AppTab.allCases.count - 1)
                        pageProgress = min(max(offset / pageWidth, 0), maxIdx)
                    }
                    .onChange(of: scrollID) { _, next in
                        if let next {
                            selectedTab = next
                            withAnimation(AppMetrics.pillSpring) {
                                pageProgress = CGFloat(next.rawValue)
                            }
                        }
                    }

                    LiquidGlassTabBar(
                        selectedTab: selectedTab,
                        pageProgress: pageProgress,
                        pendingApprovals: pendingApprovals,
                        onSelect: { target in
                            selectTab(target)
                        },
                        onLiveScrub: { _ in }
                    )
                }
                .coordinateSpace(name: "RootPagerViewport")
            }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: SharedAgent.self) { agent in
                ChatView(agent: agent, roomID: workspace.selected?.id ?? "")
            }
        }
        .onChange(of: workspace.selected?.id) { _, _ in
            agentsPath.removeAll()
        }
        .sheet(isPresented: $quickPairing) { PairView() }
        .alert("NodeWeare", isPresented: Binding(get: { workspace.error != nil }, set: { if !$0 { workspace.error = nil } })) {
            Button("知道了", role: .cancel) { workspace.error = nil }
        } message: { Text(workspace.error ?? "") }
    }

    /// Applies curved distance-based Gaussian blur & subtle depth scaling as a page moves away horizontally.
    private func horizontalPage<Content: View>(
        _ tab: AppTab,
        width: CGFloat,
        height: CGFloat,
        @ViewBuilder content: () -> Content
    ) -> some View {
        let distance = min(abs(CGFloat(tab.rawValue) - pageProgress), 1.0)
        let curved = pow(distance, 1.55)

        return content()
            .frame(width: width, height: height)
            .blur(radius: curved * 14.0)
            .scaleEffect(1.0 - curved * 0.04)
            .opacity(1.0 - Double(curved) * 0.22)
    }

    /// Direct 1-tap jump to any tab (e.g. Tab 1 -> Tab 3 or Tab 5 without intermediate stop).
    private func selectTab(_ target: AppTab) {
        withAnimation(AppMetrics.pageSpring) {
            selectedTab = target
            scrollID = target
            pageProgress = CGFloat(target.rawValue)
        }
    }
}
