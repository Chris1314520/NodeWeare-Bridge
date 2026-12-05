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

    private var resolvedAppearance: AppAppearance {
        AppAppearance(rawValue: appearanceRaw) ?? .system
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                RootView(onReplaySplash: {
                    withAnimation(.easeOut(duration: 0.15)) {
                        showSplash = true
                    }
                })
                .environmentObject(workspace)

                if showSplash {
                    SplashOverlayView {
                        withAnimation(.easeOut(duration: 0.2)) {
                            showSplash = false
                        }
                    }
                    .zIndex(10)
                    .transition(.opacity)
                }
            }
            .tint(Color(red: 0.169, green: 0.310, blue: 0.847))
            .preferredColorScheme(resolvedAppearance.colorScheme)
            .onAppear {
                guard !didEvaluateLaunchSplash else { return }
                didEvaluateLaunchSplash = true
                #if DEBUG
                if ProcessInfo.processInfo.arguments.contains("--skip-splash") {
                    showSplash = false
                    return
                }
                #endif
                if splashEnabled {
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
