import SwiftUI
import UIKit

/// QQ / WeChat style conversation screen with avatars, asymmetric bubbles,
/// Markdown + fenced code blocks, typing dots, and floating glass composer.
struct ChatView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang
    @AppStorage("nw.nickname") private var nickname = "Chris"

    let agent: SharedAgent
    let roomID: String

    @State private var draft = ""
    @State private var search = ""
    @State private var showSearch = false
    @State private var clearing = false
    @FocusState private var focused: Bool

    private var current: Bool { workspace.selected?.id == roomID }
    private var lines: [ChatLine] { current ? workspace.threads[agent.id] ?? [] : [] }
    private var filteredLines: [ChatLine] {
        search.isEmpty ? lines : lines.filter { $0.text.localizedCaseInsensitiveContains(search) }
    }
    private var busy: Bool { current && workspace.activeTurns[agent.id] != nil }
    private var canSend: Bool {
        current && workspace.connection == .online && workspace.agents.contains(where: { $0.id == agent.id })
    }
    private var exportText: String {
        lines.map { ($0.isUser ? nickname : agent.name) + ":\n" + $0.text }.joined(separator: "\n\n")
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 14) {
                    if showSearch {
                        inlineSearchBar(palette: palette)
                    }

                    if filteredLines.isEmpty {
                        emptyChatPrompt(palette: palette)
                    } else {
                        ForEach(Array(filteredLines.enumerated()), id: \.element.id) { index, line in
                            if shouldShowTimeDivider(at: index, in: filteredLines) {
                                timeDivider(line.date, palette: palette)
                            }
                            ChatBubbleRow(
                                line: line,
                                agent: agent,
                                nickname: nickname,
                                canSend: canSend,
                                statusText: statusLabel(line.status)
                            )
                            .id(line.id)
                            .transition(.asymmetric(
                                insertion: .opacity.combined(with: .offset(y: 8)),
                                removal: .opacity
                            ))
                        }
                    }

                    Color.clear.frame(height: 6).id("bottom")
                }
                .padding(.horizontal, 14)
                .padding(.top, 12)
                .padding(.bottom, 12)
            }
            .background(palette.chatCanvas.ignoresSafeArea())
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: lines.count) { _, _ in
                if search.isEmpty {
                    withAnimation(.easeOut(duration: 0.22)) {
                        proxy.scrollTo("bottom", anchor: .bottom)
                    }
                }
            }
            .onChange(of: lines.last?.text.count) { _, _ in
                if search.isEmpty {
                    proxy.scrollTo("bottom", anchor: .bottom)
                }
            }
            .toolbar {
                ToolbarItem(placement: .principal) {
                    VStack(spacing: 1) {
                        Text(agent.name)
                            .font(.headline)
                            .foregroundStyle(palette.ink)
                            .lineLimit(1)
                        Text(busy ? lang.t("正在输入...", jp: "入力中...", en: "Typing...") : "\(agent.model ?? agent.provider) · E2EE")
                            .font(.caption2)
                            .foregroundStyle(busy ? palette.accent : palette.inkSecondary)
                            .lineLimit(1)
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button {
                            withAnimation(AppMetrics.pillSpring) {
                                showSearch.toggle()
                                if !showSearch { search = "" }
                            }
                        } label: { Label(showSearch ? lang.t("关闭搜索", jp: "検索を閉じる", en: "Close Search") : lang.t("搜索聊天记录", jp: "履歴を検索", en: "Search Messages"), systemImage: "magnifyingglass") }

                        ShareLink(item: exportText) {
                            Label(lang.t("分享会话文本", jp: "会話を共有", en: "Share Transcript"), systemImage: "square.and.arrow.up")
                        }
                        .disabled(lines.isEmpty)

                        Button {
                            withAnimation(.easeOut(duration: 0.25)) {
                                proxy.scrollTo("bottom", anchor: .bottom)
                            }
                        } label: { Label(lang.t("滚到最新消息", jp: "最新へスクロール", en: "Jump to Latest"), systemImage: "arrow.down.circle") }

                        Button(role: .destructive) {
                            clearing = true
                        } label: { Label(lang.t("清空本次会话", jp: "この会話を消去", en: "Clear Session"), systemImage: "trash") }
                            .disabled(busy || lines.isEmpty)
                    } label: {
                        Image(systemName: "ellipsis.circle")
                            .font(.title3)
                            .foregroundStyle(palette.ink)
                            .frame(minWidth: 44, minHeight: 44)
                            .accessibilityLabel(lang.t("会话操作", jp: "チャットメニュー", en: "Chat Actions"))
                    }
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
        .safeAreaInset(edge: .bottom) {
            composerBar(palette: palette)
        }
        .confirmationDialog(lang.t("清空本次会话？", jp: "この会話を消去しますか？", en: "Clear This Session?"), isPresented: $clearing) {
            Button(lang.t("清空", jp: "消去", en: "Clear"), role: .destructive) { workspace.clearThread(agent) }
            Button(lang.t("取消", jp: "キャンセル", en: "Cancel"), role: .cancel) {}
        } message: {
            Text(lang.t("只清除 iPhone 当前运行中的聊天记录。", jp: "この iPhone の実行中セッション履歴のみ消去します。", en: "Clears only the in-memory messages on this iPhone."))
        }
    }

    private func inlineSearchBar(palette: AppPalette) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(.footnote)
                .foregroundStyle(palette.inkTertiary)
            TextField(lang.t("搜索本次对话", jp: "この会話を検索", en: "Search this chat"), text: $search)
                .font(.subheadline)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            if !search.isEmpty {
                Button { search = "" } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(palette.inkTertiary)
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.88))
            }
        }
        .padding(.horizontal, 12)
        .frame(height: 38)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(palette.surface)
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(palette.hairline, lineWidth: 0.75))
        )
    }

    private func emptyChatPrompt(palette: AppPalette) -> some View {
        VStack(spacing: 12) {
            AgentAvatarView(name: agent.name, provider: agent.provider, isOnline: canSend, size: 60)
            Text(agent.name)
                .font(.title3.bold())
                .foregroundStyle(palette.ink)
            Text(canSend
                ? lang.t("端到端加密通道已就绪，发条消息开始对话。", jp: "E2EE 暗号化チャネル準備完了。メッセージを送信して開始できます。", en: "End-to-end encrypted channel ready. Send a message to begin.")
                : lang.t("等待电脑端在线后即可开始对话。", jp: "PC がオンラインになるとチャットできます。", en: "Waiting for your computer to come online."))
                .font(.subheadline)
                .foregroundStyle(palette.inkSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(.vertical, 36)
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity)
    }

    private func timeDivider(_ date: Date, palette: AppPalette) -> some View {
        Text(date, style: .time)
            .font(.caption2.weight(.medium).monospacedDigit())
            .foregroundStyle(palette.inkTertiary)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(palette.surface.opacity(palette.isDark ? 0.65 : 0.80), in: Capsule())
            .padding(.vertical, 2)
    }

    private func composerBar(palette: AppPalette) -> some View {
        let trimmedEmpty = draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let tooLong = draft.utf8.count > 8000
        let sendDisabled = !canSend || trimmedEmpty || tooLong

        return VStack(spacing: 6) {
            HStack(alignment: .bottom, spacing: 10) {
                TextField(lang.t("发消息给 \(agent.name)...", jp: "\(agent.name) にメッセージ...", en: "Message \(agent.name)..."), text: $draft, axis: .vertical)
                    .accessibilityIdentifier("chat-input")
                    .font(.body)
                    .lineLimit(1...5)
                    .focused($focused)
                    .disabled(!current)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(
                        RoundedRectangle(cornerRadius: 22, style: .continuous)
                            .fill(palette.surface)
                            .overlay(
                                RoundedRectangle(cornerRadius: 22, style: .continuous)
                                    .strokeBorder(focused ? palette.accent.opacity(0.65) : palette.hairline, lineWidth: focused ? 1.2 : 0.8)
                            )
                    )

                if busy {
                    Button {
                        TactileHaptics.impact(.medium, intensity: 0.7)
                        workspace.stop(agent)
                    } label: {
                        Image(systemName: "stop.fill")
                            .font(.subheadline.weight(.bold))
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                            .background(palette.redline, in: Circle())
                            .shadow(color: palette.redline.opacity(0.32), radius: 8, y: 3)
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.90, haptic: false))
                    .disabled(!canSend)
                    .accessibilityLabel(lang.t("停止回复", jp: "応答を停止", en: "Stop Reply"))
                } else {
                    Button {
                        if workspace.chat(draft, with: agent) {
                            TactileHaptics.impact(.light, intensity: 0.7)
                            draft = ""
                            focused = false
                        }
                    } label: {
                        Image(systemName: "arrow.up")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                            .background(
                                Circle()
                                    .fill(sendDisabled ? palette.inkTertiary.opacity(0.45) : palette.accent)
                                    .shadow(color: sendDisabled ? .clear : palette.accent.opacity(0.32), radius: 8, y: 3)
                            )
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.90, haptic: false))
                    .disabled(sendDisabled)
                    .accessibilityLabel(lang.t("发送", jp: "送信", en: "Send"))
                }
            }

            HStack(spacing: 8) {
                Label(canSend
                    ? lang.t("端到端加密 · 共享会话", jp: "E2EE · 共有チャット", en: "End-to-End Encrypted · Shared")
                    : lang.t("电脑未连接或 Agent 已取消共享", jp: "PC 未接続または共有解除済み", en: "Desktop offline or agent unshared"),
                    systemImage: canSend ? "lock.fill" : "wifi.slash")
                    .lineLimit(1)
                    .foregroundStyle(palette.inkTertiary)
                Spacer(minLength: 4)
                Text("\(draft.utf8.count)/8000 B")
                    .monospacedDigit()
                    .fixedSize()
                    .foregroundStyle(tooLong ? palette.redline : palette.inkTertiary)
            }
            .font(.caption2)
            .padding(.horizontal, 4)
        }
        .padding(.horizontal, 14)
        .padding(.top, 10)
        .padding(.bottom, 10)
        .background(
            Rectangle()
                .fill(.ultraThinMaterial)
                .overlay(alignment: .top) {
                    Rectangle().fill(palette.hairline).frame(height: 0.6)
                }
                .ignoresSafeArea(edges: .bottom)
        )
    }

    private func shouldShowTimeDivider(at index: Int, in items: [ChatLine]) -> Bool {
        if index == 0 { return true }
        return items[index].date.timeIntervalSince(items[index - 1].date) > 300
    }

    private func statusLabel(_ value: String) -> String {
        switch value {
        case "streaming": return lang.t("正在回复", jp: "応答中", en: "Replying")
        case "stopping": return lang.t("等待电脑确认停止", jp: "停止を確認中", en: "Stopping...")
        case "stopped": return lang.t("已停止", jp: "停止済み", en: "Stopped")
        case "error": return lang.t("回复失败", jp: "応答に失敗", en: "Failed")
        case "interrupted": return lang.t("连接中断，结果未确认", jp: "接続が中断されました", en: "Connection interrupted")
        default: return value
        }
    }
}

