import Foundation
import CryptoKit
import LocalAuthentication
import Security

/// The key this phone approves redline actions with.
///
/// A P-256 key created inside the Secure Enclave: the private half never leaves the chip, and the
/// chip only signs after Face ID / Touch ID (`.biometryCurrentSet`, so adding a new face or finger
/// invalidates it). The computer enrolls the public half once, after its owner allows it there, and
/// then accepts an "approved" decision only with a fresh signature over that exact approval.
/// The Keychain only stores the enclave's encrypted handle, which is useless on any other device.
enum PhoneApprover {
    enum Failure: Error, Equatable {
        case unavailable
        case canceled
        /// The key no longer works (Face ID was reset); a new one is made and must be enrolled again.
        case keyChanged
    }

    static var available: Bool { SecureEnclave.isAvailable }

    /// "Face ID" or "Touch ID" for button labels.
    static var biometryName: String {
        let context = LAContext()
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        return context.biometryType == .touchID ? "Touch ID" : "Face ID"
    }

    /// Base64 SPKI DER of the public key, creating the key on first use.
    static func publicKeyBase64() throws -> String {
        try privateKey(context: nil).publicKey.derRepresentation.base64EncodedString()
    }

    /// The short id the computer shows and lists (first 16 hex digits of SHA-256 of the public key).
    static func keyID() -> String? {
        guard let b64 = try? publicKeyBase64(), let der = Data(base64Encoded: b64) else { return nil }
        return keyID(forPublicKey: der)
    }

    static func keyID(forPublicKey der: Data) -> String {
        String(Data(SHA256.hash(data: der)).hex.lowercased().prefix(16))
    }

    /// The bytes signed for one decision; must match approvalMessage() in src/host/phone-approvers.mjs.
    static func message(hostDeviceID: String, taskID: String, state: String, ts: Int64) -> Data {
        Data("nodeweare-approval:v1\n\(hostDeviceID)\n\(taskID)\n\(state)\n\(ts)".utf8)
    }

    /// Asks for Face ID, then signs. Returns a DER signature.
    static func sign(_ data: Data, reason: String) async throws -> Data {
        guard available else { throw Failure.unavailable }
        let context = LAContext()
        do {
            _ = try await context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason)
        } catch {
            throw Failure.canceled
        }
        do {
            return try privateKey(context: context).signature(for: data).derRepresentation
        } catch {
            // Face ID was changed since the key was made: start over with a new key.
            deleteKey()
            throw Failure.keyChanged
        }
    }

    // MARK: Keychain

    private static func query() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "org.nodeweare.client.approver",
            kSecAttrAccount as String: "secure-enclave-key",
            kSecAttrSynchronizable as String: kCFBooleanFalse!,
        ]
    }

    private static func privateKey(context: LAContext?) throws -> SecureEnclave.P256.Signing.PrivateKey {
        guard available else { throw Failure.unavailable }
        var request = query()
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        if SecItemCopyMatching(request as CFDictionary, &result) == errSecSuccess, let blob = result as? Data {
            return try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: blob, authenticationContext: context)
        }
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, [.privateKeyUsage, .biometryCurrentSet], &error
        ) else { throw Failure.unavailable }
        let key = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access, authenticationContext: context)
        var item = query()
        item[kSecValueData as String] = key.dataRepresentation
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
        return key
    }

    private static func deleteKey() {
        SecItemDelete(query() as CFDictionary)
    }
}
