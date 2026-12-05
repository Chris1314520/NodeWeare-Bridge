import SwiftUI

private struct PagerOffsetKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}

/// Root 5-tab workspace with seamless foreground/background depth parallax + C2-continuous
/// horizontal Gaussian blur (eliminating hard seams between pages), plus native iOS 26 Liquid Glass tab bar.
/// Tab order: 设备 (0) · Agent (1) · 我 (2, center) · 活动 (3) · 设置 (4, last).
struct RootView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang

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
                    palette.canvas.ignoresSafeArea()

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
            Button(lang.t("知道了", jp: "閉じる", en: "OK"), role: .cancel) { workspace.error = nil }
        } message: { Text(workspace.error ?? "") }
    }

    /// ChatGPT iOS style pure optical cross-blur + cross-fade transition over a single unified canvas.
    /// Pages stay transparent and counter-translate 86% of the horizontal slide so outgoing and incoming
    /// screens dissolve and rack-focus cleanly in place with zero opaque wall, zero shadow, and zero seam.
    private func horizontalPage<Content: View>(
        _ tab: AppTab,
        width: CGFloat,
        height: CGFloat,
        @ViewBuilder content: () -> Content
    ) -> some View {
        let rawDelta = CGFloat(tab.rawValue) - pageProgress
        let d = min(abs(rawDelta), 1.0)
        let isResting = d < 0.002
        let isVisible = abs(rawDelta) < 0.98

        // Smooth C2 Hermite opacity dissolve (finishes at d = 0.92 so counter-offset resets invisibly)
        let fadeT = min(d / 0.92, 1.0)
        let smoothFade = fadeT * fadeT * (3.0 - 2.0 * fadeT)
        let opacity = isVisible ? (1.0 - Double(smoothFade)) : 0.0

        // Pure optical power-ease Gaussian blur matching ChatGPT iOS reference curve (0pt -> ~22pt)
        let blurRadius: CGFloat = (isResting || !isVisible) ? 0 : CGFloat(pow(Double(d), 1.45)) * 22.0
        let scale: CGFloat = isResting ? 1.0 : (1.0 - CGFloat(smoothFade) * 0.035)
        // Cancel 86% of horizontal travel so pages glide gently (±14%) while cross-blurring in place
        let counterOffsetX: CGFloat = isVisible ? (-rawDelta * width * 0.86) : 0

        return content()
            .frame(width: width, height: height)
            .blur(radius: blurRadius)
            .scaleEffect(scale)
            .opacity(opacity)
            .offset(x: counterOffsetX)
            .zIndex(Double(10.0 - d * 5.0))
            .allowsHitTesting(tab == selectedTab)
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
