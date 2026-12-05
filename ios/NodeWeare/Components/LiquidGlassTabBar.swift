import SwiftUI

/// Floating iOS 26-inspired Liquid Glass 5-Tab Bar.
/// - Direct single-tap jumps immediately to any target tab (never stops at an intermediate tab).
/// - Continuous finger scrubbing lifts an inflated refractive crystal droplet with prismatic specular edges.
/// - Tracks live horizontal page-swipe progress pixel-for-pixel.
struct LiquidGlassTabBar: View {
    let selectedTab: AppTab
    let pageProgress: CGFloat
    let pendingApprovals: Int
    let onSelect: (AppTab) -> Void
    let onLiveScrub: (CGFloat?) -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var scrubProgress: CGFloat? = nil
    @State private var isScrubbing = false
    @State private var lastHapticIndex: Int = 0

    private let tabs = AppTab.allCases

    private var activeProgress: CGFloat {
        if let scrubProgress { return scrubProgress }
        return pageProgress
    }

    private var isLiquidExpanded: Bool {
        if isScrubbing { return true }
        let fractional = abs(pageProgress - round(pageProgress))
        return fractional > 0.04
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let count = CGFloat(tabs.count)
        let barInset: CGFloat = 5

        GeometryReader { geo in
            let innerWidth = max(geo.size.width - barInset * 2, 1)
            let slotWidth = innerWidth / count
            let pillWidth = slotWidth + (isLiquidExpanded ? 14 : 4)
            let pillHeight = AppMetrics.tabBarHeight - barInset * 2 + (isLiquidExpanded ? 10 : 0)
            let clamped = min(max(activeProgress, 0), count - 1)
            let pillCenterX = barInset + (clamped + 0.5) * slotWidth
            let stretchX: CGFloat = isLiquidExpanded ? 1.04 : 1.0

            ZStack {
                // Floating translucent capsule dock
                Capsule()
                    .fill(.ultraThinMaterial)
                    .overlay(
                        Capsule()
                            .fill(
                                LinearGradient(
                                    colors: palette.isDark
                                        ? [Color.white.opacity(0.10), Color.white.opacity(0.03)]
                                        : [Color.white.opacity(0.72), Color.white.opacity(0.45)],
                                    startPoint: .top,
                                    endPoint: .bottom
                                )
                            )
                    )
                    .overlay(
                        Capsule()
                            .strokeBorder(
                                LinearGradient(
                                    colors: palette.isDark
                                        ? [Color.white.opacity(0.24), Color.white.opacity(0.06)]
                                        : [Color.white.opacity(0.95), Color.black.opacity(0.08)],
                                    startPoint: .top,
                                    endPoint: .bottom
                                ),
                                lineWidth: 0.9
                            )
                    )
                    .shadow(color: palette.glassShadow, radius: 22, y: 10)
                    .shadow(color: palette.glassShadow.opacity(0.4), radius: 4, y: 2)

                // Refractive Liquid Glass Droplet Indicator
                LiquidGlassDroplet(
                    isExpanded: isLiquidExpanded,
                    isDark: palette.isDark,
                    accent: palette.accent
                )
                .frame(width: pillWidth, height: pillHeight)
                .scaleEffect(x: stretchX, y: isLiquidExpanded ? 1.06 : 1.0)
                .position(x: pillCenterX, y: geo.size.height / 2)
                .animation(isScrubbing ? .interactiveSpring(response: 0.18, dampingFraction: 0.78) : AppMetrics.pillSpring, value: pillCenterX)
                .animation(AppMetrics.bounceSpring, value: isLiquidExpanded)

                // 5 Tab Items
                HStack(spacing: 0) {
                    ForEach(tabs) { tab in
                        let distance = abs(clamped - CGFloat(tab.rawValue))
                        let focus = max(0, 1 - distance)
                        let isSelected = selectedTab == tab && !isScrubbing
                        let isCenterMe = tab == .me

                        Button {
                            TactileHaptics.impact(.light, intensity: 0.65)
                            onSelect(tab)
                        } label: {
                            VStack(spacing: 3) {
                                ZStack(alignment: .topTrailing) {
                                    Image(systemName: focus > 0.5 ? tab.activeSymbol : tab.symbol)
                                        .font(.system(size: isCenterMe ? 21 : 19, weight: focus > 0.5 ? .semibold : .medium))
                                        .symbolRenderingMode(.hierarchical)
                                        .scaleEffect(1.0 + focus * (isLiquidExpanded ? 0.16 : 0.06))

                                    if tab == .activity && pendingApprovals > 0 {
                                        Text(pendingApprovals > 9 ? "9+" : "\(pendingApprovals)")
                                            .font(.system(size: 10, weight: .bold).monospacedDigit())
                                            .foregroundStyle(.white)
                                            .padding(.horizontal, 4.5)
                                            .padding(.vertical, 1.5)
                                            .background(palette.redline, in: Capsule())
                                            .offset(x: 11, y: -5)
                                    }
                                }

                                Text(tab.title)
                                    .font(.system(size: 11, weight: focus > 0.5 ? .semibold : .medium))
                                    .lineLimit(1)
                            }
                            .foregroundStyle(
                                focus > 0.45
                                    ? palette.accent
                                    : (isSelected ? palette.accent : palette.inkSecondary)
                            )
                            .frame(width: slotWidth, height: AppMetrics.tabBarHeight)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(SpringPressButtonStyle(scale: 0.90, haptic: false))
                        .accessibilityIdentifier(tab.accessibilityID)
                        .accessibilityLabel(tab.title)
                        .accessibilityAddTraits(selectedTab == tab ? .isSelected : [])
                    }
                }
                .padding(.horizontal, barInset)
            }
            .simultaneousGesture(
                DragGesture(minimumDistance: 8, coordinateSpace: .local)
                    .onChanged { value in
                        guard abs(value.translation.width) >= abs(value.translation.height) * 0.6 else { return }
                        if !isScrubbing {
                            isScrubbing = true
                            lastHapticIndex = selectedTab.rawValue
                            TactileHaptics.impact(.light, intensity: 0.5)
                        }
                        let raw = (value.location.x - barInset - slotWidth * 0.5) / max(slotWidth, 1)
                        // Subtle rubber-band overshoot at the left/right edges
                        let progress: CGFloat
                        if raw < 0 {
                            progress = raw * 0.18
                        } else if raw > count - 1 {
                            progress = (count - 1) + (raw - (count - 1)) * 0.18
                        } else {
                            progress = raw
                        }
                        scrubProgress = progress
                        onLiveScrub(progress)

                        let nearest = min(max(Int(round(progress)), 0), tabs.count - 1)
                        if nearest != lastHapticIndex {
                            lastHapticIndex = nearest
                            TactileHaptics.selection()
                        }
                    }
                    .onEnded { value in
                        guard isScrubbing else { return }
                        let finalRaw = (value.location.x - barInset - slotWidth * 0.5) / max(slotWidth, 1)
                        let targetIdx = min(max(Int(round(finalRaw)), 0), tabs.count - 1)
                        let targetTab = tabs[targetIdx]
                        TactileHaptics.impact(.light, intensity: 0.6)
                        withAnimation(AppMetrics.pillSpring) {
                            isScrubbing = false
                            scrubProgress = nil
                        }
                        onLiveScrub(nil)
                        onSelect(targetTab)
                    }
            )
        }
        .frame(height: AppMetrics.tabBarHeight)
        .padding(.horizontal, 14)
        .padding(.bottom, 6)
    }
}

/// Crystal-clear refractive glass lens droplet matching iOS 26 Liquid Glass tab bar highlights.
private struct LiquidGlassDroplet: View {
    let isExpanded: Bool
    let isDark: Bool
    let accent: Color

