import XCTest
import CryptoKit
@testable import NodeWeare

/// The phone and the computer must agree byte for byte on what is signed and how keys are named.
/// The fixture below was made by src/host/phone-approvers.mjs (Node's crypto, DER signatures).
final class PhoneApproverTests: XCTestCase {
    private let nodePublicKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEuiuU0q8vexG3PnyZElcP0lqra2MeG5qJ49B3D5bvlZNSNHsFV+PIf5iLjC+DVyehl2O0aZ82+JT4gPP1gUFYlw=="
    private let nodeKeyID = "50566901694a2771"
    private let nodeSignature = "MEUCIQCOY1m1OrGLBHL05c4Mk0dIwHcX2lJIiVlcWgK+bsuVJAIgNG/uQ64gfWGD03hj3beYKqeN7xp6olKUrzGvmO8qlIk="

    func testMessageMatchesTheComputer() {
        let message = PhoneApprover.message(hostDeviceID: "host-1", taskID: "task-9", state: "approved", ts: 1_700_000_000_000)
        XCTAssertEqual(String(decoding: message, as: UTF8.self), "nodeweare-approval:v1\nhost-1\ntask-9\napproved\n1700000000000")
    }

    func testKeyIDMatchesTheComputer() throws {
        let key = try P256.Signing.PublicKey(derRepresentation: XCTUnwrap(Data(base64Encoded: nodePublicKey)))
        XCTAssertEqual(PhoneApprover.keyID(forPublicKey: key.derRepresentation), nodeKeyID)
    }

    func testSignatureFormatMatchesTheComputer() throws {
        let key = try P256.Signing.PublicKey(derRepresentation: XCTUnwrap(Data(base64Encoded: nodePublicKey)))
        let signature = try P256.Signing.ECDSASignature(derRepresentation: XCTUnwrap(Data(base64Encoded: nodeSignature)))
        let message = PhoneApprover.message(hostDeviceID: "host-1", taskID: "task-9", state: "approved", ts: 1_700_000_000_000)
        XCTAssertTrue(key.isValidSignature(signature, for: message))
        let other = PhoneApprover.message(hostDeviceID: "host-1", taskID: "task-10", state: "approved", ts: 1_700_000_000_000)
        XCTAssertFalse(key.isValidSignature(signature, for: other))
    }

    func testOlderComputersDecodeWithoutApprovalMode() throws {
        let item = try JSONDecoder().decode(ActivityItem.self, from: Data(#"{"id":"a","state":"pending","payload":{"command":"rm"}}"#.utf8))
        XCTAssertNil(item.payload?.phoneApprove)
        let signed = try JSONDecoder().decode(ActivityItem.self, from: Data(#"{"id":"a","state":"pending","payload":{"phoneApprove":"signed"}}"#.utf8))
        XCTAssertEqual(signed.payload?.phoneApprove, "signed")
    }
}
