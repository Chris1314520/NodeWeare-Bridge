import SwiftUI

enum AppAppearance: String, CaseIterable, Identifiable {
    case system
    case light
    case dark

    var id: String { rawValue }

    var title: String {
        switch self {
        case .system: return "跟随系统"
        case .light: return "白天"
        case .dark: return "黑夜"
        }
    }

    var icon: String {
        switch self {
        case .system: return "circle.lefthalf.filled"
        case .light: return "sun.max.fill"
        case .dark: return "moon.stars.fill"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

enum AppTab: Int, CaseIterable, Identifiable, Hashable {
    case devices = 0
    case agents = 1
    case me = 2
    case activity = 3
    case settings = 4

    var id: Int { rawValue }

    var title: String {
        switch self {
        case .devices: return "设备"
        case .agents: return "Agent"
        case .me: return "我"
        case .activity: return "活动"
        case .settings: return "设置"
        }
    }

    var symbol: String {
        switch self {
        case .devices: return "desktopcomputer"
        case .agents: return "bubble.left.and.bubble.right"
        case .me: return "person.crop.circle"
        case .activity: return "shield.lefthalf.filled"
        case .settings: return "gearshape"
        }
    }

    var activeSymbol: String {
        switch self {
        case .devices: return "desktopcomputer"
        case .agents: return "bubble.left.and.bubble.right.fill"
        case .me: return "person.crop.circle.fill"
        case .activity: return "shield.lefthalf.filled"
        case .settings: return "gearshape.fill"
        }
    }

    var accessibilityID: String {
        switch self {
        case .devices: return "tab-devices"
        case .agents: return "tab-agents"
        case .me: return "tab-me"
        case .activity: return "tab-activity"
        case .settings: return "tab-settings"
        }
    }
}

struct AppPalette {
    let scheme: ColorScheme

    var isDark: Bool { scheme == .dark }

    var canvas: Color {
        isDark ? Color(red: 0.055, green: 0.060, blue: 0.075) : Color(red: 0.968, green: 0.962, blue: 0.946)
    }

    var chatCanvas: Color {
        isDark ? Color(red: 0.050, green: 0.054, blue: 0.068) : Color(red: 0.942, green: 0.938, blue: 0.928)
    }

    var surface: Color {
        isDark ? Color(red: 0.105, green: 0.114, blue: 0.138) : Color.white
    }

    var surfaceMuted: Color {
        isDark ? Color(red: 0.145, green: 0.156, blue: 0.188) : Color(red: 0.945, green: 0.938, blue: 0.922)
    }

    var hairline: Color {
        isDark ? Color.white.opacity(0.09) : Color(red: 0.11, green: 0.105, blue: 0.095).opacity(0.09)
    }

    var ink: Color {
        isDark ? Color(red: 0.955, green: 0.960, blue: 0.975) : Color(red: 0.110, green: 0.106, blue: 0.094)
    }

    var inkSecondary: Color {
        isDark ? Color(red: 0.65, green: 0.67, blue: 0.73) : Color(red: 0.37, green: 0.36, blue: 0.33)
    }

    var inkTertiary: Color {
        isDark ? Color(red: 0.46, green: 0.49, blue: 0.56) : Color(red: 0.54, green: 0.52, blue: 0.48)
    }

    var accent: Color {
        isDark ? Color(red: 0.34, green: 0.52, blue: 1.00) : Color(red: 0.169, green: 0.310, blue: 0.847)
    }

    var accentSoft: Color {
        isDark ? accent.opacity(0.20) : Color(red: 0.906, green: 0.929, blue: 0.992)
    }

    var redline: Color {
        isDark ? Color(red: 1.00, green: 0.36, blue: 0.25) : Color(red: 0.769, green: 0.239, blue: 0.133)
    }

    var redlineSoft: Color {
        isDark ? redline.opacity(0.18) : Color(red: 0.984, green: 0.918, blue: 0.894)
    }

    var online: Color {
        isDark ? Color(red: 0.24, green: 0.82, blue: 0.49) : Color(red: 0.180, green: 0.478, blue: 0.306)
    }

    var onlineSoft: Color {
        online.opacity(isDark ? 0.18 : 0.13)
    }

    var warning: Color {
        isDark ? Color(red: 0.96, green: 0.71, blue: 0.24) : Color(red: 0.659, green: 0.416, blue: 0.071)
    }

    var userBubble: Color {
        isDark ? Color(red: 0.20, green: 0.38, blue: 0.92) : Color(red: 0.169, green: 0.310, blue: 0.847)
    }

    var agentBubble: Color {
        isDark ? Color(red: 0.135, green: 0.146, blue: 0.178) : Color.white
    }

    var cardShadow: Color {
        isDark ? Color.black.opacity(0.45) : Color(red: 0.11, green: 0.10, blue: 0.08).opacity(0.07)
    }

    var glassShadow: Color {
        isDark ? Color.black.opacity(0.55) : Color(red: 0.11, green: 0.10, blue: 0.08).opacity(0.14)
    }
}

enum AppMetrics {
    static let tabBarHeight: CGFloat = 64
    static let tabBarBottomClearance: CGFloat = 96
    static let cardRadius: CGFloat = 20
    static let controlRadius: CGFloat = 14
    static let pillSpring = Animation.spring(response: 0.34, dampingFraction: 0.78)
    static let bounceSpring = Animation.spring(response: 0.28, dampingFraction: 0.62)
    static let pageSpring = Animation.spring(response: 0.36, dampingFraction: 0.86)
}

/// Crisp vector rendering of the NodeWeare 3-node icon for splash, profile & empty states.
struct NodeWeareLogoMark: View {
    var size: CGFloat = 88
    var showFrame: Bool = true
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let corner = size * 0.26
        ZStack {
            if showFrame {
                RoundedRectangle(cornerRadius: corner, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: scheme == .dark
                                ? [Color(red: 0.14, green: 0.15, blue: 0.19), Color(red: 0.09, green: 0.10, blue: 0.13)]
                                : [Color(red: 0.992, green: 0.988, blue: 0.976), Color(red: 0.955, green: 0.946, blue: 0.926)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: corner, style: .continuous)
                            .strokeBorder(
                                scheme == .dark
                                    ? Color.white.opacity(0.14)
                                    : Color(red: 0.85, green: 0.83, blue: 0.79),
                                lineWidth: max(1.5, size * 0.032)
                            )
                    )
                    .shadow(
                        color: scheme == .dark ? Color.black.opacity(0.45) : Color.black.opacity(0.10),
                        radius: size * 0.14,
                        y: size * 0.06
                    )
            }

            Canvas { context, canvasSize in
                let w = canvasSize.width
                let h = canvasSize.height
                let topLeft = CGPoint(x: w * 0.315, y: h * 0.365)
                let topRight = CGPoint(x: w * 0.685, y: h * 0.365)
                let bottom = CGPoint(x: w * 0.50, y: h * 0.675)

                let nodeStrokeColor = scheme == .dark
                    ? Color(red: 0.94, green: 0.95, blue: 0.98)
                    : Color(red: 0.085, green: 0.085, blue: 0.085)
                let accentBlue = scheme == .dark
                    ? Color(red: 0.30, green: 0.50, blue: 1.00)
                    : Color(red: 0.106, green: 0.298, blue: 0.878)

                var tri = Path()
                tri.move(to: topLeft)
                tri.addLine(to: topRight)
                tri.addLine(to: bottom)
                tri.closeSubpath()

                context.stroke(
                    tri,
                    with: .color(nodeStrokeColor),
                    style: StrokeStyle(lineWidth: w * 0.056, lineCap: .round, lineJoin: .round)
                )

                let r = w * 0.086
                for pt in [topLeft, topRight] {
                    let rect = CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2)
                    context.fill(Path(ellipseIn: rect), with: .color(nodeStrokeColor))
                }

                let blueRect = CGRect(x: bottom.x - r, y: bottom.y - r, width: r * 2, height: r * 2)
                context.fill(Path(ellipseIn: blueRect), with: .color(accentBlue))
            }
            .padding(showFrame ? size * 0.08 : 0)
        }
        .frame(width: size, height: size)
    }
}
