import SwiftUI
import UIKit

enum TactileHaptics {
    @MainActor
    static func impact(_ style: UIImpactFeedbackGenerator.FeedbackStyle = .light, intensity: CGFloat = 0.7) {
        guard UserDefaults.standard.object(forKey: "nw.haptics") as? Bool ?? true else { return }
        let generator = UIImpactFeedbackGenerator(style: style)
        generator.prepare()
        generator.impactOccurred(intensity: intensity)
    }

    @MainActor
    static func selection() {
        guard UserDefaults.standard.object(forKey: "nw.haptics") as? Bool ?? true else { return }
        let generator = UISelectionFeedbackGenerator()
        generator.prepare()
        generator.selectionChanged()
    }

    @MainActor
    static func notification(_ type: UINotificationFeedbackGenerator.FeedbackType) {
        guard UserDefaults.standard.object(forKey: "nw.haptics") as? Bool ?? true else { return }
        let generator = UINotificationFeedbackGenerator()
        generator.prepare()
        generator.notificationOccurred(type)
    }
}

/// Elastic micro-bounce button style for every interactive control across the app.
struct SpringPressButtonStyle: ButtonStyle {
    var scale: CGFloat = 0.96
    var haptic: Bool = true

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1.0)
            .brightness(configuration.isPressed ? -0.02 : 0)
            .animation(AppMetrics.bounceSpring, value: configuration.isPressed)
            .onChange(of: configuration.isPressed) { _, pressed in
                if pressed && haptic {
                    TactileHaptics.impact(.light, intensity: 0.55)
                }
            }
    }
}

/// Elevated paper/obsidian card surface with optional subtle rubber-band vertical nudge on press.
struct ElevatedCard<Content: View>: View {
    @Environment(\.colorScheme) private var scheme
    var padding: CGFloat = 16
    var cornerRadius: CGFloat = AppMetrics.cardRadius
    @ViewBuilder var content: () -> Content

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        content()
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(palette.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                            .strokeBorder(palette.hairline, lineWidth: 0.75)
                    )
                    .shadow(color: palette.cardShadow, radius: 14, y: 5)
            )
    }
}

/// iOS 26-inspired Liquid Glass Toggle Switch with refractive translucent droplet thumb on press/drag.
struct LiquidGlassToggle: View {
    @Binding var isOn: Bool
    var disabled: Bool = false
    var accessibilityLabelText: String = "开关"

    @Environment(\.colorScheme) private var scheme
    @State private var isInteracting = false
    @State private var dragProgress: CGFloat? = nil

    private let trackWidth: CGFloat = 58
    private let trackHeight: CGFloat = 32
    private let restThumbWidth: CGFloat = 28
    private let restThumbHeight: CGFloat = 26

