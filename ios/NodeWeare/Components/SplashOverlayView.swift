import SwiftUI

/// Launch splash using ONLY the bare 3-node NodeWeare triangle (no square border):
/// - Phase 1 (0.00s -> 1.06s): Single-edge 120° rotation along a steep cubic-bezier variable-speed curve
///   (slow anticipation -> dramatic mid-whip with velocity-driven rotational motion blur -> silky settle).
/// - Phase 2 (1.06s -> 1.72s): Rack-focus Gaussian curve handoff — the triangle Logo blurs OUT (0 -> 32pt)
///   while the background app UI underneath sharpens IN along a matching curve (28pt -> 0pt).
struct SplashOverlayView: View {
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
                // Scrim holds opaque during the 120° spin, then dissolves smoothly during rack-focus handoff
                palette.canvas
                    .opacity(frame.backdropOpacity)
                    .ignoresSafeArea()

                // Subtle radial aura behind the bare triangle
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

                // Bare 3-node triangle ONLY (no border frame!)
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
        .accessibilityLabel("NodeWeare 启动动画")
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
        // Phase 1: Single-edge 120° variable-speed rotation along steep cubic-bezier(0.78, 0.0, 0.14, 1.0)
        // Visibly starts slow, whips explosively through the middle, then glides smoothly to rest at 120°.
        let u = min(max(t / spinDuration, 0), 1)
        let p = solveCubicBezier(u, x1: 0.78, y1: 0.0, x2: 0.14, y2: 1.0)
        let eps = 0.004
        let pPrev = solveCubicBezier(max(0, u - eps), x1: 0.78, y1: 0.0, x2: 0.14, y2: 1.0)
        let pNext = solveCubicBezier(min(1, u + eps), x1: 0.78, y1: 0.0, x2: 0.14, y2: 1.0)
        let speed = (u > 0.01 && u < 0.99) ? abs(pNext - pPrev) / (2 * eps) : 0
        let angle = p * 120.0

        // Gentle scale breathing during the whip
        let spinScale = 1.0 + sin(u * .pi) * 0.06
        let velocityBlur = reduceMotion ? 0 : CGFloat(min(speed, 3.2)) * 1.15

        // Phase 2: Rack-focus handoff (1.06s -> 1.72s)
        // Logo blurs OUT along a Gaussian curve (0 -> 32pt); background controls sharpen IN (28pt -> 0pt).
        let exitRaw = min(max((t - spinDuration) / handoffDuration, 0), 1)
        let exitEase = solveCubicBezier(exitRaw, x1: 0.32, y1: 0.0, x2: 0.18, y2: 1.0)

        let logoOutBlur = CGFloat(pow(exitEase, 1.25) * 32.0)
        let logoBlur = velocityBlur + logoOutBlur
        let logoScale = CGFloat(spinScale + exitEase * 0.18)
        let logoOpacity = max(0, 1.0 - pow(exitEase, 1.1))
        let backdropOpacity = max(0, 1.0 - pow(exitEase, 0.85))

        // Background controls stay blurred at 28pt during spin, then sharpen smoothly along curve to 0pt
        let bgBlur = CGFloat(pow(1.0 - exitEase, 1.65) * 28.0)
        let bgScale = CGFloat(0.96 + exitEase * 0.04)

        return FrameState(
            angle: angle,
            angularSpeed: min(speed, 3.2),
            logoBlur: logoBlur,
            logoScale: logoScale,
            logoOpacity: logoOpacity,
            backdropOpacity: backdropOpacity,
            backgroundBlur: bgBlur,
            backgroundScale: bgScale,
            exitProgress: exitEase
        )
    }

    /// Exact Newton-Raphson cubic-bezier(x1, y1, x2, y2) solver returning y(x) for x in [0, 1].
    private func solveCubicBezier(_ x: Double, x1: Double, y1: Double, x2: Double, y2: Double) -> Double {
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
