import SwiftUI
import UIKit

/// Three pulsing dots while an agent is writing.
struct TypingDotsBubble: View {
    let palette: AppPalette
    @State private var pulse = false

    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<3, id: \.self) { idx in
                Circle()
                    .fill(palette.accent.opacity(0.85))
                    .frame(width: 7, height: 7)
                    .scaleEffect(pulse ? 1.15 : 0.65)
                    .opacity(pulse ? 1 : 0.35)
                    .animation(
                        .easeInOut(duration: 0.55)
                            .repeatForever(autoreverses: true)
                            .delay(Double(idx) * 0.16),
                        value: pulse
                    )
            }
        }
        .padding(.vertical, 4)
        .onAppear { pulse = true }
    }
}

/// Lightweight native parser rendering prose Markdown and fenced ``` code blocks with 1-tap copy.
struct MarkdownBubbleContent: View {
    let text: String
    let palette: AppPalette
    @State private var copiedIndex: Int? = nil
    @Environment(\.appLanguage) private var lang

    private struct Segment: Identifiable {
        let id: Int
        let isCode: Bool
        let language: String
        let content: String
    }

    private var segments: [Segment] {
        var result: [Segment] = []
        let lines = text.components(separatedBy: "\n")
        var inCode = false
        var lang = ""
        var buffer: [String] = []
        var idx = 0

        func flush(code: Bool) {
            let joined = buffer.joined(separator: "\n")
            if !joined.isEmpty {
                result.append(Segment(id: idx, isCode: code, language: lang, content: joined))
                idx += 1
            }
            buffer.removeAll()
        }

        for raw in lines {
            if raw.trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                if inCode {
                    flush(code: true)
                    inCode = false
                    lang = ""
                } else {
                    flush(code: false)
                    inCode = true
                    lang = String(raw.trimmingCharacters(in: .whitespaces).dropFirst(3)).trimmingCharacters(in: .whitespaces)
                }
            } else {
                buffer.append(raw)
            }
        }
        flush(code: inCode)
        return result
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(segments) { seg in
                if seg.isCode {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(seg.language.isEmpty ? "CODE" : seg.language.uppercased())
                                .font(.caption2.bold().monospaced())
                                .foregroundStyle(palette.inkSecondary)
                            Spacer()
                            Button {
                                UIPasteboard.general.string = seg.content
                                TactileHaptics.notification(.success)
                                copiedIndex = seg.id
                                Task {
                                    try? await Task.sleep(for: .seconds(1.4))
                                    if copiedIndex == seg.id { copiedIndex = nil }
                                }
                            } label: {
                                Label(copiedIndex == seg.id ? lang.t("已复制", jp: "コピー済み", en: "Copied") : lang.t("复制", jp: "コピー", en: "Copy"), systemImage: copiedIndex == seg.id ? "checkmark" : "doc.on.doc")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(copiedIndex == seg.id ? palette.online : palette.accent)
                            }
                            .buttonStyle(SpringPressButtonStyle(scale: 0.92, haptic: false))
                        }

                        ScrollView(.horizontal, showsIndicators: false) {
                            Text(seg.content)
                                .font(.caption.monospaced())
                                .foregroundStyle(palette.ink)
                                .textSelection(.enabled)
                        }
                    }
                    .padding(10)
                    .background(palette.surfaceMuted, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                } else {
                    if let attributed = try? AttributedString(
                        markdown: seg.content,
                        options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
                    ) {
                        Text(attributed)
                            .font(.body)
                            .foregroundStyle(palette.ink)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        Text(seg.content)
                            .font(.body)
                            .foregroundStyle(palette.ink)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
    }
}
