import SwiftUI
import LocalAuthentication

/// Optional app lock: when on, NodeWeare covers itself on every return from the background and asks for
/// Face ID / Touch ID (falling back to the device passcode) before showing anything.
@MainActor
final class AppLock: ObservableObject {
    nonisolated static let storageKey = "nw.appLock"

    @Published private(set) var locked: Bool
    @Published private(set) var authenticating = false

    init() {
        locked = UserDefaults.standard.bool(forKey: Self.storageKey) && !Self.disabledForTests
    }

    var enabled: Bool { UserDefaults.standard.bool(forKey: Self.storageKey) && !Self.disabledForTests }

    func lockIfEnabled() {
        if enabled { locked = true }
    }

    func unlock(reason: String) async {
        guard locked, !authenticating else { return }
        authenticating = true
        let ok = await Self.authenticate(reason: reason)
        authenticating = false
        if ok { locked = false }
    }

    /// Whether this device can authenticate the owner at all (biometrics or a passcode is set).
    static var available: Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    }

    static func biometryName(_ lang: AppLanguage) -> String {
        let context = LAContext()
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        switch context.biometryType {
        case .faceID: return lang.t("面容 ID", jp: "Face ID", en: "Face ID")
        case .touchID: return lang.t("触控 ID", jp: "Touch ID", en: "Touch ID")
        default: return lang.t("锁屏密码", jp: "パスコード", en: "Passcode")
        }
    }

    static func authenticate(reason: String) async -> Bool {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return false }
        return (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
    }

    private static var disabledForTests: Bool {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains("--no-app-lock")
        #else
        return false
        #endif
    }
}

/// What covers the app while it is locked: nothing of the conversations shows through.
struct LockScreenView: View {
    @EnvironmentObject private var appLock: AppLock
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        ZStack {
            palette.canvas.ignoresSafeArea()
            VStack(spacing: 18) {
                Image(systemName: "lock.fill")
                    .font(.system(size: 34, weight: .semibold))
                    .foregroundStyle(palette.accent)
                    .padding(22)
                    .background(palette.accentSoft, in: Circle())
                Text(lang.t("NodeWeare 已锁定", jp: "NodeWeare はロック中", en: "NodeWeare is locked"))
                    .font(.title2.bold())
                    .foregroundStyle(palette.ink)
                Text(lang.t("验证身份后才能看到电脑上的对话。", jp: "本人確認のあと、PC の会話が表示されます。", en: "Verify it's you to see the conversations on your computer."))
                    .font(.subheadline)
                    .foregroundStyle(palette.inkSecondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 40)
                Button {
                    Task { await appLock.unlock(reason: reason) }
                } label: {
                    Label(lang.t("用\(AppLock.biometryName(lang))解锁", jp: "\(AppLock.biometryName(lang))でロック解除", en: "Unlock with \(AppLock.biometryName(lang))"), systemImage: "faceid")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 26)
                        .frame(minHeight: 50)
                        .background(palette.accent, in: Capsule())
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.96))
                .disabled(appLock.authenticating)
                .accessibilityIdentifier("app-unlock")
            }
        }
        .task { await appLock.unlock(reason: reason) }
    }

    private var reason: String {
        lang.t("解锁 NodeWeare", jp: "NodeWeare のロックを解除", en: "Unlock NodeWeare")
    }
}
