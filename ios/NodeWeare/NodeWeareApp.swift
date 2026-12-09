import SwiftUI
import UserNotifications

@main
@MainActor
struct NodeWeareApp: App {
    @StateObject private var workspace = Workspace()
    @StateObject private var appLock = AppLock()
    private let notificationPresenter = ForegroundNotifications()

    init() {
        UNUserNotificationCenter.current().delegate = notificationPresenter
    }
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
            .onChange(of: workspace.live) { _, _ in reportToWatch() }
            .onChange(of: pendingApprovalIDs) { _, _ in reportToWatch() }
            .onChange(of: workspace.pairings.map(\.id)) { _, ids in AgentWatch.shared.forget(except: Set(ids)) }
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
                    AgentWatch.scheduleRefresh()
                    workspace.setForeground(false)
                    // Pre-arm splash blur while backgrounded so reopening never flashes unblurred content
                    if splashEnabled && !skipSplashForTests {
                        contentBlur = 28
                        contentScale = 0.96
                    }
                }
            }
        }
        .backgroundTask(.appRefresh(AgentWatch.refreshTask)) {
            await AgentWatch.shared.backgroundCheck()
        }
    }

    private var pendingApprovalIDs: [String] {
        workspace.activity.filter { $0.kind == "approval" && $0.state == "pending" }.map(\.id)
    }

    /// Hands the active computer's live state to notifications, the widget and the Live Activity.
    private func reportToWatch() {
        guard let pairing = workspace.selected, workspace.liveLoaded, !workspace.liveDisabled else { return }
        let approvals = workspace.connection == .online
            ? workspace.activity.filter { $0.kind == "approval" && $0.state == "pending" }
                .map { HostPeek.PendingApproval(id: $0.id, title: $0.title ?? $0.payload?.summary ?? "") }
            : nil
        let todos = workspace.live.first(where: \.busy)
            .flatMap { workspace.liveMessages[$0.id]?.last(where: { !$0.todos.isEmpty })?.todos }
            .map { list in (done: list.filter { $0.status == "completed" }.count, total: list.count) }
        AgentWatch.shared.observe(
            pairingID: pairing.id,
            computer: workspace.hostName.isEmpty ? pairing.label : workspace.hostName,
            conversations: workspace.live,
            approvals: approvals,
            todos: todos
        )
    }

    private func startSplash() {
        splashRunID = UUID()
        contentBlur = 28
        contentScale = 0.96
        showSplash = true
    }
}

/// Shows NodeWeare's own notifications as banners even while the app is open.
final class ForegroundNotifications: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }
}
