import Foundation
import SwiftUI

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

struct ChatLine: Identifiable {
    let id = UUID()
    let isUser: Bool
    var text: String
    var status: String
    let date = Date()
}

@MainActor
final class Workspace: ObservableObject {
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
    @Published private(set) var threads: [String: [ChatLine]] = [:]
    @Published private(set) var activeTurns: [String: String] = [:] // agent -> turn
    @Published private(set) var awayMode = false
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
    private var roomThreads: [String: [String: [ChatLine]]] = [:]
    private var lastHostResponse: Date?
    private var lastTransportPong: Date?
    private var startedAt = Date()
    private var syncID = ""
    private var catalogConfirmed = false
    private var snapshotConfirmed = false
    private var snapshotItems: [ActivityItem] = []

    init() {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--reset-vault") {
            try? PairingVault.save([])
        }
        #endif
        do { pairings = try PairingVault.load() }
        catch { self.error = "无法读取设备配对。解锁手机后重新打开应用。" }
        if let first = pairings.first { select(first) }
    }

    @discardableResult
    func add(_ pairing: Pairing) -> Bool {
        let next = [pairing] + pairings.filter { $0.id != pairing.id }
        guard next.count <= 20 else { error = "最多保存 20 台电脑，请先移除不用的设备。"; return false }
        do { try PairingVault.save(next); pairings = next; select(pairing); return true }
        catch { self.error = "无法安全保存配对。"; return false }
    }

    func remove(_ pairing: Pairing) {
        let next = pairings.filter { $0.id != pairing.id }
        do { try PairingVault.save(next) }
        catch { self.error = "无法更新设备记录。"; return }
        pairings = next
        if selected?.id == pairing.id {
            closeTransport()
            selected = nil; cipher = nil; connection = .idle
            agents = []; activity = []; threads = [:]; hostName = ""; lastSync = nil; awayMode = false
            if let first = next.first { select(first) }
        }
        roomThreads.removeValue(forKey: pairing.id)
    }

    func select(_ pairing: Pairing) {
        closeTransport()
        if let old = selected { roomThreads[old.id] = threads }
        selected = pairing
        agents = []; activity = []; hostName = ""; lastSync = nil; awayMode = false
        threads = roomThreads[pairing.id] ?? [:]
        attempts = 0
        do { cipher = try RoomCipher(pairing); if foreground { connect() } }
        catch { self.error = "配对密钥无法读取。"; connection = .offline }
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
        for agent in activeTurns.keys {
            if let index = threads[agent]?.lastIndex(where: { $0.status == "streaming" || $0.status == "stopping" }) {
                threads[agent]?[index].status = "interrupted"
            }
        }
        activeTurns = [:]; lastHostResponse = nil; lastTransportPong = nil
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
            catch { if generation == token { self.error = "发送未确认；请重新同步状态。"; disconnected(token) } }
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

    func chat(_ text: String, with agent: SharedAgent) -> Bool {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard connection == .online, agents.contains(where: { $0.id == agent.id }),
              activeTurns[agent.id] == nil, !text.isEmpty, text.utf8.count <= 8000 else { return false }
        var history: [[String: String]] = []
        var byteBudget = 24_000 - text.utf8.count
        for line in (threads[agent.id] ?? []).suffix(12).reversed() where line.status == "done" {
            guard line.text.utf8.count <= byteBudget else { break }
            byteBudget -= line.text.utf8.count
            history.insert(["role": line.isUser ? "user" : "assistant", "content": line.text], at: 0)
        }
        history.append(["role": "user", "content": text])
        let turn = UUID().uuidString.lowercased()
        activeTurns[agent.id] = turn
        var list = threads[agent.id] ?? []
        list.append(ChatLine(isUser: true, text: text, status: "done"))
        list.append(ChatLine(isUser: false, text: "", status: "streaming"))
        threads[agent.id] = Array(list.suffix(60))
        let token = generation
        Task {
            do { try await send(["kind": "chat.turn.request", "turnId": turn, "agentId": agent.id, "messages": history], token: token) }
            catch let err as RoomError where err == .tooLarge {
                if generation == token {
                    updateTurn(turn, status: "error", text: err.localizedDescription)
                    self.error = err.localizedDescription
                }
            }
            catch {
                if generation == token {
                    updateTurn(turn, status: "interrupted", text: "发送未确认，请检查连接。")
                    self.error = "消息可能未送达；不会自动重发。"
                }
            }
        }
        return true
    }

    func stop(_ agent: SharedAgent) {
        guard let turn = activeTurns[agent.id], connection == .online else { return }
        updateTurn(turn, status: "stopping")
        action(["kind": "chat.turn.cancel", "turnId": turn])
    }

    func clearThread(_ agent: SharedAgent) {
        if activeTurns[agent.id] == nil { threads.removeValue(forKey: agent.id) }
    }

    private func updateTurn(_ turn: String, status: String? = nil, text: String? = nil, delta: String? = nil) {
        guard let agent = activeTurns.first(where: { $0.value == turn })?.key,
              let index = threads[agent]?.lastIndex(where: { !$0.isUser }) else { return }
        if let delta, let existing = threads[agent]?[index].text {
            threads[agent]?[index].text = String((existing + delta).prefix(32_000))
        }
        if let text { threads[agent]?[index].text = String(text.prefix(32_000)) }
        if let status {
            threads[agent]?[index].status = status
            if !["streaming", "stopping"].contains(status) { activeTurns.removeValue(forKey: agent) }
        }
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
        case "approval.request":
            if let item = decode(payload["item"], as: ActivityItem.self) { upsert(item) }
        case "approval.decision", "task.update":
            if let id = payload["taskId"] as? String, let state = payload["state"] as? String,
               let index = activity.firstIndex(where: { $0.id == id }) {
                activity[index].state = state; activity[index].decisionNote = payload["decisionNote"] as? String
            }
        case "away.mode":
            awayMode = payload["enabled"] as? Bool ?? awayMode
        case "chat.turn.delta":
            if let turn = payload["turnId"] as? String { updateTurn(turn, delta: payload["delta"] as? String) }
        case "chat.turn.done":
            if let turn = payload["turnId"] as? String {
                let ok = payload["ok"] as? Bool ?? false
                let reason = payload["error"] as? String ?? "回复失败"
                let stopped = !ok && reason.localizedCaseInsensitiveContains("aborted")
                let existingHasText: Bool = {
                    guard let agent = activeTurns.first(where: { $0.value == turn })?.key,
                          let last = threads[agent]?.last(where: { !$0.isUser }) else { return false }
                    return !last.text.isEmpty
                }()
                updateTurn(turn, status: ok ? "done" : (stopped ? "stopped" : "error"),
                           text: ok ? payload["content"] as? String : (stopped && existingHasText ? nil : reason))
            }
        default: return
        }
        // Only an encrypted echo of this client's current request proves a response is not old replay.
        if payload["requestId"] as? String == syncID, !syncID.isEmpty {
            if kind == "agent.catalog" { catalogConfirmed = true }
        }
        if catalogConfirmed && snapshotConfirmed {
            lastHostResponse = Date(); lastSync = Date(); connection = .online; attempts = 0
            catalogConfirmed = false; snapshotConfirmed = false
        }
    }

    private func upsert(_ item: ActivityItem) {
        if let idx = activity.firstIndex(where: { $0.id == item.id }) { activity[idx] = item }
        else { activity.append(item) }
        activity.sort { ($0.createdAt ?? 0) > ($1.createdAt ?? 0) }
        if activity.count > 100 { activity = Array(activity.prefix(100)) }
    }
}
