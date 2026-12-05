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
                            horizontalPage(.devices, width: geo.size.width, height: geo.size.height, palette: palette) {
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

                            horizontalPage(.agents, width: geo.size.width, height: geo.size.height, palette: palette) {
                                AgentsView(path: $agentsPath) {
                                    selectTab(.devices)
                                }
                            }
                            .id(AppTab.agents)

                            horizontalPage(.me, width: geo.size.width, height: geo.size.height, palette: palette) {
                                MeView(
                                    onJumpTab: { selectTab($0) },
                                    onOpenPair: { quickPairing = true }
                                )
                            }
                            .id(AppTab.me)

                            horizontalPage(.activity, width: geo.size.width, height: geo.size.height, palette: palette) {
                                ActivityView()
                            }
                            .id(AppTab.activity)

                            horizontalPage(.settings, width: geo.size.width, height: geo.size.height, palette: palette) {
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

    /// Seamless front-to-back depth parallax + C2-continuous Gaussian blur across horizontal swipes.
    /// The closer page stays in front with a soft floating edge shadow while the receding page tucks
    /// smoothly behind it with continuous blur, depth scaling, and gentle dimming — zero seam & zero rest bleed.
    private func horizontalPage<Content: View>(
        _ tab: AppTab,
        width: CGFloat,
        height: CGFloat,
        palette: AppPalette,
        @ViewBuilder content: () -> Content
    ) -> some View {
        let rawDelta = CGFloat(tab.rawValue) - pageProgress
        let clampedDelta = min(max(rawDelta, -1.0), 1.0)
        let d = abs(clampedDelta)
        let isResting = d < 0.002
        let isNear = abs(rawDelta) < 1.05
        // C2-continuous Hermite smoothstep (zero derivative at 0 and 1 -> no snap or seam)
        let smooth = d * d * (3.0 - 2.0 * d)
        // Smooth bell curve: peaks mid-swipe, returns cleanly to 0 at rest & adjacent idle pages (no bleed)
        let transitionBell = CGFloat(sin(Double(d) * .pi))
        let blurRadius: CGFloat = (isResting || !isNear) ? 0 : CGFloat(pow(Double(d), 1.3)) * 11.0
        let scale: CGFloat = isResting ? 1.0 : (1.0 - smooth * 0.065)
        let parallaxX: CGFloat = isNear ? (-clampedDelta * width * 0.16 * transitionBell) : 0
        let dimOpacity: Double = (isResting || !isNear) ? 0 : Double(smooth) * (palette.isDark ? 0.24 : 0.09)
        let edgeShadow: Double = (isResting || !isNear) ? 0 : Double(transitionBell) * (palette.isDark ? 0.42 : 0.16)

        return content()
            .frame(width: width, height: height)
            .background(palette.canvas)
            .overlay(
                Color.black.opacity(dimOpacity)
                    .allowsHitTesting(false)
            )
            .blur(radius: blurRadius)
            .scaleEffect(scale)
            .offset(x: parallaxX)
            .shadow(
                color: Color.black.opacity(edgeShadow),
                radius: edgeShadow > 0 ? 22 : 0,
                x: clampedDelta >= 0 ? -10 : 10,
                y: 0
            )
            .zIndex(Double(10.0 - d * 5.0))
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
