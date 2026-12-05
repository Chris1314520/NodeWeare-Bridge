import SwiftUI

/// Supported in-app display languages: Simplified Chinese, Japanese, and English.
enum AppLanguage: String, CaseIterable, Identifiable, Sendable {
    case cn
    case jp
    case en

    var id: String { rawValue }

    var shortTitle: String {
        switch self {
        case .cn: return "中文"
        case .jp: return "日本語"
        case .en: return "EN"
        }
    }

    var accessibilityID: String {
        "lang-\(rawValue)"
    }

    func t(_ cn: String, jp: String, en: String) -> String {
        switch self {
        case .cn: return cn
        case .jp: return jp
        case .en: return en
        }
    }
}

private struct AppLanguageKey: EnvironmentKey {
    static let defaultValue: AppLanguage = .cn
}

extension EnvironmentValues {
    var appLanguage: AppLanguage {
        get { self[AppLanguageKey.self] }
        set { self[AppLanguageKey.self] = newValue }
    }
}
