import SwiftUI

/// Shared exact cubic-bezier variable-speed curve used by BOTH the launch splash
/// and interactive in-app NodeWeare triangle logos (single-edge 120° whip rotation).
enum TriangleSpinCurve {
    /// Steep ease-in -> fast mid-whip -> long silky settle: cubic-bezier(0.78, 0.0, 0.14, 1.0).
    static func progress(_ x: Double) -> Double {
        solveCubicBezier(x, x1: 0.78, y1: 0.0, x2: 0.14, y2: 1.0)
    }

    static func velocity(_ x: Double) -> Double {
        guard x > 0.01 && x < 0.99 else { return 0 }
        let eps = 0.004
        let prev = progress(max(0, x - eps))
        let next = progress(min(1, x + eps))
        return min(abs(next - prev) / (2 * eps), 3.2)
    }

    static func solveCubicBezier(_ x: Double, x1: Double, y1: Double, x2: Double, y2: Double) -> Double {
        if x <= 0 { return 0 }
        if x >= 1 { return 1 }

        func sampleX(_ t: Double) -> Double {
            let inv = 1 - t
            return 3 * inv * inv * t * x1 + 3 * inv * t * t * x2 + t * t * t
        }
        func derivX(_ t: Double) -> Double {
            let inv = 1 - t
            return 3 * inv * inv * x1 + 6 * inv * t * (x2 - x1) + 3 * t * t * (1 - x2)
        }
        func sampleY(_ t: Double) -> Double {
            let inv = 1 - t
            return 3 * inv * inv * t * y1 + 3 * inv * t * t * y2 + t * t * t
        }

        var t = x
        for _ in 0..<6 {
            let err = sampleX(t) - x
            let d = derivX(t)
            if abs(err) < 1e-5 || abs(d) < 1e-6 { break }
            t = min(max(t - err / d, 0), 1)
        }
        return sampleY(t)
    }
}

/// Interactive in-app NodeWeare logo: tapping rebounds elastically and plays the exact same
/// 120° single-edge cubic-bezier whip rotation + angular motion blur as the launch splash.
struct InteractiveSpinningLogoMark: View {
    @Environment(\.appLanguage) private var lang
    var size: CGFloat = 56
    var showFrame: Bool = true
    var accessibilityID: String? = nil

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var baseAngle: Double = 0
    @State private var spinStart: Date? = nil
    @State private var isSpinning = false
    @State private var reboundScale: CGFloat = 1.0

    private let spinDuration: TimeInterval = 0.96

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let corner = size * 0.28
        let triSize = showFrame ? size * 0.78 : size

