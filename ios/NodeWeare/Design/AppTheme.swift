import SwiftUI

enum AppAppearance: String, CaseIterable, Identifiable {
    case system
    case light
    case dark

    var id: String { rawValue }

    func title(for lang: AppLanguage) -> String {
        switch self {
        case .system: return lang.t("跟随系统", jp: "システム", en: "System")
        case .light: return lang.t("白天", jp: "ライト", en: "Light")
        case .dark: return lang.t("黑夜", jp: "ダーク", en: "Dark")
        }
    }

    var title: String { title(for: .cn) }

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

    func title(for lang: AppLanguage) -> String {
        switch self {
        case .devices: return lang.t("设备", jp: "デバイス", en: "Devices")
        case .agents: return "Agent"
        case .me: return lang.t("我", jp: "マイ", en: "Me")
        case .activity: return lang.t("活动", jp: "活動", en: "Activity")
        case .settings: return lang.t("设置", jp: "設定", en: "Settings")
        }
    }

    var title: String { title(for: .cn) }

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

/// T3 Code Mobile inspired porcelain-light & true-OLED-obsidian palette tailored for NodeWeare.
struct AppPalette {
    let scheme: ColorScheme

    var isDark: Bool { scheme == .dark }

    // T3 Code --color-screen: #fcfcfc (light) / #0a0a0a (dark)
    var canvas: Color {
        isDark ? Color(red: 0.039, green: 0.039, blue: 0.039) : Color(red: 0.988, green: 0.988, blue: 0.988)
    }

    // Chat backdrop slightly separated from bubbles
    var chatCanvas: Color {
        isDark ? Color(red: 0.039, green: 0.039, blue: 0.039) : Color(red: 0.961, green: 0.961, blue: 0.965)
    }

    // T3 Code --color-card: #ffffff (light) / #111111 (dark)
    var surface: Color {
        isDark ? Color(red: 0.067, green: 0.067, blue: 0.067) : Color.white
    }

    // T3 Code --color-grouped-card: #f4f4f5 (light) / #1a1b1b (dark)
    var surfaceMuted: Color {
        isDark ? Color(red: 0.102, green: 0.106, blue: 0.106) : Color(red: 0.957, green: 0.957, blue: 0.961)
    }

    // T3 Code --color-border: #e4e4e7 (light) / #191919 (dark)
    var hairline: Color {
        isDark ? Color.white.opacity(0.10) : Color(red: 0.894, green: 0.894, blue: 0.906)
    }

    // T3 Code --color-foreground: #27272a (light) / #f5f5f5 (dark)
    var ink: Color {
        isDark ? Color(red: 0.961, green: 0.961, blue: 0.961) : Color(red: 0.153, green: 0.153, blue: 0.165)
    }

    // T3 Code --color-foreground-secondary: #6f6f79 (light) / #838383 (dark)
    var inkSecondary: Color {
        isDark ? Color(red: 0.56, green: 0.56, blue: 0.58) : Color(red: 0.435, green: 0.435, blue: 0.475)
    }

    var inkTertiary: Color {
        isDark ? Color(red: 0.45, green: 0.45, blue: 0.48) : Color(red: 0.54, green: 0.54, blue: 0.58)
    }

    // T3 Code --color-primary: #1b4ed8 (light) / #346bf1 (dark)
    var accent: Color {
        isDark ? Color(red: 0.204, green: 0.420, blue: 0.945) : Color(red: 0.106, green: 0.306, blue: 0.847)
    }

    var accentSoft: Color {
        isDark ? Color(red: 0.071, green: 0.106, blue: 0.204) : Color(red: 0.878, green: 0.902, blue: 0.969)
    }

    // T3 Code --color-danger-foreground / --color-danger
    var redline: Color {
        isDark ? Color(red: 1.00, green: 0.392, blue: 0.404) : Color(red: 0.757, green: 0.00, blue: 0.027)
    }

    var redlineSoft: Color {
        isDark ? Color(red: 0.188, green: 0.071, blue: 0.078) : Color(red: 0.988, green: 0.922, blue: 0.925)
    }

    var online: Color {
        isDark ? Color(red: 0.22, green: 0.82, blue: 0.48) : Color(red: 0.14, green: 0.55, blue: 0.33)
    }

    var onlineSoft: Color {
        online.opacity(isDark ? 0.16 : 0.12)
    }

