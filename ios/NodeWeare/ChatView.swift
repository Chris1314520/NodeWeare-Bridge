import SwiftUI

struct ChatView: View {
    @EnvironmentObject var workspace: Workspace
    let agent: SharedAgent
    let roomID: String
    @State private var draft = ""
    @State private var search = ""
    @State private var clearing = false
    @FocusState private var focused: Bool
    private var current: Bool { workspace.selected?.id == roomID }
    private var lines: [ChatLine] { current ? workspace.threads[agent.id] ?? [] : [] }
    private var busy: Bool { current && workspace.activeTurns[agent.id] != nil }
    private var canSend: Bool { current && workspace.connection == .online && workspace.agents.contains(where: { $0.id == agent.id }) }
    private var export: String { lines.map { ($0.isUser ? "You" : agent.name) + ":\n" + $0.text }.joined(separator: "\n\n") }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 20) {
                    if lines.isEmpty {
                        ContentUnavailableView("开始对话", systemImage: "bubble.left.and.bubble.right", description: Text(canSend ? "输入消息，回复将在这里实时显示。" : "连接电脑后开始。"))
                            .padding(.top, 36)
                    }
                    ForEach(lines.filter { search.isEmpty || $0.text.localizedCaseInsensitiveContains(search) }) { line in
                        VStack(alignment: .leading, spacing: 7) {
                            HStack {
                                Text(line.isUser ? "你" : agent.name).font(.subheadline.weight(.semibold))
                                Spacer()
                                Text(line.date, style: .time).font(.caption).foregroundStyle(.secondary)
                            }
                            if line.text.isEmpty && line.status == "streaming" { ProgressView() }
                            else { Text(line.text).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading) }
                            if line.status != "done" {
                                Text(status(line.status)).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        .padding(14)
                        .background(line.isUser ? Color(uiColor: .secondarySystemGroupedBackground) : Color(uiColor: .systemBackground), in: RoundedRectangle(cornerRadius: 14))
                        .id(line.id)
                    }
                    Color.clear.frame(height: 1).id("bottom")
                }.padding(16)
            }
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        ShareLink(item: export) { Label("分享会话文本", systemImage: "square.and.arrow.up") }.disabled(lines.isEmpty)
                        Button { proxy.scrollTo("bottom", anchor: .bottom) } label: { Label("最新消息", systemImage: "arrow.down") }
                        Button(role: .destructive, action: { clearing = true }) { Label("清空本次会话", systemImage: "trash") }.disabled(busy || lines.isEmpty)
                    } label: { Image(systemName: "ellipsis.circle").frame(minWidth: 44, minHeight: 44).accessibilityLabel("会话操作") }
                }
            }
            .onChange(of: lines.count) { _, _ in if search.isEmpty { proxy.scrollTo("bottom", anchor: .bottom) } }
            .onChange(of: lines.last?.text.count) { _, _ in if search.isEmpty { proxy.scrollTo("bottom", anchor: .bottom) } }
        }
        .navigationTitle(agent.name)
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "搜索本次对话")
        .safeAreaInset(edge: .bottom) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    TextField("输入消息", text: $draft, axis: .vertical)
                        .accessibilityIdentifier("chat-input")
                        .textFieldStyle(.roundedBorder).lineLimit(1...6).focused($focused)
                        .disabled(!current)
                    if busy {
                        Button { workspace.stop(agent) } label: { Image(systemName: "stop.circle.fill").font(.title).frame(minWidth: 44, minHeight: 44) }
                            .disabled(!canSend).accessibilityLabel("停止回复")
                    } else {
                        Button { if workspace.chat(draft, with: agent) { draft = ""; focused = false } } label: { Image(systemName: "arrow.up.circle.fill").font(.title).frame(minWidth: 44, minHeight: 44) }
                            .disabled(!canSend || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || draft.utf8.count > 8000)
                            .accessibilityLabel("发送")
                    }
                }
                HStack(spacing: 8) {
                    if !canSend { Text("电脑未连接或 Agent 已取消共享").foregroundStyle(.secondary).lineLimit(1) }
                    else { Text("共享文本会话").foregroundStyle(.secondary).lineLimit(1) }
                    Spacer(minLength: 4)
                    Text("\(draft.utf8.count)/8000 B").monospacedDigit().fixedSize().foregroundStyle(draft.utf8.count > 8000 ? Color.red : Color.secondary)
                }.font(.caption)
            }.padding(.horizontal, 16).padding(.vertical, 10).background(.bar)
        }
        .confirmationDialog("清空本次会话？", isPresented: $clearing) {
            Button("清空", role: .destructive) { workspace.clearThread(agent) }
            Button("取消", role: .cancel) {}
        } message: { Text("只清除 iPhone 当前运行中的聊天记录。") }
    }

    private func status(_ value: String) -> String {
        switch value {
        case "streaming": return "正在回复"
        case "stopping": return "等待电脑确认停止"
        case "stopped": return "已停止"
        case "error": return "回复失败"
        case "interrupted": return "连接中断，结果未确认"
        default: return value
        }
    }
}