        Button {
            triggerSpin()
        } label: {
            TimelineView(.animation(minimumInterval: 1.0 / 120.0, paused: !isSpinning)) { timeline in
                let elapsed = spinStart.map { max(0, timeline.date.timeIntervalSince($0)) } ?? 0
                let u = isSpinning ? min(elapsed / spinDuration, 1.0) : 0
                let deltaAngle = isSpinning ? TriangleSpinCurve.progress(u) * 120.0 : 0
                let speed = isSpinning ? TriangleSpinCurve.velocity(u) : 0
                let totalAngle = baseAngle + deltaAngle

                ZStack {
                    if showFrame {
                        RoundedRectangle(cornerRadius: corner, style: .continuous)
                            .fill(palette.surfaceMuted)
                            .overlay(
                                RoundedRectangle(cornerRadius: corner, style: .continuous)
                                    .strokeBorder(
                                        isSpinning ? palette.accent.opacity(0.45) : palette.hairline,
                                        lineWidth: isSpinning ? 1.2 : 1.0
                                    )
                            )
                    }

                    ZStack {
                        if !reduceMotion && isSpinning && speed > 0.16 {
                            ForEach(1...6, id: \.self) { step in
                                let lagDeg = Double(step) * speed * 3.6
                                let ghostAlpha = max(0, (0.34 - Double(step) * 0.048) * min(1.0, speed * 0.85))
                                NodeWeareTriangleLogo(size: triSize)
                                    .rotationEffect(.degrees(totalAngle - lagDeg))
                                    .blur(radius: CGFloat(step) * CGFloat(speed) * 0.65)
                                    .opacity(ghostAlpha)
                            }
                        }

                        NodeWeareTriangleLogo(size: triSize)
                            .rotationEffect(.degrees(reduceMotion ? baseAngle : totalAngle))
                            .blur(radius: (!reduceMotion && isSpinning) ? CGFloat(speed) * 0.85 : 0)
                    }
                    .clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
                }
                .frame(width: size, height: size)
                .scaleEffect(reboundScale)
                .onChange(of: timeline.date) { _, _ in
                    if isSpinning && elapsed >= spinDuration {
                        baseAngle = (baseAngle + 120.0).truncatingRemainder(dividingBy: 360.0)
                        isSpinning = false
                        spinStart = nil
                    }
                }
            }
        }
        .buttonStyle(SpringPressButtonStyle(scale: 0.86, haptic: false))
        .accessibilityLabel(lang.t("NodeWeare 徽标", jp: "NodeWeare ロゴ", en: "NodeWeare logo"))
        .accessibilityHint(lang.t("点击旋转徽标", jp: "タップしてロゴを回転", en: "Tap to spin the logo"))
        .accessibilityIdentifier(accessibilityID ?? "interactive-logo")
    }

    private func triggerSpin() {
        TactileHaptics.impact(.medium, intensity: 0.72)

        // Elastic press-rebound impulse: pop slightly up then settle smoothly back to 1.0
        withAnimation(.spring(response: 0.22, dampingFraction: 0.48)) {
            reboundScale = 1.12
        } completion: {
            withAnimation(.spring(response: 0.34, dampingFraction: 0.66)) {
                reboundScale = 1.0
            }
        }

        // If already mid-spin, bank current angle cleanly before starting a fresh 120° curve spin
        if isSpinning, let start = spinStart {
            let elapsed = max(0, Date().timeIntervalSince(start))
            let u = min(elapsed / spinDuration, 1.0)
            baseAngle = (baseAngle + TriangleSpinCurve.progress(u) * 120.0).truncatingRemainder(dividingBy: 360.0)
        }
        spinStart = Date()
        isSpinning = true
    }
}

/// Launch splash using ONLY the bare 3-node NodeWeare triangle (no square border):
/// - Phase 1 (0.00s -> 1.06s): Single-edge 120° rotation along cubic-bezier(0.78, 0.0, 0.14, 1.0)
///   with velocity-driven rotational motion blur trails.
/// - Phase 2 (1.06s -> 1.72s): Rack-focus Gaussian blur handoff — the Logo blurs OUT (0 -> 32pt)
///   while the background app controls sharpen IN along a matching curve (28pt -> 0pt).
struct SplashOverlayView: View {
    @Environment(\.appLanguage) private var lang
    @Binding var backgroundBlur: CGFloat
    @Binding var backgroundScale: CGFloat
    let onFinish: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var startTime = Date()
    @State private var finished = false

