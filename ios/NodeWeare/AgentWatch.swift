import Foundation
import UserNotifications
import BackgroundTasks
import WidgetKit
import ActivityKit

/// Keeps the phone informed while you are away from the computer:
/// - a notification when an agent finishes, or when an action waits for you at the computer;
/// - the home-screen widget's counts;
/// - the Lock Screen / Dynamic Island card while agents work.
///
/// Fed by the live connection while the app is open, and by a background refresh that iOS runs now and
/// then (typically every 15 minutes to a few hours; iOS decides). Instant alerts with the app closed would
/// need Apple push notifications, which need a paid developer account and a push sender.
@MainActor
final class AgentWatch {
    static let shared = AgentWatch()
    nonisolated static let refreshTask = "org.nodeweare.ios.refresh"
    nonisolated static let notifyKey = "nw.notify"
    nonisolated static let liveActivityKey = "nw.liveActivity"

    private struct Memory: Codable {
        /// "<pairing>/<conversation>" -> busy at the last look.
        var busy: [String: Bool] = [:]
        /// Approval ids already announced.
        var approvals: [String] = []
    }

    private let memoryKey = "nw.agentWatch"
    private var memory: Memory

    private init() {
        if let data = AgentSnapshot.defaults.data(forKey: memoryKey),
           let saved = try? JSONDecoder().decode(Memory.self, from: data) {
            memory = saved
        } else {
            memory = Memory()
        }
    }

    var notificationsOn: Bool { UserDefaults.standard.bool(forKey: Self.notifyKey) }
    var liveActivityOn: Bool { UserDefaults.standard.object(forKey: Self.liveActivityKey) as? Bool ?? true }

    // MARK: Observing

    /// One computer's current state. The first look at a conversation never notifies.
    func observe(pairingID: String, computer: String, conversations: [LiveConversation],
                 approvals: [HostPeek.PendingApproval]?, todos: (done: Int, total: Int)? = nil) {
        let lang = AppLanguage.current
        var finished: [LiveConversation] = []
        var seenKeys = Set<String>()
        for conversation in conversations {
            let key = pairingID + "/" + conversation.id
            seenKeys.insert(key)
            if memory.busy[key] == true && !conversation.busy { finished.append(conversation) }
            memory.busy[key] = conversation.busy
        }
        for key in memory.busy.keys where key.hasPrefix(pairingID + "/") && !seenKeys.contains(key) {
            memory.busy[key] = nil
        }
        var fresh: [HostPeek.PendingApproval] = []
        if let approvals {
            let known = Set(memory.approvals)
            fresh = approvals.filter { !known.contains($0.id) }
            memory.approvals = Array((memory.approvals + fresh.map(\.id)).suffix(200))
        }
        save()

        if notificationsOn {
            for conversation in finished.prefix(3) {
                post(id: "done-\(pairingID)-\(conversation.id)-\(Int(conversation.updatedAt))",
                     title: lang.t("「\(displayTitle(conversation))」做完了", jp: "「\(displayTitle(conversation))」が完了", en: "\(displayTitle(conversation)) is done"),
                     body: [computer, conversation.preview].filter { !$0.isEmpty }.joined(separator: " · "),
                     thread: pairingID)
            }
            for approval in fresh.prefix(3) {
                post(id: "approval-\(approval.id)",
                     title: lang.t("有操作等你回电脑确认", jp: "PC で確認が必要な操作があります", en: "An action is waiting for you at the computer"),
                     body: [computer, approval.title].filter { !$0.isEmpty }.joined(separator: " · "),
                     thread: pairingID)
            }
        }

        var snapshot = AgentSnapshot.load()
        snapshot.language = lang.rawValue
        let busy = conversations.filter(\.busy)
        let latest = (busy.first ?? conversations.max { $0.updatedAt < $1.updatedAt }).map { displayTitle($0) } ?? ""
        snapshot.computers[pairingID] = .init(
            name: computer,
            busy: busy.count,
            pending: approvals?.count ?? snapshot.computers[pairingID]?.pending ?? 0,
            latest: latest,
            updatedAt: Date()
        )
        if snapshot != AgentSnapshot.load() {
            snapshot.save()
            WidgetCenter.shared.reloadAllTimelines()
        }
        updateLiveActivity(computer: computer, busy: busy, todos: todos)
    }

    /// Drops what is remembered about computers that are no longer paired.
    func forget(except pairingIDs: Set<String>) {
        memory.busy = memory.busy.filter { pairingIDs.contains(String($0.key.split(separator: "/").first ?? "")) }
        save()
        var snapshot = AgentSnapshot.load()
        snapshot.computers = snapshot.computers.filter { pairingIDs.contains($0.key) }
        snapshot.save()
        WidgetCenter.shared.reloadAllTimelines()
        if pairingIDs.isEmpty { endLiveActivity() }
    }

    private func displayTitle(_ conversation: LiveConversation) -> String {
        conversation.title.isEmpty ? (conversation.agents.first ?? "Agent") : conversation.title
    }

    private func save() {
        if let data = try? JSONEncoder().encode(memory) { AgentSnapshot.defaults.set(data, forKey: memoryKey) }
    }

    // MARK: Notifications

    /// Asks once, when the user turns notifications on. Returns whether they are allowed.
    static func requestPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }

    private func post(id: String, title: String, body: String, thread: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.threadIdentifier = thread
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    // MARK: Background refresh

    /// Asks iOS for the next background look; iOS picks the actual time.
    static func scheduleRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    /// Runs in the background: a short read-only look at every paired computer.
    func backgroundCheck() async {
        Self.scheduleRefresh()
        guard let pairings = try? PairingVault.load(), !pairings.isEmpty else { return }
        await withTaskGroup(of: (Pairing, HostPeek.Result?).self) { group in
            for pairing in pairings {
                group.addTask { (pairing, try? await HostPeek.look(at: pairing, approvals: true, timeout: 8)) }
            }
            for await (pairing, result) in group {
                guard let result, !result.liveDisabled else { continue }
                observe(pairingID: pairing.id, computer: pairing.label, conversations: result.conversations, approvals: result.approvals)
            }
        }
    }

    // MARK: Live Activity

    private func updateLiveActivity(computer: String, busy: [LiveConversation], todos: (done: Int, total: Int)?) {
        guard liveActivityOn, ActivityAuthorizationInfo().areActivitiesEnabled else { endLiveActivity(); return }
        guard let top = busy.first else { endLiveActivity(); return }
        let state = AgentActivityAttributes.ContentState(
            busy: busy.count,
            title: displayTitle(top),
            detail: top.preview,
            done: todos?.done ?? 0,
            total: todos?.total ?? 0,
            updatedAt: Date()
        )
        // Without push updates the card can go stale; iOS dims it after the stale date.
        let content = ActivityContent(state: state, staleDate: Date(timeIntervalSinceNow: 20 * 60))
        if let activity = Activity<AgentActivityAttributes>.activities.first {
            if activity.attributes.computer == computer {
                Task { await activity.update(content) }
                return
            }
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
        let attributes = AgentActivityAttributes(computer: computer, language: AppLanguage.current.rawValue)
        _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
    }

    func endLiveActivity() {
        for activity in Activity<AgentActivityAttributes>.activities {
            Task { await activity.end(nil, dismissalPolicy: .default) }
        }
    }
}
