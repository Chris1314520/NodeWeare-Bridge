import XCTest
@testable import NodeWeare

final class LiveModelsTests: XCTestCase {
    private func decode<T: Decodable>(_ json: String, as type: T.Type) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    func testMessageDecodesChangedFilesAndQuota() throws {
        let message = try decode("""
        {"id":"m","sender":"A","senderType":"agent","status":"error","at":1000,"text":"",
         "changes":[{"path":"src/app/main.swift","op":"edit","status":"done"},{"path":"README.md","op":"add","status":"running"}],
         "quota":{"resetsAt":2000000000,"autoResumeAt":null}}
        """, as: LiveMessage.self)
        XCTAssertEqual(message.changes.count, 2)
        XCTAssertEqual(message.changes[0].fileName, "main.swift")
        XCTAssertEqual(message.changes[0].folder, "src/app")
        XCTAssertEqual(message.changes[1].folder, "")
        // resetsAt is unix seconds; autoResumeAt (absent here) would be milliseconds.
        XCTAssertEqual(message.quota?.resumeDate, Date(timeIntervalSince1970: 2_000_000_000))
    }

    func testOlderHostsWithoutChangesStillDecode() throws {
        let message = try decode(#"{"id":"m"}"#, as: LiveMessage.self)
        XCTAssertTrue(message.changes.isEmpty)
        XCTAssertNil(message.quota)
    }

    func testAutoResumeWinsOverReset() {
        let quota = LiveQuota(resetsAt: 100, autoResumeAt: 5_000)
        XCTAssertEqual(quota.resumeDate, Date(timeIntervalSince1970: 5))
    }

    func testSearchAndPlaceFilter() throws {
        let row = try decode("""
        {"id":"c","title":"Fix login","kind":"task","agents":["Claude Code"],"where":"folder","folder":"web-app","branch":"nw/login","busy":true,"updatedAt":0,"preview":"Added remember me"}
        """, as: LiveConversation.self)
        XCTAssertTrue(row.matches("login"))
        XCTAssertTrue(row.matches("WEB-APP"))
        XCTAssertTrue(row.matches("claude"))
        XCTAssertTrue(row.matches("remember"))
        XCTAssertFalse(row.matches("payroll"))
        XCTAssertEqual(LivePlace(row).key, "folder:web-app")
        XCTAssertEqual(LivePlace(row).title(.en), "web-app")
    }
}
