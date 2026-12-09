import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

/// What the home-screen widget shows, written by the app into the shared App Group and read by the
/// widget extension. Only counts and titles: no message text, no keys.
struct AgentSnapshot: Codable, Equatable {
    struct Computer: Codable, Equatable {
        var name: String
        var busy: Int
        var pending: Int
        /// Title of the conversation that is working (or changed) most recently.
        var latest: String
        var updatedAt: Date
    }

    var computers: [String: Computer] = [:]
    var language: String = "cn"

    var busy: Int { computers.values.reduce(0) { $0 + $1.busy } }
    var pending: Int { computers.values.reduce(0) { $0 + $1.pending } }
    var newest: Computer? { computers.values.max { $0.updatedAt < $1.updatedAt } }

    static let appGroup = "group.org.nodeweare.ios"
    private static let key = "nw.agentSnapshot"

    static var defaults: UserDefaults { UserDefaults(suiteName: appGroup) ?? .standard }

    static func load() -> AgentSnapshot {
        guard let data = defaults.data(forKey: key),
              let snapshot = try? JSONDecoder().decode(AgentSnapshot.self, from: data) else { return AgentSnapshot() }
        return snapshot
    }

    func save() {
        if let data = try? JSONEncoder().encode(self) { Self.defaults.set(data, forKey: Self.key) }
    }

    /// Picks one of three strings by the app's language (the widget has no SwiftUI environment from the app).
    func t(_ cn: String, jp: String, en: String) -> String {
        switch language {
        case "jp": return jp
        case "en": return en
        default: return cn
        }
    }
}

#if canImport(ActivityKit)
/// The Lock Screen / Dynamic Island card while agents work on a computer.
struct AgentActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var busy: Int
        var title: String
        var detail: String
        var done: Int
        var total: Int
        var updatedAt: Date
    }

    var computer: String
    var language: String
}
#endif
