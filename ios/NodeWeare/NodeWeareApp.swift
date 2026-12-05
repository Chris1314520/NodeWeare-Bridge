import SwiftUI

@main
@MainActor
struct NodeWeareApp: App {
    @StateObject private var workspace = Workspace()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(workspace)
                .tint(.blue)
                .onChange(of: phase) { _, next in
                    if next == .active { workspace.setForeground(true) }
                    else if next == .background { workspace.setForeground(false) }
                }
        }
    }
}
