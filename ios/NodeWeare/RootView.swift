import SwiftUI

struct RootView: View {
    @EnvironmentObject var workspace: Workspace
    var body: some View {
        TabView {
            NavigationStack { DevicesView() }
                .tabItem { Label("设备", systemImage: "desktopcomputer") }
            NavigationStack { AgentsView() }
                .id(workspace.selected?.id)
                .tabItem { Label("Agent", systemImage: "bubble.left.and.bubble.right") }
            NavigationStack { ActivityView() }
                .id(workspace.selected?.id)
                .tabItem { Label("活动", systemImage: "list.bullet.rectangle") }
                .badge(workspace.activity.filter { $0.kind == "approval" && $0.state == "pending" }.count)
        }
        .alert("NodeWeare", isPresented: Binding(get: { workspace.error != nil }, set: { if !$0 { workspace.error = nil } })) {
            Button("知道了", role: .cancel) { workspace.error = nil }
        } message: { Text(workspace.error ?? "") }
    }
}

struct ConnectionBadge: View {
    let connection: Workspace.Connection
    var body: some View {
        Label(connection.rawValue, systemImage: connection == .online ? "checkmark.circle.fill" : "circle.dotted")
            .font(.subheadline)
            .foregroundStyle(connection == .online ? Color.green : Color.secondary)
    }
}

struct DevicesView: View {
    @EnvironmentObject var workspace: Workspace
    @State private var adding = false
    @State private var removeCandidate: Pairing?

    var body: some View {
        List {
            if workspace.pairings.isEmpty {
                Section {
                    VStack(alignment: .leading, spacing: 16) {
                        Image(systemName: "desktopcomputer.and.arrow.down").font(.largeTitle).foregroundStyle(.blue)
                        Text("连接你的电脑").font(.title2.bold())
                        Text("在桌面端打开配对二维码，使用本应用扫描。无需账号，也无需打开手机网页。")
                            .foregroundStyle(.secondary)
                        Button { adding = true } label: { Label("添加电脑", systemImage: "qrcode.viewfinder").frame(maxWidth: .infinity, minHeight: 44) }
                            .buttonStyle(.borderedProminent)
                    }.padding(.vertical, 14)
                }
            } else {
                Section("已保存的电脑") {
                    ForEach(workspace.pairings) { pair in
                        Button {
                            if workspace.selected?.id != pair.id { workspace.select(pair) }
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "desktopcomputer").font(.title2).foregroundStyle(.secondary)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(pair.label).font(.headline).foregroundStyle(.primary)
                                    Text(pair.relay.host ?? "").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                if workspace.selected?.id == pair.id { Image(systemName: "checkmark.circle.fill") }
                            }.frame(minHeight: 44)
                        }
                        .swipeActions {
                            Button("移除", role: .destructive) { removeCandidate = pair }
                        }
                    }
                }
                if let pair = workspace.selected {
                    Section("当前连接") {
                        LabeledContent("连接", value: workspace.hostName.isEmpty ? pair.label : workspace.hostName)
                        ConnectionBadge(connection: workspace.connection)
                        LabeledContent("传输", value: pair.relay.scheme == "wss" ? "TLS · E2EE" : "Local · E2EE")
                        LabeledContent("密钥指纹") { Text(pair.fingerprint).font(.caption.monospaced()).textSelection(.enabled) }
                        if let date = workspace.lastSync { LabeledContent("上次同步") { Text(date, style: .relative).foregroundStyle(.secondary) } }
                        Button { workspace.refresh() } label: { Label("重新同步", systemImage: "arrow.clockwise").frame(minHeight: 44) }
                    }
                    Section("安全") {
                        LabeledContent("离席保护", value: workspace.awayMode ? "已开启" : "未开启")
                        if !workspace.awayMode {
                            Button("开启离席保护") { workspace.enableAway() }
                                .disabled(workspace.connection != .online)
                        }
                        Text("关闭离席保护、批准敏感操作和重置所有配对，请在电脑端完成。移除本机记录不会撤销其他设备持有的共享密钥。")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            Section("隐私") {
                Label("配对密钥存于系统钥匙串", systemImage: "lock.shield")
                Text("会话仅保留在本次 App 运行中；导出或分享需手动操作。仅配对你信任的电脑。")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        .navigationTitle("设备")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button { adding = true } label: { Image(systemName: "plus").frame(minWidth: 44, minHeight: 44) }.accessibilityLabel("添加电脑") } }
        .sheet(isPresented: $adding) { PairView() }
        .confirmationDialog("移除已保存配对？", isPresented: Binding(get: { removeCandidate != nil }, set: { if !$0 { removeCandidate = nil } }), titleVisibility: .visible) {
            Button("移除", role: .destructive) { if let pair = removeCandidate { workspace.remove(pair) }; removeCandidate = nil }
            Button("取消", role: .cancel) { removeCandidate = nil }
        } message: { Text("仅清除此 iPhone 保存的配对，电脑上的数据不会删除。") }
    }
}

struct AgentsView: View {
    @EnvironmentObject var workspace: Workspace
    @State private var query = ""
    @State private var activeOnly = false
    private var filtered: [SharedAgent] {
        workspace.agents.filter { agent in
            (!activeOnly || workspace.activeTurns[agent.id] != nil) &&
            (query.isEmpty || [agent.name, agent.provider, agent.model ?? ""].joined(separator: " ").localizedCaseInsensitiveContains(query))
        }
    }
    var body: some View {
        List {
            Section {
                HStack { Text(workspace.hostName.isEmpty ? (workspace.selected?.label ?? "尚未连接电脑") : workspace.hostName); Spacer(); ConnectionBadge(connection: workspace.connection) }
                Toggle("仅显示处理中", isOn: $activeOnly)
            }
            Section("共享 Agent") {
                if filtered.isEmpty {
                    Text(workspace.selected == nil ? "先在设备页添加电脑。" : workspace.connection != .online ? "连接后加载共享列表。" : query.isEmpty ? "当前没有符合条件的共享 Agent。" : "没有匹配结果。")
                        .foregroundStyle(.secondary)
                }
                ForEach(filtered) { agent in
                    NavigationLink {
                        ChatView(agent: agent, roomID: workspace.selected?.id ?? "")
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "bubble.left.fill").font(.title2).foregroundStyle(.blue)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(agent.name).font(.headline)
                                Text(agent.model ?? agent.provider).foregroundStyle(.secondary).font(.subheadline)
                            }
                            Spacer()
                            if workspace.activeTurns[agent.id] != nil { ProgressView().accessibilityLabel("正在回复") }
                        }.frame(minHeight: 44)
                    }
                    .accessibilityIdentifier("agent-\(agent.id)")
                }
            }
            Section { Text("只显示电脑主动共享的纯文本 Agent。本机 CLI 和系统操作留在桌面端。").font(.footnote).foregroundStyle(.secondary) }
        }
        .navigationTitle("Agent")
        .searchable(text: $query, prompt: "搜索 Agent 或模型")
        .refreshable { workspace.refresh() }
    }
}

