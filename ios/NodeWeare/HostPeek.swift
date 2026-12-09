import Foundation

/// A short look at one paired computer without becoming its active connection: connect, ask for the
/// conversation list (and optionally the pending redline approvals), then hang up. Used for the
/// "All computers" list and for background checks. Like the live view, it only reads.
enum HostPeek {
    struct PendingApproval: Hashable {
        let id: String
        let title: String
    }

    struct Result {
        var conversations: [LiveConversation] = []
        var liveDisabled = false
        var approvals: [PendingApproval] = []
    }

    enum Failure: Error { case unreachable, timedOut }

    static func look(at pairing: Pairing, approvals wantApprovals: Bool = false, timeout: Double = 10) async throws -> Result {
        let cipher = try RoomCipher(pairing)
        let sender = "mobile-" + UUID().uuidString.lowercased()
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = timeout
        config.httpShouldSetCookies = false
        config.urlCache = nil
        let session = URLSession(configuration: config)
        let socket = session.webSocketTask(with: pairing.socketURL)
        socket.maximumMessageSize = 65_536
        socket.resume()
        let watchdog = Task {
            try? await Task.sleep(for: .seconds(timeout))
            socket.cancel(with: .goingAway, reason: nil)
        }
        defer {
            watchdog.cancel()
            socket.cancel(with: .goingAway, reason: nil)
            session.invalidateAndCancel()
        }

        // Only an encrypted echo of these fresh request ids counts, so an old replay cannot answer.
        let listRequest = UUID().uuidString.lowercased()
        let syncRequest = UUID().uuidString.lowercased()
        func send(_ body: [String: Any]) async throws {
            let data = try cipher.encode(body, sender: sender)
            try await socket.send(.string(String(decoding: data, as: UTF8.self)))
        }
        do {
            try await send(["kind": "live.request", "requestId": listRequest])
            if wantApprovals { try await send(["kind": "sync.request", "requestId": syncRequest]) }
        } catch { throw Failure.unreachable }

        var result = Result()
        var listDone = false
        var syncDone = !wantApprovals
        var buffer: [LiveConversation] = []
        var pending: [PendingApproval] = []
        while !(listDone && syncDone) {
            let frame: URLSessionWebSocketTask.Message
            do { frame = try await socket.receive() } catch { throw Failure.timedOut }
            let data: Data
            switch frame {
            case .string(let text): data = Data(text.utf8)
            case .data(let bytes): data = bytes
            @unknown default: continue
            }
            guard let (_, payload) = try? cipher.decode(data), let kind = payload["kind"] as? String else { continue }
            if kind == "live.list", payload["requestId"] as? String == listRequest {
                if payload["disabled"] as? Bool == true { result.liveDisabled = true; listDone = true; continue }
                if (payload["part"] as? Int ?? 0) == 0 { buffer = [] }
                buffer.append(contentsOf: decode(payload["conversations"], as: [LiveConversation].self) ?? [])
                if payload["done"] as? Bool != false { listDone = true }
            } else if kind == "sync.snapshot", payload["requestId"] as? String == syncRequest {
                for item in (payload["items"] as? [[String: Any]] ?? []).prefix(80)
                where item["kind"] as? String == "approval" && item["state"] as? String == "pending" {
                    if let id = item["id"] as? String {
                        pending.append(PendingApproval(id: id, title: item["title"] as? String ?? ""))
                    }
                }
                if payload["snapshotComplete"] as? Bool == true { syncDone = true }
            }
        }
        result.conversations = Array(buffer.prefix(60))
        result.approvals = pending
        return result
    }

    private static func decode<T: Decodable>(_ value: Any?, as: T.Type) -> T? {
        guard let value, JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }
}