    var body: some View {
        ZStack {
            // Soft optical body fill
            Capsule()
                .fill(
                    LinearGradient(
                        colors: isExpanded
                            ? [
                                Color.white.opacity(isDark ? 0.24 : 0.42),
                                Color.white.opacity(isDark ? 0.06 : 0.12),
                                Color.white.opacity(isDark ? 0.18 : 0.34),
                            ]
                            : [
                                isDark ? Color.white.opacity(0.16) : Color.white.opacity(0.86),
                                isDark ? Color.white.opacity(0.08) : Color.white.opacity(0.56),
                            ],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )

            // Subtle convex top light bloom
            Capsule()
                .fill(
                    RadialGradient(
                        colors: [
                            Color.white.opacity(isExpanded ? (isDark ? 0.28 : 0.55) : (isDark ? 0.14 : 0.40)),
                            Color.clear,
                        ],
                        center: .top,
                        startRadius: 2,
                        endRadius: 38
                    )
                )

            // Chromatic specular refraction rim (signature iOS 26 liquid lens fringe)
            Capsule()
                .strokeBorder(
                    AngularGradient(
                        colors: isExpanded
                            ? [
                                Color.white.opacity(0.95),
                                Color.cyan.opacity(0.60),
                                accent.opacity(0.55),
                                Color.purple.opacity(0.38),
                                Color.white.opacity(0.92),
                                Color.orange.opacity(0.32),
                                Color.white.opacity(0.95),
                            ]
                            : [
                                Color.white.opacity(isDark ? 0.34 : 0.96),
                                accent.opacity(isDark ? 0.28 : 0.18),
                                Color.white.opacity(isDark ? 0.12 : 0.65),
                                Color.white.opacity(isDark ? 0.34 : 0.96),
                            ],
                        center: .center
                    ),
                    lineWidth: isExpanded ? 1.7 : 1.0
                )
        }
        .shadow(
            color: isExpanded
                ? (isDark ? Color.black.opacity(0.45) : accent.opacity(0.16))
                : (isDark ? Color.black.opacity(0.28) : Color.black.opacity(0.08)),
            radius: isExpanded ? 14 : 6,
            y: isExpanded ? 5 : 2
        )
    }
}
