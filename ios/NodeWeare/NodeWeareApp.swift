import SwiftUI

@main
@MainActor
struct NodeWeareApp: App {
    @StateObject private var workspace = Workspace()
    @Environment(\.scenePhase) private var phase
    @AppStorage("nw.appearance") private var appearanceRaw = AppAppearance.system.rawValue
    @AppStorage("nw.splash") private var splashEnabled = true

    @State private var showSplash = false
    @State private var didEvaluateLaunchSplash = false
    @State private var contentBlur: CGFloat = 0
    @State private var contentScale: CGFloat = 1.0

    private var resolvedAppearance: AppAppearance {
        AppAppearance(rawValue: appearanceRaw) ?? .system
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                RootView(onReplaySplash: {
                    contentBlur = 28
                    contentScale = 0.96
                    showSplash = true
                })
                .environmentObject(workspace)
                .blur(radius: contentBlur)
                .scaleEffect(contentScale)

                if showSplash {
                    SplashOverlayView(
                        backgroundBlur: $contentBlur,
                        backgroundScale: $contentScale
                    ) {
                        showSplash = false
                        contentBlur = 0
                        contentScale = 1.0
                    }
                    .zIndex(10)
                }
            }
            .tint(Color(red: 0.106, green: 0.306, blue: 0.847))
            .preferredColorScheme(resolvedAppearance.colorScheme)
            .onAppear {
                guard !didEvaluateLaunchSplash else { return }
                didEvaluateLaunchSplash = true
                #if DEBUG
                if ProcessInfo.processInfo.arguments.contains("--skip-splash") {
                    showSplash = false
                    contentBlur = 0
                    contentScale = 1.0
                    return
                }
                #endif
                if splashEnabled {
                    contentBlur = 28
                    contentScale = 0.96
                    showSplash = true
                }
            }
            .onChange(of: phase) { _, next in
                if next == .active { workspace.setForeground(true) }
                else if next == .background { workspace.setForeground(false) }
            }
        }
    }
}