private struct ChatBubbleRow: View {
    let line: ChatLine
    let agent: SharedAgent
    let nickname: String
    let canSend: Bool
    let statusText: String

    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let userInitial = String(nickname.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1)).uppercased()

        HStack(alignment: .top, spacing: 10) {
            if line.isUser {
                Spacer(minLength: 44)
                VStack(alignment: .trailing, spacing: 4) {
                    Text(line.text)
                        .font(.body)
                        .foregroundStyle(.white)
                        .textSelection(.enabled)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(
                            UnevenRoundedRectangle(
                                topLeadingRadius: 18,
                                bottomLeadingRadius: 18,
                                bottomTrailingRadius: 18,
                                topTrailingRadius: 6,
                                style: .continuous
                            )
                            .fill(palette.userBubble)
                            .shadow(color: palette.userBubble.opacity(0.22), radius: 8, y: 3)
                        )
                        .contextMenu {
                            Button { UIPasteboard.general.string = line.text } label: { Label(lang.t("复制消息", jp: "メッセージをコピー", en: "Copy Message"), systemImage: "doc.on.doc") }
                            ShareLink(item: line.text) { Label(lang.t("分享消息", jp: "メッセージを共有", en: "Share Message"), systemImage: "square.and.arrow.up") }
                        }

                    if line.status != "done" {
                        Text(statusText)
                            .font(.caption2)
                            .foregroundStyle(palette.inkTertiary)
                    }
                }

                Circle()
                    .fill(palette.accentSoft)
                    .frame(width: 36, height: 36)
                    .overlay(
                        Text(userInitial.isEmpty ? "我" : userInitial)
                            .font(.subheadline.bold())
                            .foregroundStyle(palette.accent)
                    )
                    .overlay(Circle().strokeBorder(palette.hairline, lineWidth: 0.7))
            } else {
                AgentAvatarView(
                    name: agent.name,
                    provider: agent.provider,
                    isOnline: canSend,
                    isStreaming: line.status == "streaming",
                    size: 36
                )

                VStack(alignment: .leading, spacing: 4) {
                    Group {
                        if line.text.isEmpty && line.status == "streaming" {
                            TypingDotsBubble(palette: palette)
                        } else {
                            MarkdownBubbleContent(text: line.text, palette: palette)
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 11)
                    .background(
                        UnevenRoundedRectangle(
                            topLeadingRadius: 6,
                            bottomLeadingRadius: 18,
                            bottomTrailingRadius: 18,
                            topTrailingRadius: 18,
                            style: .continuous
                        )
                        .fill(palette.agentBubble)
                        .overlay(
                            UnevenRoundedRectangle(
                                topLeadingRadius: 6,
                                bottomLeadingRadius: 18,
                                bottomTrailingRadius: 18,
                                topTrailingRadius: 18,
                                style: .continuous
                            )
                            .strokeBorder(palette.hairline, lineWidth: 0.75)
                        )
                        .shadow(color: palette.cardShadow, radius: 8, y: 3)
                    )
                    .contextMenu {
                        Button { UIPasteboard.general.string = line.text } label: { Label(lang.t("复制回复", jp: "返信をコピー", en: "Copy Reply"), systemImage: "doc.on.doc") }
                        ShareLink(item: line.text) { Label(lang.t("分享回复", jp: "返信を共有", en: "Share Reply"), systemImage: "square.and.arrow.up") }
                    }

                    if line.status != "done" {
                        Text(statusText)
                            .font(.caption2)
                            .foregroundStyle(line.status == "streaming" ? palette.accent : palette.inkTertiary)
                    }
                }
                Spacer(minLength: 36)
            }
        }
    }
}

private struct TypingDotsBubble: View {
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
private struct MarkdownBubbleContent: View {
    let text: String
    let palette: AppPalette
    @State private var copiedIndex: Int? = nil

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
                                Label(copiedIndex == seg.id ? "已复制" : "复制", systemImage: copiedIndex == seg.id ? "checkmark" : "doc.on.doc")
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
