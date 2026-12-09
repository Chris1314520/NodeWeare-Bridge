import SwiftUI

@main
@MainActor
struct NodeWeareApp: App {
    @StateObject private var workspace = Workspace()
    @StateObject private var appLock = AppLock()
    @Environment(\.scenePhase) private var phase
    @AppStorage("nw.appearance") private var appearanceRaw = AppAppearance.system.rawValue
    @AppStorage("nw.language") private var languageRaw = AppLanguage.cn.rawValue
    @AppStorage("nw.splash") private var splashEnabled = true

    @State private var showSplash = false
    @State private var splashRunID = UUID()
    @State private var didEvaluateColdLaunch = false
    @State private var didEnterBackground = false
    @State private var contentBlur: CGFloat = 0
    @State private var contentScale: CGFloat = 1.0

    private var resolvedAppearance: AppAppearance {
        AppAppearance(rawValue: appearanceRaw) ?? .system
    }

    private var resolvedLanguage: AppLanguage {
        AppLanguage(rawValue: languageRaw) ?? .cn
    }

    private var skipSplashForTests: Bool {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains("--skip-splash")
        #else
        return false
        #endif
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                AdaptiveRootView(onReplaySplash: {
                    startSplash()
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
                    .id(splashRunID)
                    .zIndex(10)
                }

                if appLock.locked {
                    LockScreenView()
                        .transition(.opacity)
                        .zIndex(20)
                }
            }
            .tint(Color(red: 0.106, green: 0.306, blue: 0.847))
            .preferredColorScheme(resolvedAppearance.colorScheme)
            .environment(\.appLanguage, resolvedLanguage)
            .environment(\.locale, resolvedLanguage.locale)
            .environmentObject(appLock)
            .animation(.easeOut(duration: 0.2), value: appLock.locked)
            .onAppear {
                guard !didEvaluateColdLaunch else { return }
                didEvaluateColdLaunch = true
                if splashEnabled && !skipSplashForTests {
                    startSplash()
                }
            }
            .onChange(of: phase) { _, next in
                if next == .active {
                    workspace.setForeground(true)
                    // Replay launch splash every time the user reopens the app from background
                    if didEnterBackground {
                        didEnterBackground = false
                        if splashEnabled && !skipSplashForTests {
                            startSplash()
                        }
                    }
                } else if next == .background {
                    didEnterBackground = true
                    appLock.lockIfEnabled()
                    workspace.setForeground(false)
                    // Pre-arm splash blur while backgrounded so reopening never flashes unblurred content
                    if splashEnabled && !skipSplashForTests {
                        contentBlur = 28
                        contentScale = 0.96
                    }
                }
            }
        }
    }

    private func startSplash() {
        splashRunID = UUID()
        contentBlur = 28
        contentScale = 0.96
        showSplash = true
    }
}
