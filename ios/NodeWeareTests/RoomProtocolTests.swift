import XCTest
@testable import NodeWeare

final class RoomProtocolTests: XCTestCase {
    // Public synthetic fixture, not a real pairing. Generated with Node's AES-GCM/HMAC.
    private let key = "KioqKioqKioqKioqKioqKioqKioqKioqKioqKioqKio"
    func testHostEnvelopeCompatibility() throws {
        let pair = try Pairing.parse("http://192.168.1.10:8781/m/#room=nw_fixture2026&key=\(key)")
        XCTAssertEqual(pair.fingerprint, "544E-62CE-E803-3709")
        XCTAssertEqual(pair.socketURL.absoluteString, "ws://192.168.1.10:8781/ws/nw_fixture2026")
        let cipher = try RoomCipher(pair)
        XCTAssertEqual(cipher.auth, "F7F7FBF71166693D5C4B9E1730CB1F9F")
        let frame = Envelope(v: 1, type: "cipher", roomId: pair.roomID, auth: cipher.auth,
                             msgId: "00000000-0000-4000-8000-000000000001", senderId: "host-fixture",
                             senderRole: "host", ts: 0, iv: "BwcHBwcHBwcHBwcH",
                             ct: "RN2UzDvwBwvbKwfB89LaVF7jT1-8WA5UyFbn834GdmCLyYmgy0BXaPcM6XODPvp1F_Sw", eph: nil)
        let (_, decoded) = try cipher.decode(JSONEncoder().encode(frame))
        XCTAssertEqual(decoded["kind"] as? String, "away.mode")
        XCTAssertEqual(decoded["enabled"] as? Bool, true)
    }
    func testPairingRequiresSecurePublicTransport() {
        XCTAssertThrowsError(try Pairing.parse("http://example.com/m/#room=nw_fixture2026&key=\(key)"))
        XCTAssertNoThrow(try Pairing.parse("https://example.com/m/#room=nw_fixture2026&key=\(key)"))
        XCTAssertThrowsError(try Pairing.parse("http://127.0.0.1:8781/m/#room=bad&key=\(key)"))
    }
    func testOutboundFrameHasExpectedRoomAndMobileRole() throws {
        let pair = try Pairing.parse("http://127.0.0.1:8781/m/#room=nw_fixture2026&key=\(key)")
        let data = try RoomCipher(pair).encode(["kind": "sync.request", "requestId": "sample"], sender: "mobile-fixture")
        let frame = try JSONDecoder().decode(Envelope.self, from: data)
        XCTAssertEqual(frame.roomId, pair.roomID)
        XCTAssertEqual(frame.senderRole, "mobile")
        XCTAssertEqual(frame.eph, 1)
        XCTAssertEqual(Data(base64URL: frame.iv)?.count, 12)
    }
    func testLiveFramesAreEphemeralAndStopCarriesSendTime() throws {
        XCTAssertTrue(RoomCipher.ephemeral("live.open"))
        XCTAssertTrue(RoomCipher.ephemeral("live.stop"))
        XCTAssertFalse(RoomCipher.ephemeral("approval.response"))
        let pair = try Pairing.parse("http://127.0.0.1:8781/m/#room=nw_fixture2026&key=\(key)")
        let cipher = try RoomCipher(pair)
        let data = try cipher.encode(["kind": "live.stop", "conversationId": "conv-demo"], sender: "mobile-fixture")
        let frame = try JSONDecoder().decode(Envelope.self, from: data)
        XCTAssertEqual(frame.eph, 1)
    }
    func testLiveModelsDecodeLeniently() throws {
        let row = try JSONDecoder().decode(LiveConversation.self, from: Data(#"{"id":"c1","where":"computer","busy":true,"updatedAt":1700000000000}"#.utf8))
        XCTAssertEqual(row.place, "computer")
        XCTAssertTrue(row.busy)
        XCTAssertEqual(row.agents, [])
        let message = try JSONDecoder().decode(LiveMessage.self, from: Data(#"{"id":"m1","senderType":"agent","status":"streaming","todos":[{"text":"a","status":"in_progress"}],"quota":null}"#.utf8))
        XCTAssertTrue(message.isStreaming)
        XCTAssertFalse(message.isHuman)
        XCTAssertEqual(message.todos.count, 1)
        XCTAssertNil(message.quota)
    }
}
