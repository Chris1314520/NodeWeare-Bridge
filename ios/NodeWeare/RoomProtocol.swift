import Foundation
import CryptoKit

enum RoomError: LocalizedError, Equatable {
    case invalidLink, inaccessibleHost, invalidFrame, tooLarge
    var errorDescription: String? {
        let lang = AppLanguage.current
        switch self {
        case .invalidLink: return lang.t("配对链接无效，请从电脑重新复制。", jp: "ペアリングリンクが無効です。PC からもう一度コピーしてください。", en: "This pairing link is invalid. Copy it again from the computer.")
        case .inaccessibleHost: return lang.t("仅支持可信局域网地址或有效 TLS 的中继。", jp: "信頼できる LAN アドレスか、有効な TLS のリレーのみ対応しています。", en: "Only trusted LAN addresses or relays with valid TLS are supported.")
        case .invalidFrame: return lang.t("无法验证加密消息。", jp: "暗号化メッセージを検証できません。", en: "Could not verify an encrypted message.")
        case .tooLarge: return lang.t("消息过长，请缩短后重试。", jp: "メッセージが長すぎます。短くしてもう一度お試しください。", en: "The message is too long. Shorten it and try again.")
        }
    }
}

extension Data {
    init?(base64URL: String) {
        guard base64URL.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil else { return nil }
        let value = base64URL.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        self.init(base64Encoded: value + String(repeating: "=", count: (4 - value.count % 4) % 4))
    }
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    var hex: String { map { String(format: "%02X", $0) }.joined() }
}

struct Pairing: Codable, Identifiable, Equatable {
    var id: String { roomID }
    let roomID: String
    let keyB64: String
    let relay: URL
    var label: String
    var fingerprint: String {
        guard let key = Data(base64URL: keyB64) else { return "" }
        let hex = Data(SHA256.hash(data: key).prefix(8)).hex
        return stride(from: 0, to: hex.count, by: 4).map {
            String(hex.dropFirst($0).prefix(4))
        }.joined(separator: "-")
    }
    var socketURL: URL { relay.appendingPathComponent("ws").appendingPathComponent(roomID) }

    static func parse(_ input: String) throws -> Pairing {
        guard input.utf8.count < 4096,
              let parts = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              ["http", "https"].contains(parts.scheme?.lowercased() ?? ""),
              parts.user == nil, parts.password == nil, let host = parts.host,
              let fragment = parts.percentEncodedFragment,
              let query = URLComponents(string: "nw://pair?" + fragment)?.queryItems else { throw RoomError.invalidLink }
        let rooms = query.filter { $0.name == "room" }
        let keys = query.filter { $0.name == "key" }
        let relays = query.filter { $0.name == "relay" }
        guard rooms.count == 1, keys.count == 1, relays.count <= 1,
              let room = rooms.first?.value, room.range(of: "^nw_[A-Za-z0-9_-]{8,64}$", options: .regularExpression) != nil,
              let key = keys.first?.value, Data(base64URL: key)?.count == 32 else { throw RoomError.invalidLink }
        var endpoint = URLComponents()
        endpoint.scheme = parts.scheme?.lowercased() == "https" ? "wss" : "ws"
        endpoint.host = host
        endpoint.port = parts.port
        if let explicit = relays.first?.value {
            guard let value = URLComponents(string: explicit) else { throw RoomError.invalidLink }
            endpoint = value
        }
        guard let scheme = endpoint.scheme?.lowercased(), let relayHost = endpoint.host,
              ["wss", "ws"].contains(scheme), endpoint.user == nil, endpoint.password == nil,
              endpoint.fragment == nil, endpoint.query == nil, ["", "/"].contains(endpoint.path),
              let relay = endpoint.url else { throw RoomError.invalidLink }
        if scheme == "ws" && !trustedLAN(relayHost) { throw RoomError.inaccessibleHost }
        return Pairing(roomID: room, keyB64: key, relay: relay, label: relayHost)
    }

    // Do not weaken ATS globally or send plaintext WebSocket traffic to arbitrary public origins.
    private static func trustedLAN(_ host: String) -> Bool {
        if host.lowercased().hasSuffix(".local") || host == "localhost" || host == "::1" { return true }
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        let octets = parts.compactMap { UInt8($0) }
        guard parts.count == 4, octets.count == 4 else { return false }
        return octets[0] == 10 || octets[0] == 127 ||
            (octets[0] == 172 && (16...31).contains(octets[1])) ||
            (octets[0] == 192 && octets[1] == 168)
    }
}

struct Envelope: Codable {
    let v: Int
    let type, roomId, auth, msgId, senderId, senderRole: String
    let ts: Int64
    let iv, ct: String
    let eph: Int?
}

struct RoomCipher {
    let pairing: Pairing
    private let key: SymmetricKey
    let auth: String
    init(_ pairing: Pairing) throws {
        guard let bytes = Data(base64URL: pairing.keyB64), bytes.count == 32 else { throw RoomError.invalidLink }
        self.pairing = pairing
        key = SymmetricKey(data: bytes)
        auth = Data(HMAC<SHA256>.authenticationCode(for: Data("nw:room-auth:v1".utf8), using: key).prefix(16)).hex
    }
    /// Liveness and live-view frames are forwarded by the relay but never kept in its replay history.
    static func ephemeral(_ kind: String) -> Bool {
        ["sync.request", "presence"].contains(kind) || kind.hasPrefix("live.")
    }
    private func aad(_ sender: String, _ role: String, _ id: String) -> Data {
        Data("nw:v1:\(pairing.roomID):\(sender):\(role):\(id)".utf8)
    }
    func encode(_ payload: [String: Any], sender: String) throws -> Data {
        var body = payload
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        // Actions carry an authenticated send time so the computer refuses stale replays.
        if body["kind"] as? String == "live.stop" { body["sentAt"] = now }
        let id = UUID().uuidString.lowercased()
        let plain = try JSONSerialization.data(withJSONObject: body)
        let box = try AES.GCM.seal(plain, using: key, authenticating: aad(sender, "mobile", id))
        let frame = Envelope(v: 1, type: "cipher", roomId: pairing.roomID, auth: auth,
                             msgId: id, senderId: sender, senderRole: "mobile", ts: now,
                             iv: Data(box.nonce).base64URL, ct: (box.ciphertext + box.tag).base64URL,
                             eph: Self.ephemeral(body["kind"] as? String ?? "") ? 1 : nil)
        let data = try JSONEncoder().encode(frame)
        guard data.count <= 65_536 else { throw RoomError.tooLarge }
        return data
    }
    func decode(_ bytes: Data) throws -> (Envelope, [String: Any]) {
        guard bytes.count <= 65_536 else { throw RoomError.tooLarge }
        let frame = try JSONDecoder().decode(Envelope.self, from: bytes)
        guard frame.v == 1, frame.type == "cipher", frame.roomId == pairing.roomID,
              frame.senderRole == "host", frame.auth == auth,
              let iv = Data(base64URL: frame.iv), iv.count == 12,
              let ct = Data(base64URL: frame.ct), ct.count >= 16 else { throw RoomError.invalidFrame }
        let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: iv), ciphertext: ct.dropLast(16), tag: ct.suffix(16))
        let plain = try AES.GCM.open(box, using: key, authenticating: aad(frame.senderId, frame.senderRole, frame.msgId))
        guard let body = try JSONSerialization.jsonObject(with: plain) as? [String: Any] else { throw RoomError.invalidFrame }
        return (frame, body)
    }
}
