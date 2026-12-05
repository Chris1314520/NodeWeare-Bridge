import SwiftUI

private enum AgentFilterMode: String, CaseIterable, Identifiable {
    case all
    case active

    var id: String { rawValue }
    var title: String { self == .all ? "全部会话" : "回复中" }
}

/// QQ / WeChat style Agent chat conversation list.
struct AgentsView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Binding var path: [SharedAgent]
    let onGoToDevices: () -> Void

    @State private var query = ""
    @State private var filterMode: AgentFilterMode = .all

    private var filtered: [SharedAgent] {
        workspace.agents.filter { agent in
            let matchesState = filterMode == .all || workspace.activeTurns[agent.id] != nil
            let lastText = workspace.threads[agent.id]?.last?.text ?? ""
            let matchesQuery = query.isEmpty || [agent.name, agent.provider, agent.model ?? "", lastText]
                .joined(separator: " ")
                .localizedCaseInsensitiveContains(query)
            return matchesState && matchesQuery
        }
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        ScrollView {
            VStack(spacing: 14) {
                headerBar(palette: palette)
                searchBar(palette: palette)

                if !workspace.agents.isEmpty {
                    LiquidGlassSegmentedControl(
                        options: AgentFilterMode.allCases,
                        selection: $filterMode,
                        title: { $0.title }
                    )
                }

                if filtered.isEmpty {
                    emptyStateCard(palette: palette)
                } else {
                    chatListCard(palette: palette)
                }

                Text("仅展示电脑端主动共享的纯文本 Agent，本机命令行与文件系统仍由桌面端红线保护。")
                    .font(.caption)
                    .foregroundStyle(palette.inkTertiary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 6)
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, AppMetrics.tabBarBottomClearance)
        }
        .trackVerticalScrollDepth()
        .background(palette.canvas.ignoresSafeArea())
        .scrollDismissesKeyboard(.interactively)
        .refreshable { workspace.refresh() }
        .toolbar(.hidden, for: .navigationBar)
    }

    private func headerBar(palette: AppPalette) -> some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 8) {
                    Text("Agent")
                        .font(.largeTitle.bold())
                        .tracking(-0.4)
                        .foregroundStyle(palette.ink)
                    if !workspace.agents.isEmpty {
                        Text("\(workspace.agents.count)")
                            .font(.caption.bold().monospacedDigit())
                            .foregroundStyle(palette.accent)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(palette.accentSoft, in: Capsule())
                    }
                }
                Text(workspace.hostName.isEmpty ? (workspace.selected?.label ?? "尚未连接电脑") : workspace.hostName)
                    .font(.footnote)
                    .foregroundStyle(palette.inkSecondary)
                    .lineLimit(1)
            }
            Spacer()
            ConnectionStatusPill(connection: workspace.connection)
        }
    }

    private func searchBar(palette: AppPalette) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(.subheadline)
                .foregroundStyle(palette.inkTertiary)
            TextField("搜索 Agent、模型或聊天内容", text: $query)
                .font(.subheadline)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            if !query.isEmpty {
                Button {
                    withAnimation(.easeOut(duration: 0.16)) { query = "" }
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.subheadline)
                        .foregroundStyle(palette.inkTertiary)
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.88))
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 42)
        .background(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(palette.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(palette.hairline, lineWidth: 0.75)
                )
        )
    }

    private func chatListCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 0, cornerRadius: 22) {
            VStack(spacing: 0) {
                ForEach(Array(filtered.enumerated()), id: \.element.id) { index, agent in
                    let thread = workspace.threads[agent.id] ?? []
                    let lastLine = thread.last
                    let isStreaming = workspace.activeTurns[agent.id] != nil

                    Button {
                        path.append(agent)
                    } label: {
                        HStack(spacing: 13) {
                            AgentAvatarView(
                                name: agent.name,
                                provider: agent.provider,
                                isOnline: workspace.connection == .online,
                                isStreaming: isStreaming,
                                size: 50
                            )

                            VStack(alignment: .leading, spacing: 5) {
                                HStack(alignment: .firstTextBaseline, spacing: 6) {
                                    Text(agent.name)
                                        .font(.headline)
                                        .foregroundStyle(palette.ink)
                                        .lineLimit(1)

                                    Text(providerLabel(agent.provider))
                                        .font(.system(size: 10, weight: .semibold))
                                        .foregroundStyle(palette.accent)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(palette.accentSoft, in: Capsule())

                                    Spacer(minLength: 6)

                                    if let date = lastLine?.date {
                                        Text(date, style: .time)
                                            .font(.caption.monospacedDigit())
                                            .foregroundStyle(palette.inkTertiary)
                                    } else {
                                        Text("在线")
                                            .font(.caption)
                                            .foregroundStyle(palette.online)
                                    }
                                }

                                HStack(alignment: .center, spacing: 8) {
                                    if isStreaming {
                                        Text("正在输入回复...")
                                            .font(.subheadline)
                                            .foregroundStyle(palette.accent)
                                            .lineLimit(1)
                                    } else if let preview = lastLine?.text, !preview.isEmpty {
                                        Text((lastLine?.isUser == true ? "你: " : "") + preview.replacingOccurrences(of: "\n", with: " "))
                                            .font(.subheadline)
                                            .foregroundStyle(palette.inkSecondary)
                                            .lineLimit(1)
                                    } else {
                                        Text("点击开始加密聊天 · \(agent.model ?? agent.provider)")
                                            .font(.subheadline)
                                            .foregroundStyle(palette.inkSecondary)
                                            .lineLimit(1)
                                    }

                                    Spacer(minLength: 6)

                                    if isStreaming {
                                        ProgressView()
                                            .controlSize(.small)
                                            .accessibilityLabel("正在回复")
                                    } else if !thread.isEmpty {
                                        Text("\(thread.count)")
                                            .font(.caption2.bold().monospacedDigit())
                                            .foregroundStyle(palette.inkSecondary)
                                            .padding(.horizontal, 7)
                                            .padding(.vertical, 2.5)
                                            .background(palette.surfaceMuted, in: Capsule())
                                    } else {
                                        Image(systemName: "chevron.right")
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(palette.inkTertiary)
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 13)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.98))
                    .accessibilityIdentifier("agent-\(agent.id)")

                    if index < filtered.count - 1 {
                        Divider()
                            .overlay(palette.hairline)
                            .padding(.leading, 79)
                    }
                }
            }
        }
    }

    private func emptyStateCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 24) {
            VStack(spacing: 14) {
                Image(systemName: workspace.selected == nil ? "bubble.left.and.bubble.right" : "antenna.radiowaves.left.and.right")
                    .font(.system(size: 36))
                    .foregroundStyle(palette.accent)
                    .padding(14)
                    .background(palette.accentSoft, in: Circle())

                Text(emptyHeadline)
                    .font(.headline)
                    .foregroundStyle(palette.ink)

                Text(emptySubtitle)
                    .font(.subheadline)
                    .foregroundStyle(palette.inkSecondary)
                    .multilineTextAlignment(.center)

                if workspace.selected == nil {
                    Button {
                        onGoToDevices()
                    } label: {
                        Label("前往设备页添加电脑", systemImage: "desktopcomputer")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 20)
                            .frame(minHeight: 44)
                            .background(palette.accent, in: Capsule())
                    }
                    .buttonStyle(SpringPressButtonStyle(scale: 0.96))
                }
            }
            .frame(maxWidth: .infinity)
        }
    }

    private var emptyHeadline: String {
        if workspace.selected == nil { return "还没有可聊天的 Agent" }
        if workspace.connection != .online { return "等待桌面端上线" }
        if !query.isEmpty { return "没有找到匹配的会话" }
        return filterMode == .active ? "暂无正在回复的 Agent" : "桌面端尚未共享 Agent"
    }

    private var emptySubtitle: String {
        if workspace.selected == nil { return "先在「设备」页扫码配对你的电脑，共享的 Agent 会自动出现在这里。" }
        if workspace.connection != .online { return "正在尝试恢复端到端加密通道，也可以下拉刷新重连。" }
        if !query.isEmpty { return "试试换一个关键词搜索 Agent 名称或模型。" }
        return "在电脑端开启共享开关后，这里会立刻同步出现。"
    }

    private func providerLabel(_ provider: String) -> String {
        switch provider {
        case "ollama": return "Ollama"
        case "openai-compat": return "API"
        case "simulator": return "Demo"
        default: return provider
        }
    }
}