    private var effectiveProgress: CGFloat {
        if let dragProgress { return dragProgress }
        return isOn ? 1 : 0
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let activeThumbWidth: CGFloat = isInteracting ? 38 : restThumbWidth
        let activeThumbHeight: CGFloat = isInteracting ? 34 : restThumbHeight
        let travel = trackWidth - restThumbWidth - 6
        let offsetX = (effectiveProgress - 0.5) * travel

        ZStack {
            Capsule()
                .fill(
                    effectiveProgress > 0.5
                        ? Color(red: 0.21, green: 0.78, blue: 0.42)
                        : (palette.isDark ? Color.white.opacity(0.18) : Color.black.opacity(0.14))
                )
                .frame(width: trackWidth, height: trackHeight)
                .overlay(
                    Capsule()
                        .strokeBorder(
                            Color.white.opacity(palette.isDark ? 0.14 : 0.35),
                            lineWidth: 0.6
                        )
                )
                .animation(.easeInOut(duration: 0.2), value: effectiveProgress > 0.5)

            // Refractive liquid glass droplet thumb
            ZStack {
                if isInteracting {
                    Capsule()
                        .fill(
                            LinearGradient(
                                colors: [
                                    Color.white.opacity(palette.isDark ? 0.28 : 0.48),
                                    Color.white.opacity(palette.isDark ? 0.08 : 0.14),
                                    Color.white.opacity(palette.isDark ? 0.20 : 0.34),
                                ],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )
                        .overlay(
                            Capsule()
                                .strokeBorder(
                                    AngularGradient(
                                        colors: [
                                            Color.white.opacity(0.95),
                                            Color.cyan.opacity(0.55),
                                            Color.indigo.opacity(0.42),
                                            Color.white.opacity(0.85),
                                            Color.green.opacity(effectiveProgress > 0.5 ? 0.50 : 0.20),
                                            Color.white.opacity(0.95),
                                        ],
                                        center: .center
                                    ),
                                    lineWidth: 1.5
                                )
                        )
                        .shadow(color: Color.black.opacity(0.18), radius: 8, y: 3)
                } else {
                    Capsule()
                        .fill(Color.white)
                        .overlay(
                            Capsule()
                                .strokeBorder(Color.white.opacity(0.8), lineWidth: 0.5)
                        )
                        .shadow(color: Color.black.opacity(0.16), radius: 3, y: 1.5)
                }
            }
            .frame(width: activeThumbWidth, height: activeThumbHeight)
            .offset(x: offsetX)
            .animation(AppMetrics.bounceSpring, value: isInteracting)
            .animation(AppMetrics.pillSpring, value: effectiveProgress)
        }
        .frame(width: trackWidth + 10, height: 44)
        .contentShape(Rectangle())
        .opacity(disabled ? 0.45 : 1)
        .allowsHitTesting(!disabled)
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { value in
                    if !isInteracting {
                        isInteracting = true
                        TactileHaptics.impact(.light, intensity: 0.45)
                    }
                    let start: CGFloat = isOn ? 1 : 0
                    let delta = value.translation.width / max(travel, 1)
                    dragProgress = min(max(start + delta, 0), 1)
                }
                .onEnded { value in
                    let finalState: Bool
                    if abs(value.translation.width) < 6 {
                        finalState = !isOn
                    } else {
                        finalState = (dragProgress ?? (isOn ? 1 : 0)) >= 0.5
                    }
                    if finalState != isOn {
                        TactileHaptics.impact(.medium, intensity: 0.65)
                    }
                    withAnimation(AppMetrics.pillSpring) {
                        isOn = finalState
                        dragProgress = nil
                        isInteracting = false
                    }
                }
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityLabelText)
        .accessibilityValue(isOn ? "开启" : "关闭")
        .accessibilityAddTraits(.isButton)
    }
}

/// Interactive Liquid Glass segmented pill with direct tap AND scrub-drag micro-rebound.
struct LiquidGlassSegmentedControl<Option: Identifiable & Hashable>: View {
    let options: [Option]
    @Binding var selection: Option
    let title: (Option) -> String
    var icon: ((Option) -> String)? = nil
    var accessibilityID: ((Option) -> String)? = nil

    @Environment(\.colorScheme) private var scheme
    @State private var dragFraction: CGFloat? = nil
    @State private var isDragging = false