    private let spinDuration: TimeInterval = 1.06
    private let handoffDuration: TimeInterval = 0.66
    private var totalDuration: TimeInterval { spinDuration + handoffDuration }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        TimelineView(.animation(minimumInterval: 1.0 / 120.0, paused: finished)) { timeline in
            let elapsed = max(0, timeline.date.timeIntervalSince(startTime))
            let frame = evaluate(elapsed: elapsed)

            ZStack {
                palette.canvas
                    .opacity(frame.backdropOpacity)
                    .ignoresSafeArea()

                Circle()
                    .fill(
                        RadialGradient(
                            colors: [
                                palette.accent.opacity(palette.isDark ? 0.24 : 0.12),
                                Color.clear,
                            ],
                            center: .center,
                            startRadius: 6,
                            endRadius: 150
                        )
                    )
                    .frame(width: 280, height: 280)
                    .opacity(frame.backdropOpacity * frame.logoOpacity)

                ZStack {
                    if !reduceMotion && frame.angularSpeed > 0.15 && frame.exitProgress < 0.05 {
                        ForEach(1...7, id: \.self) { step in
                            let lagDeg = Double(step) * frame.angularSpeed * 3.8
                            let ghostAlpha = max(0, (0.36 - Double(step) * 0.044) * min(1.0, frame.angularSpeed * 0.9))
                            NodeWeareTriangleLogo(size: 126)
                                .rotationEffect(.degrees(frame.angle - lagDeg))
                                .blur(radius: CGFloat(step) * CGFloat(frame.angularSpeed) * 0.95)
                                .opacity(ghostAlpha * frame.logoOpacity)
                        }
                    }

                    NodeWeareTriangleLogo(size: 126)
                        .rotationEffect(.degrees(reduceMotion ? 0 : frame.angle))
                        .blur(radius: frame.logoBlur)
                        .scaleEffect(frame.logoScale)
                        .opacity(frame.logoOpacity)
                }
            }
            .onChange(of: timeline.date) { _, _ in
                guard !finished else { return }
                backgroundBlur = frame.backgroundBlur
                backgroundScale = frame.backgroundScale
                if elapsed >= totalDuration {
                    complete()
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(lang.t("NodeWeare 启动动画", jp: "NodeWeare 起動アニメーション", en: "NodeWeare launch animation"))
        .accessibilityIdentifier("splash-overlay")
        .onAppear {
            startTime = Date()
            finished = false
            backgroundBlur = 28
            backgroundScale = 0.96
        }
        .task {
            try? await Task.sleep(for: .milliseconds(1850))
            if !finished { complete() }
        }
    }

    private func complete() {
        finished = true
        backgroundBlur = 0
        backgroundScale = 1.0
        onFinish()
    }

    private struct FrameState {
        var angle: Double
        var angularSpeed: Double
        var logoBlur: CGFloat
        var logoScale: CGFloat
        var logoOpacity: Double
        var backdropOpacity: Double
        var backgroundBlur: CGFloat
        var backgroundScale: CGFloat
        var exitProgress: Double
    }

    private func evaluate(elapsed t: TimeInterval) -> FrameState {
        let u = min(max(t / spinDuration, 0), 1)
        let p = TriangleSpinCurve.progress(u)
        let speed = TriangleSpinCurve.velocity(u)
        let angle = p * 120.0

        let spinScale = 1.0 + sin(u * .pi) * 0.06
        let velocityBlur = reduceMotion ? 0 : CGFloat(speed) * 1.15

        let exitRaw = min(max((t - spinDuration) / handoffDuration, 0), 1)
        let exitEase = TriangleSpinCurve.solveCubicBezier(exitRaw, x1: 0.32, y1: 0.0, x2: 0.18, y2: 1.0)

        let logoOutBlur = CGFloat(pow(exitEase, 1.25) * 32.0)
        let logoBlur = velocityBlur + logoOutBlur
        let logoScale = CGFloat(spinScale + exitEase * 0.18)
        let logoOpacity = max(0, 1.0 - pow(exitEase, 1.1))
        let backdropOpacity = max(0, 1.0 - pow(exitEase, 0.85))

        let bgBlur = CGFloat(pow(1.0 - exitEase, 1.65) * 28.0)
        let bgScale = CGFloat(0.96 + exitEase * 0.04)

        return FrameState(
            angle: angle,
            angularSpeed: speed,
            logoBlur: logoBlur,
            logoScale: logoScale,
            logoOpacity: logoOpacity,
            backdropOpacity: backdropOpacity,
            backgroundBlur: bgBlur,
            backgroundScale: bgScale,
            exitProgress: exitEase
        )
    }
}
