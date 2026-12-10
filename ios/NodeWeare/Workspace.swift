import Foundation
import SwiftUI
import UIKit

struct SharedAgent: Codable, Identifiable, Equatable, Hashable {
    let id, handle, name, provider: String
    let model: String?
    /// "read-only" for coding agents shared inside one folder; nil for chat-only agents.
    let access: String?
}

struct ActivityItem: Codable, Identifiable {
    struct Details: Codable {
        let agentName, summary, command: String?
        let desktopOnly: Bool?
        /// How this phone may approve: "signed" (with Face ID once enrolled), "open", or "never" (desktop only).
        /// Older computers omit it and accept rejections only.
        let phoneApprove: String?
    }
    let id: String
    let kind: String?
    let title: String?
    var state: String
    let riskLevel: String?
    let createdAt: Double?
    let payload: Details?
    var decisionNote: String?
}

@MainActor
final class Workspace: ObservableObject {
    /// Asking this computer to let the phone approve with Face ID.
    enum Enrollment: Equatable { case idle, waiting, rejected, failed }

    enum Connection: String {
        case idle = "未连接", connecting = "连接中", online = "已同步", offline = "连接中断"

        func label(for lang: AppLanguage) -> String {
            switch self {
            case .idle: return lang.t("未连接", jp: "未接続", en: "Idle")
            case .connecting: return lang.t("连接中", jp: "接続中", en: "Connecting")
            case .online: return lang.t("已同步", jp: "同期済み", en: "Synced")
            case .offline: return lang.t("连接中断", jp: "オフライン", en: "Offline")
            }
        }
    }
    @Published private(set) var pairings: [Pairing] = []
    @Published private(set) var selected: Pairing?
    @Published private(set) var connection: Connection = .idle
    @Published private(set) var agents: [SharedAgent] = []
    @Published private(set) var activity: [ActivityItem] = []
    /// Live view (v4.2): conversations on the computer, and the messages of the one being watched.
    @Published private(set) var live: [LiveConversation] = []
    @Published private(set) var liveMessages: [String: [LiveMessage]] = [:]
    @Published private(set) var liveDisabled = false
    @Published private(set) var liveLoaded = false
    @Published private(set) var awayMode = false
    /// Key ids of the phones this computer lets approve with Face ID (from its sync snapshot).
    @Published private(set) var phoneApprovers: Set<String> = []
    @Published private(set) var enrollment: Enrollment = .idle
    @Published private(set) var lastSync: Date?
    @Published private(set) var hostName = ""
    @Published var error: String?

    private let sender = "mobile-" + UUID().uuidString.lowercased()
    private var cipher: RoomCipher?
    private var socket: URLSessionWebSocketTask?
    private var transport: URLSession?
    private var receiveLoop: Task<Void, Never>?
    private var heartbeat: Task<Void, Never>?
    private var retry: Task<Void, Never>?
    private var attempts = 0
    private var foreground = true
    private var generation = UUID()
    private var seen = Set<String>()
    private var seenOrder: [String] = []
    private var liveListRequest = ""
    private var liveListBuffer: [LiveConversation] = []
    private var liveThreadRequests: [String: String] = [:]
    private var liveThreadBuffer: [String: [LiveMessage]] = [:]
    private var watching: String?
    private var watchTask: Task<Void, Never>?
    private var lastHostResponse: Date?
    private var lastTransportPong: Date?
    private var startedAt = Date()
    private var syncID = ""
    private var catalogConfirmed = false
    private var snapshotConfirmed = false
    private var snapshotItems: [ActivityItem] = []
    /// The computer's device id, which every Face ID approval is signed for.
    private var hostDeviceID = ""
    private var cachedApproverKeyID: String?

