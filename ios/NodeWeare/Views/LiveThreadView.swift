import SwiftUI

/// One conversation on the computer, watched live: the user's messages, and for each agent reply its
/// to-do list, sub-agents, tool steps and text as they stream in. A Stop button ends the turn.
struct LiveThreadView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang
    let conversation: LiveConversation

    @State private var confirmStop = false

    private var current: LiveConversation {
        workspace.live.first(where: { $0.id == conversation.id }) ?? conversation
    }
    private var messages: [LiveMessage] { workspace.liveMessages[conversation.id] ?? [] }
    private var busy: Bool { current.busy || messages.last?.isStreaming == true }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    placeHeader(palette: palette)
                    if workspace.liveMessages[conversation.id] == nil {
                        HStack { Spacer(); ProgressView(); Spacer() }.padding(.top, 40)
                    } else if messages.isEmpty {
                        Text(lang.t("这个对话还没有消息", jp: "まだメッセージがありません", en: "No messages yet"))
                            .font(.subheadline)
                            .foregroundStyle(palette.inkTertiary)
                            .frame(maxWidth: .infinity)
                            .padding(.top, 40)
                    }
                    ForEach(messages) { message in
                        if message.isHuman {
                            HumanBubble(message: message, palette: palette)
                        } else {
                            AgentTurn(message: message, palette: palette)
                        }
                    }
                    Color.clear.frame(height: 1).id("bottom")
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 40)
            }
            .background(palette.chatCanvas.ignoresSafeArea())
            .onChange(of: messages) { _, _ in
                withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo("bottom", anchor: .bottom) }
            }
            .onAppear { proxy.scrollTo("bottom", anchor: .bottom) }
        }
        .navigationTitle(current.title.isEmpty ? "Agent" : current.title)
        .navigationBarTitleDisplayMode(.inline)
        // Chevron-only back button: the system's "Back" title follows the bundle language, not the app's.
        .toolbarRole(.editor)
        .toolbar {
            if busy {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(role: .destructive) { confirmStop = true } label: {
                        Label(lang.t("停止", jp: "停止", en: "Stop"), systemImage: "stop.circle.fill")
                    }
                    .tint(.red)
                    .accessibilityIdentifier("live-stop")
                }
            }
        }
        .confirmationDialog(lang.t("让它停下？", jp: "停止しますか？", en: "Stop this agent?"), isPresented: $confirmStop, titleVisibility: .visible) {
            Button(lang.t("确认停止", jp: "停止する", en: "Stop now"), role: .destructive) {
                TactileHaptics.notification(.warning)
                workspace.stopLive(conversation.id)
            }
            Button(lang.t("取消", jp: "キャンセル", en: "Cancel"), role: .cancel) {}
        } message: {
            Text(lang.t("电脑上正在进行的这一轮会被中止，和在电脑上按 Esc 一样。", jp: "PC で Esc を押したのと同じく、このターンを中止します。", en: "The current turn on the computer is cancelled, like pressing Esc there."))
        }
        .onAppear { workspace.openLive(conversation.id) }
        .onDisappear { workspace.closeLive(conversation.id) }
    }

    private func placeHeader(palette: AppPalette) -> some View {
        HStack(spacing: 8) {
            Image(systemName: current.place == "computer" ? "desktopcomputer" : current.place == "group" ? "person.3.fill" : "folder.fill")
                .foregroundStyle(palette.accent)
            Text([current.agents.joined(separator: "、"), placeText].filter { !$0.isEmpty }.joined(separator: " · "))
                .font(.footnote)
                .foregroundStyle(palette.inkSecondary)
                .lineLimit(1)
            Spacer()
            if busy {
                HStack(spacing: 5) {
                    ProgressView().controlSize(.mini)
                    Text(lang.t("干活中", jp: "作業中", en: "Working")).font(.caption.weight(.semibold)).foregroundStyle(palette.accent)
                }
            }
        }
        .padding(.vertical, 4)
    }

    private var placeText: String {
        switch current.place {
        case "computer": return lang.t("本计算机", jp: "この PC", en: "This computer")
        case "folder": return [current.folder, current.branch].compactMap { $0 }.joined(separator: " · ")
        default: return ""
        }
    }
}

private struct HumanBubble: View {
    let message: LiveMessage
    let palette: AppPalette