    private var selectedIndex: Int {
        options.firstIndex(of: selection) ?? 0
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let count = max(options.count, 1)
        let progress = dragFraction ?? CGFloat(selectedIndex)

        GeometryReader { geo in
            let inset: CGFloat = 4
            let innerWidth = max(geo.size.width - inset * 2, 1)
            let segmentWidth = innerWidth / CGFloat(count)

            ZStack(alignment: .leading) {
                Capsule()
                    .fill(palette.surfaceMuted)
                    .overlay(
                        Capsule()
                            .strokeBorder(palette.hairline, lineWidth: 0.75)
                    )

                // Sliding glass pill indicator
                Capsule()
                    .fill(
                        LinearGradient(
                            colors: palette.isDark
                                ? [Color.white.opacity(isDragging ? 0.26 : 0.19), Color.white.opacity(isDragging ? 0.12 : 0.10)]
                                : [Color.white.opacity(isDragging ? 0.92 : 0.98), Color.white.opacity(isDragging ? 0.72 : 0.88)],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    )
                    .overlay(
                        Capsule()
                            .strokeBorder(
                                LinearGradient(
                                    colors: isDragging
                                        ? [Color.white.opacity(0.95), Color.cyan.opacity(0.45), palette.accent.opacity(0.35), Color.white.opacity(0.8)]
                                        : [Color.white.opacity(palette.isDark ? 0.25 : 0.95), palette.hairline],
                                    startPoint: .topLeading,
                                    endPoint: .bottomTrailing
                                ),
                                lineWidth: isDragging ? 1.3 : 0.8
                            )
                    )
                    .shadow(color: palette.glassShadow.opacity(isDragging ? 0.9 : 0.55), radius: isDragging ? 10 : 5, y: isDragging ? 4 : 2)
                    .frame(
                        width: max(segmentWidth + (isDragging ? 6 : 0), 20),
                        height: geo.size.height - inset * 2 + (isDragging ? 4 : 0)
                    )
                    .offset(x: inset + progress * segmentWidth - (isDragging ? 3 : 0))
                    .animation(AppMetrics.pillSpring, value: progress)
                    .animation(AppMetrics.bounceSpring, value: isDragging)

                HStack(spacing: 0) {
                    ForEach(Array(options.enumerated()), id: \.element.id) { idx, option in
                        let isActive = Int(round(progress)) == idx
                        Button {
                            guard selection != option else { return }
                            TactileHaptics.selection()
                            withAnimation(AppMetrics.pillSpring) {
                                selection = option
                            }
                        } label: {
                            HStack(spacing: 5) {
                                if let icon {
                                    Image(systemName: icon(option))
                                        .font(.caption.weight(.semibold))
                                }
                                Text(title(option))
                                    .font(.subheadline.weight(isActive ? .semibold : .medium))
                                    .lineLimit(1)
                            }
                            .foregroundStyle(isActive ? palette.ink : palette.inkSecondary)
                            .scaleEffect(isActive && isDragging ? 1.05 : 1.0)
                            .frame(width: segmentWidth, height: geo.size.height - inset * 2)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier(accessibilityID?(option) ?? title(option))
                    }
                }
                .padding(.horizontal, inset)
            }
            .simultaneousGesture(
                DragGesture(minimumDistance: 10)
                    .onChanged { value in
                        guard abs(value.translation.width) > abs(value.translation.height) else { return }
                        if !isDragging {
                            isDragging = true
                            TactileHaptics.impact(.light, intensity: 0.4)
                        }
                        let raw = (value.location.x - inset - segmentWidth * 0.5) / max(segmentWidth, 1)
                        let clamped = min(max(raw, 0), CGFloat(count - 1))
                        let prevIdx = Int(round(dragFraction ?? CGFloat(selectedIndex)))
                        let nextIdx = Int(round(clamped))
                        if prevIdx != nextIdx { TactileHaptics.selection() }
                        dragFraction = clamped
                    }
                    .onEnded { _ in
                        if let dragFraction {
                            let targetIdx = min(max(Int(round(dragFraction)), 0), count - 1)
                            withAnimation(AppMetrics.pillSpring) {
                                selection = options[targetIdx]
                            }
                        }
                        withAnimation(AppMetrics.bounceSpring) {
                            dragFraction = nil
                            isDragging = false
                        }
                    }
            )
        }
        .frame(height: 44)
    }
}

/// QQ / WeChat style rounded-squircle avatar for Agents and users.
struct AgentAvatarView: View {
    let name: String
    let provider: String
    var isOnline: Bool = true
    var isStreaming: Bool = false
    var size: CGFloat = 46

    @Environment(\.colorScheme) private var scheme

    private var gradientColors: [Color] {
        switch provider {
        case "ollama":
            return [Color(red: 0.16, green: 0.62, blue: 0.55), Color(red: 0.10, green: 0.44, blue: 0.47)]
        case "openai-compat":
            return [Color(red: 0.22, green: 0.40, blue: 0.92), Color(red: 0.38, green: 0.28, blue: 0.88)]
        default:
            return [Color(red: 0.25, green: 0.47, blue: 0.94), Color(red: 0.14, green: 0.30, blue: 0.78)]
        }
    }

    private var symbolName: String {
        switch provider {
        case "ollama": return "cpu.fill"
        case "openai-compat": return "sparkles"
        default: return "bubble.left.and.text.bubble.right.fill"
        }
    }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            RoundedRectangle(cornerRadius: size * 0.30, style: .continuous)
                .fill(LinearGradient(colors: gradientColors, startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: size, height: size)
                .overlay(
                    Image(systemName: symbolName)
                        .font(.system(size: size * 0.42, weight: .semibold))
                        .foregroundStyle(.white)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: size * 0.30, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.24), lineWidth: 0.8)
                )

            if isOnline {
                Circle()
                    .fill(isStreaming ? Color.orange : Color(red: 0.20, green: 0.78, blue: 0.42))
                    .frame(width: size * 0.26, height: size * 0.26)
                    .overlay(Circle().strokeBorder(AppPalette(scheme: scheme).surface, lineWidth: 2))
                    .offset(x: 2, y: 2)
            }
        }
        .frame(width: size, height: size)
    }
}
