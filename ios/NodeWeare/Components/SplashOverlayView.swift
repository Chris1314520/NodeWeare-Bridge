import SwiftUI

/// Launch splash featuring the NodeWeare logo entering with Gaussian blur fade-in,
/// curved variable-speed rotation, and angular-velocity-driven rotational motion blur.
struct SplashOverlayView: View {
    let onFinish: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var startTime = Date()
    @State private var finished = false

    private let totalDuration: TimeInterval = 1.55

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        TimelineView(.animation(minimumInterval: 1.0 / 120.0, paused: finished)) { timeline in
            let elapsed = max(0, timeline.date.timeIntervalSince(startTime))
            let state = evaluate(elapsed: elapsed)

            ZStack {
                palette.canvas
                    .ignoresSafeArea()

                // Ambient luminous backdrop behind logo
                Circle()
                    .fill(
                        RadialGradient(
                            colors: [
                                palette.accent.opacity(palette.isDark ? 0.28 : 0.16),
                                Color.clear,
                            ],
                            center: .center,
                            startRadius: 12,
                            endRadius: 180
                        )
                    )
                    .frame(width: 340, height: 340)
                    .scaleEffect(0.7 + state.logoOpacity * 0.4)
                    .opacity(state.backdropOpacity)

                VStack(spacing: 22) {
                    ZStack {
                        // Velocity-driven rotational motion blur trails (visible only during fast curve spin)
                        if !reduceMotion && state.angularSpeed > 0.08 {
                            ForEach(1...6, id: \.self) { step in
                                let lag = Double(step) * state.angularSpeed * 6.5
                                let ghostOpacity = max(0, (0.34 - Double(step) * 0.048) * min(1, state.angularSpeed * 1.4))
                                NodeWeareLogoMark(size: 104, showFrame: true)
                                    .rotationEffect(.degrees(state.angle - lag))
                                    .blur(radius: CGFloat(step) * CGFloat(state.angularSpeed) * 1.65)
                                    .opacity(ghostOpacity * state.logoOpacity)
                            }
                        }

                        // Primary logo with curved rotation + Gaussian blur entrance
                        NodeWeareLogoMark(size: 104, showFrame: true)
                            .rotationEffect(.degrees(reduceMotion ? 0 : state.angle))
                            .blur(radius: state.gaussianBlur + (reduceMotion ? 0 : CGFloat(state.angularSpeed) * 2.2))
                            .scaleEffect(state.logoScale)
                            .opacity(state.logoOpacity)
                    }

                    VStack(spacing: 6) {
                        Text("NodeWeare")
                            .font(.system(size: 26, weight: .bold, design: .rounded))
                            .tracking(-0.4)
                            .foregroundStyle(palette.ink)

                        Text("端到端加密 Agent 伴侣")
                            .font(.subheadline)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    .blur(radius: state.titleBlur)
                    .offset(y: state.titleOffset)
                    .opacity(state.titleOpacity)
                }
            }
            .scaleEffect(state.exitScale)
            .blur(radius: state.exitBlur)
            .opacity(state.overlayOpacity)
            .onChange(of: elapsed >= totalDuration) { _, done in
                if done && !finished {
                    finished = true
                    onFinish()
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("NodeWeare 启动动画")
        .accessibilityIdentifier("splash-overlay")
        .onAppear {
            startTime = Date()
            finished = false
        }
        .task {
            try? await Task.sleep(for: .milliseconds(1650))
            if !finished {
                finished = true
                onFinish()
            }
        }
    }

    private struct FrameState {
        var angle: Double
        var angularSpeed: Double
        var gaussianBlur: CGFloat
        var logoScale: CGFloat
        var logoOpacity: Double
        var titleBlur: CGFloat
        var titleOffset: CGFloat
        var titleOpacity: Double
        var backdropOpacity: Double
        var exitScale: CGFloat
        var exitBlur: CGFloat
        var overlayOpacity: Double
    }

    /// Evaluates smooth S-curve variable-speed rotation + Gaussian blur reveal + clean exit.
    private func evaluate(elapsed t: TimeInterval) -> FrameState {
        // 1. Gaussian blur fade-in: 0.00s -> 0.50s
        let revealT = min(max(t / 0.50, 0), 1)
        let revealEase = 1 - pow(1 - revealT, 3.2)
        let gaussianBlur = CGFloat((1 - revealEase) * 28.0)
        let logoOpacity = min(1, revealEase * 1.15)
        let logoScale = CGFloat(0.72 + 0.28 * revealEase)

        // 2. Curved variable-speed rotation: 0.05s -> 1.08s (720° sweep: gentle start -> fast peak -> silky settle)
        let rotDuration = 1.03
        let rotU = min(max((t - 0.05) / rotDuration, 0), 1)
        let rotProgress = cubicBezierProgress(rotU)
        let eps = 0.004
        let prevP = cubicBezierProgress(max(0, rotU - eps))
        let nextP = cubicBezierProgress(min(1, rotU + eps))
        let speed = rotU > 0 && rotU < 1 ? abs(nextP - prevP) / (2 * eps) : 0
        // Subtle 4° spring settle micro-overshoot right near lock-in
        let settleBoost = rotU > 0.72 && rotU < 1.0 ? sin((rotU - 0.72) / 0.28 * .pi) * 4.5 : 0
        let angle = rotProgress * 360.0 + settleBoost

        // 3. Wordmark blur-reveal: 0.68s -> 1.08s
        let titleU = min(max((t - 0.68) / 0.40, 0), 1)
        let titleEase = 1 - pow(1 - titleU, 3)
        let titleBlur = CGFloat((1 - titleEase) * 10.0)
        let titleOffset = CGFloat((1 - titleEase) * 12.0)

        // 4. Clean exit dissolve: 1.24s -> 1.55s
        let exitU = min(max((t - 1.24) / 0.31, 0), 1)
        let exitEase = exitU * exitU * (3 - 2 * exitU)

        return FrameState(
            angle: angle,
            angularSpeed: min(speed, 2.6),
            gaussianBlur: gaussianBlur,
            logoScale: logoScale,
            logoOpacity: logoOpacity,
            titleBlur: titleBlur,
            titleOffset: titleOffset,
            titleOpacity: titleEase,
            backdropOpacity: revealEase * (1 - exitEase),
            exitScale: CGFloat(1.0 + exitEase * 0.045),
            exitBlur: CGFloat(exitEase * 10.0),
            overlayOpacity: 1 - exitEase
        )
    }

    /// Asymmetric fast-peak / long-deceleration S-curve (approximating CSS cubic-bezier(0.22, 1.0, 0.36, 1.0) blended with initial whip).
    private func cubicBezierProgress(_ u: Double) -> Double {
        if u <= 0 { return 0 }
        if u >= 1 { return 1 }
        // Blend smooth ease-in with dramatic exponential deceleration so the logo accelerates sharply then glides to rest
        let easeIn = u * u * (3 - 2 * u)
        let easeOut = 1 - pow(1 - u, 4.2)
        return easeIn * (1 - u) + easeOut * u
    }
}