    var warning: Color {
        isDark ? Color(red: 1.0, green: 0.725, blue: 0.0) : Color(red: 0.733, green: 0.302, blue: 0.0)
    }

    var userBubble: Color {
        isDark ? Color(red: 0.204, green: 0.420, blue: 0.945) : Color(red: 0.106, green: 0.306, blue: 0.847)
    }

    var agentBubble: Color {
        isDark ? Color(red: 0.102, green: 0.106, blue: 0.106) : Color.white
    }

    var cardShadow: Color {
        isDark ? Color.black.opacity(0.45) : Color.black.opacity(0.05)
    }

    var glassShadow: Color {
        isDark ? Color.black.opacity(0.50) : Color.black.opacity(0.11)
    }
}

enum AppMetrics {
    static let tabBarHeight: CGFloat = 62
    static let tabBarBottomClearance: CGFloat = 96
    // T3 Code MOBILE_SHAPE.group.ios = 24
    static let cardRadius: CGFloat = 24
    static let controlRadius: CGFloat = 14
    static let pillSpring = Animation.spring(response: 0.34, dampingFraction: 0.78)
    static let bounceSpring = Animation.spring(response: 0.26, dampingFraction: 0.62)
    static let pageSpring = Animation.spring(response: 0.36, dampingFraction: 0.86)
}

/// Bare equilateral 3-node triangle mark (no outer square border), geometrically centered
/// on its centroid so a 120° single-edge rotation aligns cleanly onto its own symmetry axis.
struct NodeWeareTriangleLogo: View {
    var size: CGFloat = 96
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Canvas { context, canvasSize in
            let w = canvasSize.width
            let h = canvasSize.height
            let center = CGPoint(x: w * 0.5, y: h * 0.5)
            // Equilateral triangle circumradius around centroid so 120° maps vertex -> vertex cleanly
            let radius = min(w, h) * 0.34

            // Angles: bottom apex at +90°, top-right at -30°, top-left at -150°
            func vertex(_ deg: Double) -> CGPoint {
                let rad = deg * .pi / 180.0
                return CGPoint(
                    x: center.x + CGFloat(cos(rad)) * radius,
                    y: center.y + CGFloat(sin(rad)) * radius
                )
            }

            let topLeft = vertex(-150)
            let topRight = vertex(-30)
            let bottom = vertex(90)

            let nodeInk = scheme == .dark
                ? Color(red: 0.96, green: 0.96, blue: 0.97)
                : Color(red: 0.085, green: 0.085, blue: 0.095)
            let cobaltBlue = scheme == .dark
                ? Color(red: 0.24, green: 0.47, blue: 1.00)
                : Color(red: 0.106, green: 0.306, blue: 0.847)

            var tri = Path()
            tri.move(to: topLeft)
            tri.addLine(to: topRight)
            tri.addLine(to: bottom)
            tri.closeSubpath()

            context.stroke(
                tri,
                with: .color(nodeInk),
                style: StrokeStyle(lineWidth: radius * 0.28, lineCap: .round, lineJoin: .round)
            )

            let dotR = radius * 0.42
            for pt in [topLeft, topRight] {
                let rect = CGRect(x: pt.x - dotR, y: pt.y - dotR, width: dotR * 2, height: dotR * 2)
                context.fill(Path(ellipseIn: rect), with: .color(nodeInk))
            }

            let blueRect = CGRect(x: bottom.x - dotR, y: bottom.y - dotR, width: dotR * 2, height: dotR * 2)
            context.fill(Path(ellipseIn: blueRect), with: .color(cobaltBlue))
        }
        .frame(width: size, height: size)
    }
}

/// Framed badge variant for profile/about cards; splash uses bare NodeWeareTriangleLogo directly.
struct NodeWeareLogoMark: View {
    var size: CGFloat = 56
    var showFrame: Bool = true
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let corner = size * 0.28
        ZStack {
            if showFrame {
                RoundedRectangle(cornerRadius: corner, style: .continuous)
                    .fill(palette.surfaceMuted)
                    .overlay(
                        RoundedRectangle(cornerRadius: corner, style: .continuous)
                            .strokeBorder(palette.hairline, lineWidth: 1)
                    )
            }
            NodeWeareTriangleLogo(size: showFrame ? size * 0.78 : size)
        }
        .frame(width: size, height: size)
    }
}