    var body: some View {
        HStack {
            Spacer(minLength: 48)
            VStack(alignment: .trailing, spacing: 4) {
                Text(message.text)
                    .font(.body)
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(palette.userBubble, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                Text(message.date, style: .time)
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(palette.inkTertiary)
            }
        }
    }
}

private struct AgentTurn: View {
    @Environment(\.appLanguage) private var lang
    let message: LiveMessage
    let palette: AppPalette

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Text(message.sender).font(.subheadline.weight(.semibold)).foregroundStyle(palette.ink)
                if message.plan {
                    tag(lang.t("方案", jp: "計画", en: "Plan"), color: palette.warning)
                }
                if message.status == "error" && message.quota == nil {
                    tag(lang.t("出错", jp: "エラー", en: "Error"), color: palette.redline)
                } else if message.status == "stopped" {
                    tag(lang.t("已停止", jp: "停止", en: "Stopped"), color: palette.inkSecondary)
                }
                Spacer()
                Text(message.date, style: .time).font(.caption2.monospacedDigit()).foregroundStyle(palette.inkTertiary)
            }
            if !message.todos.isEmpty { todoCard }
            ForEach(Array(message.subagents.enumerated()), id: \.offset) { _, run in
                HStack(spacing: 6) {
                    Image(systemName: run.status == "running" ? "person.2.wave.2" : "person.2.fill")
                        .font(.caption)
                        .foregroundStyle(run.status == "running" ? palette.accent : palette.inkSecondary)
                    Text(lang.t("子 Agent：", jp: "サブ Agent：", en: "Sub-agent: ") + run.text)
                        .font(.caption)
                        .foregroundStyle(palette.inkSecondary)
                        .lineLimit(1)
                    Spacer()
                    Text(lang.t("\(run.steps) 步", jp: "\(run.steps) 手", en: "\(run.steps) steps")).font(.caption2).foregroundStyle(palette.inkTertiary)
                }
            }
            if !message.tools.isEmpty { toolList }
            if !message.changes.isEmpty { ChangedFilesCard(changes: message.changes, palette: palette) }
            if !message.text.isEmpty {
                MarkdownBubbleContent(text: message.text, palette: palette)
                    .padding(12)
                    .background(palette.agentBubble, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            } else if message.isStreaming {
                TypingDotsBubble(palette: palette)
                    .padding(12)
                    .background(palette.agentBubble, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
            if let quota = message.quota {
                QuotaCountdown(quota: quota, palette: palette)
            }
        }
        .accessibilityIdentifier("live-message-\(message.id)")
    }

    private var todoCard: some View {
        let done = message.todos.filter { $0.status == "completed" }.count
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(lang.t("任务清单", jp: "タスク", en: "To-dos")).font(.caption.weight(.semibold)).foregroundStyle(palette.ink)
                Spacer()
                Text("\(done)/\(message.todos.count)").font(.caption.monospacedDigit()).foregroundStyle(palette.inkSecondary)
            }
            ForEach(Array(message.todos.enumerated()), id: \.offset) { _, todo in
                HStack(alignment: .top, spacing: 7) {
                    Image(systemName: todo.status == "completed" ? "checkmark.circle.fill" : todo.status == "in_progress" ? "circle.dotted" : "circle")
                        .font(.caption)
                        .foregroundStyle(todo.status == "completed" ? palette.online : todo.status == "in_progress" ? palette.accent : palette.inkTertiary)
                    Text(todo.text)
                        .font(.caption)
                        .foregroundStyle(todo.status == "completed" ? palette.inkTertiary : palette.ink)
                        .strikethrough(todo.status == "completed")
                }
            }
        }
        .padding(10)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.hairline, lineWidth: 0.75))
    }

    private var toolList: some View {
        VStack(alignment: .leading, spacing: 5) {
            if message.toolCount > message.tools.count {
                Text(lang.t("共 \(message.toolCount) 步，显示最近 \(message.tools.count) 步", jp: "全 \(message.toolCount) 手のうち直近 \(message.tools.count) 手", en: "\(message.toolCount) steps, latest \(message.tools.count) shown"))
                    .font(.caption2)
                    .foregroundStyle(palette.inkTertiary)
            }
            ForEach(message.tools) { tool in
                HStack(spacing: 6) {
                    toolMark(tool.status)
                    Text(tool.name).font(.caption.weight(.semibold).monospaced()).foregroundStyle(palette.ink)
                    Text(tool.summary).font(.caption.monospaced()).foregroundStyle(palette.inkSecondary).lineLimit(1)
                }
            }
        }
        .padding(10)
        .background(palette.surfaceMuted, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    @ViewBuilder private func toolMark(_ status: String) -> some View {
        switch status {
        case "running": ProgressView().controlSize(.mini)
        case "done": Image(systemName: "checkmark").font(.caption2.bold()).foregroundStyle(palette.online)
        case "approval": Image(systemName: "exclamationmark.shield.fill").font(.caption2).foregroundStyle(palette.redline)
        default: Image(systemName: "xmark").font(.caption2.bold()).foregroundStyle(palette.redline)
        }
    }

    private func tag(_ text: String, color: Color) -> some View {
        Text(text)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(color)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(color.opacity(0.12), in: Capsule())
    }
}

/// Out of quota: counts down to when the turn continues by itself (or the quota resets).
private struct QuotaCountdown: View {
    @Environment(\.appLanguage) private var lang
    let quota: LiveQuota
    let palette: AppPalette

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            HStack(spacing: 6) {
                Image(systemName: "hourglass")
                if let date = quota.resumeDate, date > context.date {
                    Text(quota.autoResumeAt != nil
                         ? lang.t("额度用完 · 自动接着做还有", jp: "使用枠の上限 · 自動で続行まで", en: "Out of quota · continues in")
                         : lang.t("额度用完 · 恢复还有", jp: "使用枠の上限 · 回復まで", en: "Out of quota · resets in"))
                    Text(date, style: .timer).monospacedDigit()
                } else {
                    Text(lang.t("额度用完，停在这里", jp: "使用枠の上限で停止", en: "Stopped: out of quota"))
                }
            }
            .font(.caption)
            .foregroundStyle(palette.warning)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("live-quota")
        }
    }
}

