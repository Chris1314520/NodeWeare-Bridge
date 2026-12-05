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

/// Live vertical scroll telemetry shared by `.trackVerticalScrollDepth()` down to every control inside a ScrollView.
struct VerticalScrollDepth: Equatable, Sendable {
    /// Normalized continuous pull/scroll intensity (0 at rest, smoothly 0 -> 1 pixel-by-pixel as user pulls/scrolls).
    var intensity: CGFloat = 0
    /// Direction of travel: -1 pulling down / toward top, +1 scrolling down, 0 resting.
    var direction: CGFloat = 0
}

private struct VerticalScrollDepthKey: EnvironmentKey {
    static let defaultValue = VerticalScrollDepth()
}

extension EnvironmentValues {
    var verticalScrollDepth: VerticalScrollDepth {
        get { self[VerticalScrollDepthKey.self] }
        set { self[VerticalScrollDepthKey.self] = newValue }
    }
}

/// Tracks real vertical scroll displacement (0 at rest, continuous pixel-by-pixel pull distance while dragging)
/// and smoothly springs back to crisp clarity when the scroll view settles to `.idle`.
private struct VerticalScrollDepthTrackModifier: ViewModifier {
    @State private var depth = VerticalScrollDepth()
    @State private var anchorOffsetY: CGFloat = 0
    @State private var currentOffsetY: CGFloat = 0
    @State private var isScrolling = false

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *) {
            content
                .onScrollPhaseChange { _, newPhase in
                    switch newPhase {
                    case .interacting, .tracking:
                        if !isScrolling {
                            anchorOffsetY = currentOffsetY
                        }
                        isScrolling = true
                    case .decelerating, .animating:
                        isScrolling = true
                    case .idle:
                        isScrolling = false
                        anchorOffsetY = currentOffsetY
                        if depth.intensity > 0 {
                            withAnimation(.spring(response: 0.42, dampingFraction: 0.88)) {
                                depth = VerticalScrollDepth(intensity: 0, direction: 0)
                            }
                        }
                    @unknown default:
                        isScrolling = false
                    }
                }
                .onScrollGeometryChange(for: CGFloat.self) { geo in
                    geo.contentOffset.y + geo.contentInsets.top
                } action: { _, newOffset in
                    currentOffsetY = newOffset
                    let delta = newOffset - anchorOffsetY
                    // Overscroll past top always counts even before phase flips
                    let pullDistance = isScrolling ? max(abs(delta), newOffset < 0 ? abs(newOffset) : 0) : (newOffset < -1 ? abs(newOffset) : 0)
                    let rawIntensity = min(pullDistance / 110.0, 1.0)
                    // 125-step quantization keeps 120Hz motion silky while avoiding sub-pixel state thrash
                    let quantized = (rawIntensity * 125.0).rounded() / 125.0
                    let dir: CGFloat = delta < -0.5 ? -1 : (delta > 0.5 ? 1 : depth.direction)
                    if abs(quantized - depth.intensity) >= 0.008 || (quantized == 0 && depth.intensity != 0) {
                        depth = VerticalScrollDepth(intensity: quantized, direction: quantized > 0 ? dir : 0)
                    }
                }
                .environment(\.verticalScrollDepth, depth)
        } else {
            content
        }
    }
}

/// Continuous, high-granularity pull-distance Gaussian blur for vertical scrolling:
/// - At rest (`intensity == 0`): 100% razor sharp (`blur = 0`, zero GPU blur overhead).
/// - While pulling/scrolling: EVERY pixel of pull continuously modulates EVERY visible control's blur
///   proportional to both live pull distance and continuous spatial distance from the focal zone.
struct CurvedScrollDepthBlurModifier: ViewModifier {
    @Environment(\.verticalScrollDepth) private var depth
    var maxBlur: CGFloat = 10.5
    var maxScaleDrop: CGFloat = 0.042

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *) {
            let activeIntensity = depth.intensity
            let travelDirection = depth.direction

            content.visualEffect { view, proxy in
                guard activeIntensity > 0.004,
                      let bounds = proxy.bounds(of: .scrollView),
                      bounds.height > 1 else {
                    return view
                        .blur(radius: 0)
                        .scaleEffect(1.0)
                        .opacity(1.0)
                }

                let h = bounds.height
                let frame = proxy.frame(in: .scrollView)
                // Focal band shifts subtly with travel direction so controls progressively further away blur smoothly
                let focusY = travelDirection < 0 ? (h * 0.34) : (h * 0.46)
                let normDist = min(abs(frame.midY - focusY) / max(h * 0.52, 1), 1.35)
                let spatialCurve = CGFloat(pow(Double(normDist), 1.35))
                // Gentle ambient response (14%) + smooth distance gradient (86%) -> zero cliff, every control breathes with pull distance
                let combined = min(activeIntensity * (0.14 + 0.86 * spatialCurve), 1.0)

                return view
                    .blur(radius: combined * maxBlur)
                    .scaleEffect(1.0 - min(activeIntensity * spatialCurve, 1.0) * maxScaleDrop)
                    .opacity(1.0 - Double(min(activeIntensity * spatialCurve, 1.0)) * 0.16)
            }
        } else {
            content.scrollTransition(.interactive, axis: .vertical) { view, phase in
                let d = abs(phase.value)
                let curved = CGFloat(pow(Double(min(d, 1.0)), 1.75))
                return view
                    .blur(radius: curved * maxBlur * 0.85)
                    .scaleEffect(1.0 - curved * maxScaleDrop)
                    .opacity(1.0 - Double(curved) * 0.16)
            }
        }
    }
}

