import SwiftUI

/// Supported in-app display languages: Simplified Chinese, Japanese, and English.
enum AppLanguage: String, CaseIterable, Identifiable, Sendable {
    case cn
    case jp
    case en

    var id: String { rawValue }

    /// The in-app language for code outside the view tree (model errors). Same key as the @AppStorage setting.
    static var current: AppLanguage {
        AppLanguage(rawValue: UserDefaults.standard.string(forKey: "nw.language") ?? "") ?? .cn
    }

    /// The in-app language for code outside the view tree (model errors). Same key as the @AppStorage setting.
    static var current: AppLanguage {
        AppLanguage(rawValue: UserDefaults.standard.string(forKey: "nw.language") ?? "") ?? .cn
    }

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

    /// Locale for dates and numbers, so times follow the in-app language rather than the phone's.
    var locale: Locale {
        switch self {
        case .cn: return Locale(identifier: "zh-Hans")
        case .jp: return Locale(identifier: "ja")
        case .en: return Locale(identifier: "en")
        }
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