/// The files this turn changed — read only, the phone never edits or undoes anything.
private struct ChangedFilesCard: View {
    @Environment(\.appLanguage) private var lang
    let changes: [LiveChange]
    let palette: AppPalette
    @State private var expanded = false

    private var shown: [LiveChange] { expanded ? changes : Array(changes.prefix(4)) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(systemName: "doc.on.doc").font(.caption).foregroundStyle(palette.accent)
                Text(lang.t("改动的文件", jp: "変更したファイル", en: "Changed files")).font(.caption.weight(.semibold)).foregroundStyle(palette.ink)
                Spacer()
                Text("\(changes.count)").font(.caption.monospacedDigit()).foregroundStyle(palette.inkSecondary)
            }
            ForEach(shown) { change in
                HStack(spacing: 7) {
                    Text(mark(change.op))
                        .font(.caption2.weight(.bold).monospaced())
                        .foregroundStyle(color(change))
                        .frame(width: 14)
                    Text(change.fileName).font(.caption.weight(.medium).monospaced()).foregroundStyle(palette.ink).lineLimit(1)
                    if !change.folder.isEmpty {
                        Text(change.folder).font(.caption2.monospaced()).foregroundStyle(palette.inkTertiary).lineLimit(1).truncationMode(.head)
                    }
                    Spacer(minLength: 0)
                    if change.status == "running" { ProgressView().controlSize(.mini) }
                    else if change.status == "error" { Image(systemName: "xmark").font(.caption2.bold()).foregroundStyle(palette.redline) }
                }
                .accessibilityElement(children: .combine)
            }
            if changes.count > 4 {
                Button {
                    withAnimation(.easeOut(duration: 0.2)) { expanded.toggle() }
                } label: {
                    Text(expanded
                         ? lang.t("收起", jp: "閉じる", en: "Show less")
                         : lang.t("还有 \(changes.count - 4) 个", jp: "ほか \(changes.count - 4) 件", en: "\(changes.count - 4) more"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.accent)
                }
                .buttonStyle(.plain)
            }
            Text(lang.t("只能查看；要撤销请到电脑上。", jp: "閲覧のみ。取り消しは PC で行います。", en: "View only; undo on the computer."))
                .font(.caption2)
                .foregroundStyle(palette.inkTertiary)
        }
        .padding(10)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(palette.hairline, lineWidth: 0.75))
        .accessibilityIdentifier("live-changes")
    }

    private func mark(_ op: String) -> String {
        switch op {
        case "add", "write": return "+"
        case "delete": return "−"
        default: return "~"
        }
    }

    private func color(_ change: LiveChange) -> Color {
        switch change.op {
        case "add", "write": return palette.online
        case "delete": return palette.redline
        default: return palette.warning
        }
    }
}