extension View {
    func trackVerticalScrollDepth() -> some View {
        modifier(VerticalScrollDepthTrackModifier())
    }

    func curvedScrollDepthBlur(maxBlur: CGFloat = 10.5, maxScaleDrop: CGFloat = 0.042) -> some View {
        modifier(CurvedScrollDepthBlurModifier(maxBlur: maxBlur, maxScaleDrop: maxScaleDrop))
    }

    /// T3 Code ControlPill circular glass button styling (native iOS 26 .glassEffect on iOS 26+, tactile card fallback on 17-18).
    @ViewBuilder
    func glassCircleControl(palette: AppPalette) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            self
                .frame(width: 44, height: 44)
                .glassEffect(.regular.interactive(), in: .circle)
        } else {
            self
                .frame(width: 44, height: 44)
                .background(
                    Circle()
                        .fill(palette.surface)
                        .overlay(Circle().strokeBorder(palette.hairline, lineWidth: 0.8))
                        .shadow(color: palette.cardShadow, radius: 8, y: 3)
                )
        }
        #else
        self
            .frame(width: 44, height: 44)
            .background(
                Circle()
                    .fill(palette.surface)
                    .overlay(Circle().strokeBorder(palette.hairline, lineWidth: 0.8))
                    .shadow(color: palette.cardShadow, radius: 8, y: 3)
            )
        #endif
    }
}

/// T3 Code inspired elevated grouped card with crisp hairline and automatic curved vertical-scroll depth blur.
struct ElevatedCard<Content: View>: View {
    @Environment(\.colorScheme) private var scheme
    var padding: CGFloat = 16
    var cornerRadius: CGFloat = AppMetrics.cardRadius
    var scrollDepthBlur: Bool = true
    @ViewBuilder var content: () -> Content

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let card = content()
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(palette.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                            .strokeBorder(palette.hairline, lineWidth: 0.85)
                    )
                    .shadow(color: palette.cardShadow, radius: 12, y: 4)
            )
        if scrollDepthBlur {
            card.curvedScrollDepthBlur()
        } else {
            card
        }
    }
}

/// Liquid Glass Toggle:
/// - On iOS 26+ (Xcode 26 SDK): uses Apple's genuine native Liquid Glass Toggle (matching Settings VPN switch).
/// - On iOS 17-18: uses our interactive refractive liquid droplet toggle.
struct LiquidGlassToggle: View {
    @Binding var isOn: Bool
    var disabled: Bool = false
    var accessibilityLabelText: String = "开关"

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            Toggle(accessibilityLabelText, isOn: $isOn)
                .labelsHidden()
                .disabled(disabled)
                .onChange(of: isOn) { _, _ in
                    TactileHaptics.impact(.light, intensity: 0.6)
                }
                .accessibilityLabel(accessibilityLabelText)
        } else {
            FallbackLiquidGlassToggle(isOn: $isOn, disabled: disabled, accessibilityLabelText: accessibilityLabelText)
        }
        #else
        FallbackLiquidGlassToggle(isOn: $isOn, disabled: disabled, accessibilityLabelText: accessibilityLabelText)
        #endif
    }
}

private struct FallbackLiquidGlassToggle: View {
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
        dragProgress ?? (isOn ? 1 : 0)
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
                .animation(.easeInOut(duration: 0.2), value: effectiveProgress > 0.5)