    init() {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--reset-vault") {
            try? PairingVault.save([])
        }
        #endif
        do { pairings = try PairingVault.load() }
        catch { self.error = AppLanguage.current.t("无法读取设备配对。解锁手机后重新打开应用。", jp: "デバイスのペアリングを読み取れません。iPhone のロックを解除してアプリを開き直してください。", en: "Could not read your pairings. Unlock the phone and reopen the app.") }
        if let first = pairings.first { select(first) }
    }

    @discardableResult
    func add(_ pairing: Pairing) -> Bool {
        let next = [pairing] + pairings.filter { $0.id != pairing.id }
        guard next.count <= 20 else { error = AppLanguage.current.t("最多保存 20 台电脑，请先移除不用的设备。", jp: "保存できる PC は 20 台までです。使っていないものを削除してください。", en: "You can save up to 20 computers. Remove one you no longer use first."); return false }
        do { try PairingVault.save(next); pairings = next; select(pairing); return true }
        catch { self.error = AppLanguage.current.t("无法安全保存配对。", jp: "ペアリングを安全に保存できません。", en: "Could not save the pairing securely."); return false }
    }

    func remove(_ pairing: Pairing) {
        let next = pairings.filter { $0.id != pairing.id }
        do { try PairingVault.save(next) }
        catch { self.error = AppLanguage.current.t("无法更新设备记录。", jp: "デバイス記録を更新できません。", en: "Could not update the device list."); return }
        pairings = next
        if selected?.id == pairing.id {
            closeTransport()
            selected = nil; cipher = nil; connection = .idle
            agents = []; activity = []; resetLive(); hostName = ""; lastSync = nil; awayMode = false
            phoneApprovers = []; enrollment = .idle; hostDeviceID = ""
            if let first = next.first { select(first) }
        }
    }

    func select(_ pairing: Pairing) {
        closeTransport()
        selected = pairing
        agents = []; activity = []; hostName = ""; lastSync = nil; awayMode = false
        phoneApprovers = []; enrollment = .idle; hostDeviceID = ""
        resetLive()
        attempts = 0
        do { cipher = try RoomCipher(pairing); if foreground { connect() } }
        catch { self.error = AppLanguage.current.t("配对密钥无法读取。", jp: "ペアリングキーを読み取れません。", en: "Could not read the pairing key."); connection = .offline }
    }

    func setForeground(_ value: Bool) {
        guard foreground != value else { return }
        foreground = value
        if value { reconnect() }
        else { closeTransport(); connection = selected == nil ? .idle : .offline }
    }

    func reconnect() {
        guard selected != nil, foreground else { return }
        closeTransport(); attempts = 0; connect()
    }

    // No resend on reconnection: an interrupted turn might already have been accepted.
    private func closeTransport() {
        generation = UUID()
        receiveLoop?.cancel(); heartbeat?.cancel(); retry?.cancel()
        receiveLoop = nil; heartbeat = nil; retry = nil
        socket?.cancel(with: .goingAway, reason: nil); socket = nil
        transport?.invalidateAndCancel(); transport = nil
        lastHostResponse = nil; lastTransportPong = nil
    }

    private func connect() {
        guard let pairing = selected, cipher != nil, foreground else { return }
        let token = UUID(); generation = token
        connection = .connecting; startedAt = Date(); lastHostResponse = nil; lastTransportPong = nil
        seen.removeAll(); seenOrder.removeAll()
        catalogConfirmed = false; snapshotConfirmed = false
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15
        config.httpShouldSetCookies = false
        config.urlCache = nil
        let session = URLSession(configuration: config)
        let ws = session.webSocketTask(with: pairing.socketURL)
        ws.maximumMessageSize = 65_536
        transport = session; socket = ws
        ws.resume()
        receiveLoop = Task { [weak self] in
            guard let self else { return }
            do {
                try await self.requestSync(token)
                while !Task.isCancelled && self.generation == token {
                    let frame = try await ws.receive()
                    switch frame {
                    case .string(let text): self.receive(Data(text.utf8), token: token)
                    case .data(let data): self.receive(data, token: token)
                    @unknown default: break
                    }
                }
            } catch { self.disconnected(token) }
        }
        heartbeat = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(20))
                guard let self, !Task.isCancelled, self.generation == token else { return }
                let now = Date()
                // Initial handshake must complete within 35s; afterward check lightweight transport pong.
                if self.lastHostResponse == nil && now.timeIntervalSince(self.startedAt) > 35 {
                    self.disconnected(token); return
                }
                if let pong = self.lastTransportPong, now.timeIntervalSince(pong) > 55 {
                    self.disconnected(token); return
                }
                do {
                    try await self.sendPing(token)
                    if self.lastHostResponse == nil { try await self.requestSync(token) }
                } catch {
                    self.disconnected(token); return
                }
            }
        }
    }

    private func sendPing(_ token: UUID) async throws {
        guard token == generation, let socket else { throw URLError(.notConnectedToInternet) }
        try await socket.send(.string("{\"type\":\"ping\"}"))
    }

    private func disconnected(_ token: UUID) {
        guard token == generation, foreground, selected != nil else { return }
        closeTransport(); connection = .offline
        attempts = min(attempts + 1, 5)
        let delay = min(15.0, pow(2.0, Double(attempts - 1)))
        retry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard let self, !Task.isCancelled, self.foreground else { return }
            self.connect()
        }
    }

    private func send(_ body: [String: Any], token: UUID) async throws {
        guard token == generation, let socket, let cipher else { throw URLError(.notConnectedToInternet) }
        let data = try cipher.encode(body, sender: sender)
        try await socket.send(.string(String(decoding: data, as: UTF8.self)))
    }

    private func requestSync(_ token: UUID) async throws {
        guard token == generation else { throw URLError(.cancelled) }
        syncID = UUID().uuidString.lowercased()
        catalogConfirmed = false; snapshotConfirmed = false
        snapshotItems = []
        try await send(["kind": "sync.request", "requestId": syncID], token: token)
    }

    private func action(_ body: [String: Any]) {
        guard connection == .online else { return }
        let token = generation
        Task {
            do { try await send(body, token: token) }
            catch { if generation == token { self.error = AppLanguage.current.t("发送未确认；请重新同步状态。", jp: "送信が確認できません。状態を再同期してください。", en: "Not confirmed as sent; resync the status."); disconnected(token) } }
        }
    }

    func refresh() {
        if connection != .online { reconnect(); return }
        let token = generation
        Task { do { try await requestSync(token) } catch { disconnected(token) } }
    }
    func enableAway() { action(["kind": "away.mode", "enabled": true]) }
    func reject(_ item: ActivityItem) {
        guard item.state == "pending", item.kind == "approval" else { return }
        action(["kind": "approval.decision", "taskId": item.id, "state": "rejected", "decisionNote": "Rejected on iOS"])
    }

    // MARK: Face ID approval (see PhoneApprover)

    /// This phone's approver key id, read only once some computer has enrolled any phone.
    private var approverKeyID: String? {
        if cachedApproverKeyID == nil { cachedApproverKeyID = PhoneApprover.keyID() }
        return cachedApproverKeyID
    }

    /// True when the selected computer lets this phone approve with Face ID.
    var canApproveWithFaceID: Bool {
        guard PhoneApprover.available, !phoneApprovers.isEmpty, let id = approverKeyID else { return false }
        return phoneApprovers.contains(id)
    }

    /// Whether the phone could ask for Face ID approval on this item (the computer supports it).
    func mayEnroll(for item: ActivityItem) -> Bool {
        PhoneApprover.available && item.payload?.phoneApprove == "signed" && !canApproveWithFaceID
    }

    /// Sends this phone's public key; the person at the computer allows or refuses it there.
    func requestFaceIDApproval() {
        guard connection == .online, enrollment != .waiting else { return }
        guard let key = try? PhoneApprover.publicKeyBase64() else { enrollment = .failed; return }
        cachedApproverKeyID = nil
        enrollment = .waiting
        action(["kind": "approver.enroll", "publicKey": key, "name": String(UIDevice.current.name.prefix(60))])
    }

    /// Face ID, then an approval signed for this computer, this item and this moment.
    func approve(_ item: ActivityItem) async {
        guard item.state == "pending", item.kind == "approval", connection == .online,
              canApproveWithFaceID, !hostDeviceID.isEmpty, let keyID = approverKeyID else { return }
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let lang = AppLanguage.current
        let reason = lang.t("批准：", jp: "承認：", en: "Approve: ") + String((item.title ?? "").prefix(80))
        do {
            let signature = try await PhoneApprover.sign(
                PhoneApprover.message(hostDeviceID: hostDeviceID, taskID: item.id, state: "approved", ts: ts), reason: reason
            )
            action(["kind": "approval.decision", "taskId": item.id, "state": "approved",
                    "keyId": keyID, "ts": ts, "signature": signature.base64EncodedString()])
        } catch PhoneApprover.Failure.keyChanged {
            phoneApprovers.remove(keyID); cachedApproverKeyID = nil
            error = lang.t("Face ID 有变动，原来的批准钥匙已失效。请重新开启刷脸批准。",
                           jp: "Face ID が変更されたため、承認キーが無効になりました。もう一度 Face ID 承認をオンにしてください。",
                           en: "Face ID changed, so the approval key no longer works. Turn on Face ID approval again.")
        } catch {
            // Canceled at the Face ID prompt: nothing was sent.
        }
    }

    // MARK: Live view — watch agent work on the computer (never sends work, never approves)

    private func resetLive() {
        live = []; liveMessages = [:]; liveDisabled = false; liveLoaded = false
        liveListBuffer = []; liveThreadBuffer = [:]; liveThreadRequests = [:]; liveListRequest = ""
    }

    /// Asks the computer for its conversation list (also re-sent after every reconnect).
    func refreshLive() {
        guard connection == .online else { return }
        liveListRequest = UUID().uuidString.lowercased()
        liveListBuffer = []
        action(["kind": "live.request", "requestId": liveListRequest])
    }

    /// Starts watching one conversation: its recent messages now, then live updates while open.
    func openLive(_ id: String) {
        watching = id
        sendLiveOpen(id, withThread: true)
        watchTask?.cancel()
        watchTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(45))
                guard let self, !Task.isCancelled, self.watching == id else { return }
                self.sendLiveOpen(id, withThread: false)
            }
        }
    }

    func closeLive(_ id: String) {
        guard watching == id else { return }
        watching = nil
        watchTask?.cancel(); watchTask = nil
        action(["kind": "live.close", "conversationId": id])
    }

    /// Stops the agents in that conversation, like Esc on the desktop.
    func stopLive(_ id: String) {
        action(["kind": "live.stop", "conversationId": id])
    }

    private func sendLiveOpen(_ id: String, withThread: Bool) {
        guard connection == .online else { return }
        var body: [String: Any] = ["kind": "live.open", "conversationId": id]
        if withThread {
            let request = UUID().uuidString.lowercased()
            liveThreadRequests[id] = request
            liveThreadBuffer[id] = []
            body["requestId"] = request
        }
        action(body)
    }

    private func receiveLive(_ kind: String, _ payload: [String: Any]) {
        switch kind {
        case "live.list":
            let request = payload["requestId"] as? String
            if let request, request != liveListRequest { return }
            if payload["disabled"] as? Bool == true {
                liveDisabled = true; live = []; liveLoaded = true; return
            }
            liveDisabled = false
            if (payload["part"] as? Int ?? 0) == 0 { liveListBuffer = [] }
            let rows = decode(payload["conversations"], as: [LiveConversation].self) ?? []
            liveListBuffer.append(contentsOf: rows)
            if payload["done"] as? Bool != false {
                live = Array(liveListBuffer.prefix(60))
                liveLoaded = true
            }
        case "live.thread":
            guard let id = payload["conversationId"] as? String,
                  let request = payload["requestId"] as? String, request == liveThreadRequests[id] else { return }
            if payload["disabled"] as? Bool == true { liveDisabled = true; return }
            if (payload["part"] as? Int ?? 0) == 0 { liveThreadBuffer[id] = [] }
            let rows = decode(payload["messages"], as: [LiveMessage].self) ?? []
            liveThreadBuffer[id, default: []].append(contentsOf: rows)
            if let row = decode(payload["conversation"], as: LiveConversation.self) { upsertLive(row) }
            if payload["done"] as? Bool != false {
                liveMessages[id] = liveThreadBuffer[id] ?? []
                liveThreadBuffer[id] = nil
            }
        case "live.message":
            guard let id = payload["conversationId"] as? String,
                  let message = decode(payload["message"], as: LiveMessage.self) else { return }
            var list = liveMessages[id] ?? []
            if let index = list.firstIndex(where: { $0.id == message.id }) { list[index] = message }
            else { list.append(message) }
            liveMessages[id] = Array(list.suffix(80))
            if message.isStreaming, let index = live.firstIndex(where: { $0.id == id }) { live[index].busy = true }
        case "live.removed":
            guard let id = payload["conversationId"] as? String else { return }
            live.removeAll { $0.id == id }
            liveMessages[id] = nil
        case "live.ack":
            // A stop went through: reload the list and the watched conversation's final state.
            refreshLive()
            if let id = watching { sendLiveOpen(id, withThread: true) }
        default:
            return
        }
    }

    private func upsertLive(_ row: LiveConversation) {
        if let index = live.firstIndex(where: { $0.id == row.id }) { live[index] = row }
        else { live.insert(row, at: 0) }
    }

    private func decode<T: Decodable>(_ value: Any?, as: T.Type) -> T? {
        guard let value, JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    private func receive(_ data: Data, token: UUID) {
        guard generation == token else { return }
        if let raw = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           raw["type"] as? String == "pong" {
            lastTransportPong = Date()
            return
        }
        guard let cipher, let (frame, payload) = try? cipher.decode(data),
              let kind = payload["kind"] as? String, !seen.contains(frame.msgId) else { return }
        seen.insert(frame.msgId); seenOrder.append(frame.msgId)
        if seenOrder.count > 1500 { seen.remove(seenOrder.removeFirst()) }
        if connection == .online { lastHostResponse = Date(); lastTransportPong = Date() }
        switch kind {
        case "agent.catalog":
            if let list = decode(payload["agents"], as: [SharedAgent].self) {
                // Chat agents, plus coding agents the desktop shares read-only inside one folder (v2.3).
                agents = Array(list.filter { ["simulator", "ollama", "openai-compat", "claude", "codex"].contains($0.provider) }.prefix(64))
                hostName = payload["hostName"] as? String ?? selected?.label ?? ""
                hostDeviceID = String((payload["deviceId"] as? String ?? hostDeviceID).prefix(64))
                let truncatedLabel = String(hostName.prefix(128))
                if var pair = selected, pair.label != truncatedLabel, !truncatedLabel.isEmpty {
                    pair.label = truncatedLabel
                    let next = pairings.map { $0.id == pair.id ? pair : $0 }
                    if (try? PairingVault.save(next)) != nil { selected = pair; pairings = next }
                }
            }
        case "sync.snapshot":
            guard payload["requestId"] as? String == syncID else { return }
            if let list = payload["items"] as? [[String: Any]] {
                for entry in list.prefix(80) { if let item = decode(entry, as: ActivityItem.self) { snapshotItems.append(item) } }
            }
            if payload["snapshotComplete"] as? Bool == true {
                activity = Array(snapshotItems.sorted { ($0.createdAt ?? 0) > ($1.createdAt ?? 0) }.prefix(100))
                snapshotConfirmed = true
            }
            awayMode = payload["awayMode"] as? Bool ?? awayMode
            if let keys = payload["phoneApprovers"] as? [String] { phoneApprovers = Set(keys.prefix(16)) }
        case "approver.status":
            guard let keyID = payload["keyId"] as? String, keyID == approverKeyID else { return }
            switch payload["status"] as? String {
            case "enrolled": phoneApprovers.insert(keyID); enrollment = .idle
            case "rejected": enrollment = .rejected
            case "pending": enrollment = .waiting
            default: enrollment = .failed
            }
            return
        case "approval.request":
            if let item = decode(payload["item"], as: ActivityItem.self) { upsert(item) }
        case "approval.decision", "task.update":
            if let id = payload["taskId"] as? String, let state = payload["state"] as? String,
               let index = activity.firstIndex(where: { $0.id == id }) {
                activity[index].state = state; activity[index].decisionNote = payload["decisionNote"] as? String
            }
        case "away.mode":
            awayMode = payload["enabled"] as? Bool ?? awayMode
        case "live.list", "live.thread", "live.message", "live.removed", "live.ack":
            receiveLive(kind, payload)
            return
        default: return
        }
        // Only an encrypted echo of this client's current request proves a response is not old replay.
        if payload["requestId"] as? String == syncID, !syncID.isEmpty {
            if kind == "agent.catalog" { catalogConfirmed = true }
        }
        if catalogConfirmed && snapshotConfirmed {
            lastHostResponse = Date(); lastSync = Date(); connection = .online; attempts = 0
            catalogConfirmed = false; snapshotConfirmed = false
            // Fresh connection: reload what the agents are doing, and keep watching the open conversation.
            refreshLive()
            if let id = watching { sendLiveOpen(id, withThread: true) }
        }
    }

    private func upsert(_ item: ActivityItem) {
        if let idx = activity.firstIndex(where: { $0.id == item.id }) { activity[idx] = item }
        else { activity.append(item) }
        activity.sort { ($0.createdAt ?? 0) > ($1.createdAt ?? 0) }
        if activity.count > 100 { activity = Array(activity.prefix(100)) }
    }
}