struct ActivityView: View {
    @EnvironmentObject var workspace: Workspace
    @State private var pendingOnly = true
    @State private var rejecting: ActivityItem?
    var body: some View {
        List {
            Section {
                ConnectionBadge(connection: workspace.connection)
                Picker("筛选", selection: $pendingOnly) {
                    Text("待处理").tag(true)
                    Text("全部记录").tag(false)
                }.pickerStyle(.segmented)
            }
            Section("电脑端活动") {
                let items = workspace.activity.filter { !pendingOnly || ($0.kind == "approval" && $0.state == "pending") }
                if items.isEmpty { Text(workspace.connection == .online ? "没有符合条件的活动。" : "等待电脑同步。").foregroundStyle(.secondary) }
                ForEach(items) { item in
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(item.title ?? "任务").font(.headline)
                            Spacer()
                            Text(item.state).font(.caption).foregroundStyle(.secondary)
                        }
                        if let risk = item.riskLevel { Label(risk, systemImage: "exclamationmark.shield").font(.caption).foregroundStyle(item.state == "pending" ? Color.red : Color.secondary) }
                        if let summary = item.payload?.summary { Text(summary).font(.subheadline) }
                        if let command = item.payload?.command {
                            DisclosureGroup("查看操作详情") { Text(command).font(.caption.monospaced()).textSelection(.enabled).padding(.top, 8) }
                        }
                        if let note = item.decisionNote { Text(note).font(.footnote).foregroundStyle(.secondary) }
                        if item.kind == "approval" && item.state == "pending" {
                            Text("批准需返回电脑操作。").font(.footnote).foregroundStyle(.secondary)
                            Button("拒绝此操作", role: .destructive) { rejecting = item }
                                .disabled(workspace.connection != .online).buttonStyle(.bordered)
                        }
                    }.padding(.vertical, 6)
                }
            }
        }
        .navigationTitle("活动")
        .refreshable { workspace.refresh() }
        .confirmationDialog("拒绝此操作？", isPresented: Binding(get: { rejecting != nil }, set: { if !$0 { rejecting = nil } }), titleVisibility: .visible) {
            Button("确认拒绝", role: .destructive) { if let item = rejecting { workspace.reject(item) }; rejecting = nil }
            Button("取消", role: .cancel) { rejecting = nil }
        } message: { Text("等待电脑确认更新后的状态。") }
    }
}