            Capsule()
                .fill(isInteracting ? Color.white.opacity(palette.isDark ? 0.24 : 0.42) : Color.white)
                .overlay(
                    Capsule()
                        .strokeBorder(
                            AngularGradient(
                                colors: isInteracting
                                    ? [.white, .cyan.opacity(0.6), .indigo.opacity(0.45), .white]
                                    : [.white.opacity(0.85)],
                                center: .center
                            ),
                            lineWidth: isInteracting ? 1.5 : 0.5
                        )
                )
                .shadow(color: Color.black.opacity(0.16), radius: isInteracting ? 8 : 3, y: 2)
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
                    dragProgress = min(max(start + value.translation.width / max(travel, 1), 0), 1)
                }
                .onEnded { value in
                    let finalState = abs(value.translation.width) < 6 ? !isOn : ((dragProgress ?? (isOn ? 1 : 0)) >= 0.5)
                    if finalState != isOn { TactileHaptics.impact(.medium, intensity: 0.65) }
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

/// Interactive Liquid Glass segmented control:
/// - On iOS 26+ (Xcode 26 SDK): uses Apple's native Liquid Glass segmented Picker (real magnifying droplet).
/// - On iOS 17-18: uses our custom scrubbable sliding glass pill.
struct LiquidGlassSegmentedControl<Option: Identifiable & Hashable>: View {
    let options: [Option]
    @Binding var selection: Option
    let title: (Option) -> String
    var icon: ((Option) -> String)? = nil
    var accessibilityID: ((Option) -> String)? = nil

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            Picker("", selection: $selection) {
                ForEach(options) { option in
                    Text(title(option))
                        .tag(option)
                }
            }
            .pickerStyle(.segmented)
            .controlSize(.large)
            .onChange(of: selection) { _, _ in
                TactileHaptics.selection()
            }
        } else {
            FallbackGlassSegmentedControl(
                options: options,
                selection: $selection,
                title: title,
                icon: icon,
                accessibilityID: accessibilityID
            )
        }
        #else
        FallbackGlassSegmentedControl(
            options: options,
            selection: $selection,
            title: title,
            icon: icon,
            accessibilityID: accessibilityID
        )
        #endif
    }
}

private struct FallbackGlassSegmentedControl<Option: Identifiable & Hashable>: View {
    let options: [Option]
    @Binding var selection: Option
    let title: (Option) -> String
    var icon: ((Option) -> String)? = nil
    var accessibilityID: ((Option) -> String)? = nil

    @Environment(\.colorScheme) private var scheme
    @State private var dragFraction: CGFloat? = nil
    @State private var isDragging = false

    private var selectedIndex: Int { options.firstIndex(of: selection) ?? 0 }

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
                    .overlay(Capsule().strokeBorder(palette.hairline, lineWidth: 0.75))

                Capsule()
                    .fill(palette.isDark ? Color.white.opacity(0.18) : Color.white)
                    .shadow(color: palette.glassShadow.opacity(0.55), radius: 5, y: 2)
                    .frame(width: max(segmentWidth, 20), height: geo.size.height - inset * 2)
                    .offset(x: inset + progress * segmentWidth)
                    .animation(AppMetrics.pillSpring, value: progress)

                HStack(spacing: 0) {
                    ForEach(Array(options.enumerated()), id: \.element.id) { idx, option in
                        let isActive = Int(round(progress)) == idx
                        Button {
                            guard selection != option else { return }
                            TactileHaptics.selection()
                            withAnimation(AppMetrics.pillSpring) { selection = option }
                        } label: {
                            HStack(spacing: 5) {
                                if let icon {
                                    Image(systemName: icon(option)).font(.caption.weight(.semibold))
                                }
                                Text(title(option))
                                    .font(.subheadline.weight(isActive ? .semibold : .medium))
                                    .lineLimit(1)
                            }
                            .foregroundStyle(isActive ? palette.ink : palette.inkSecondary)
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
                        isDragging = true
                        let raw = (value.location.x - inset - segmentWidth * 0.5) / max(segmentWidth, 1)
                        dragFraction = min(max(raw, 0), CGFloat(count - 1))
                    }
                    .onEnded { _ in
                        if let dragFraction {
                            let targetIdx = min(max(Int(round(dragFraction)), 0), count - 1)
                            withAnimation(AppMetrics.pillSpring) { selection = options[targetIdx] }
                        }
                        withAnimation(AppMetrics.bounceSpring) { dragFraction = nil; isDragging = false }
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
            return [Color(red: 0.14, green: 0.62, blue: 0.55), Color(red: 0.08, green: 0.44, blue: 0.47)]
        case "openai-compat":
            return [Color(red: 0.18, green: 0.36, blue: 0.92), Color(red: 0.36, green: 0.25, blue: 0.88)]
        default:
            return [Color(red: 0.16, green: 0.39, blue: 0.92), Color(red: 0.10, green: 0.26, blue: 0.78)]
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
