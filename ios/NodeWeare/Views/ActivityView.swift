import SwiftUI

private enum ActivityFilter: String, CaseIterable, Identifiable {
    case pending
    case all

    var id: String { rawValue }
    var title: String { self == .pending ? "待处理" : "全部记录" }
    var accessibilityID: String { self == .pending ? "activity-filter-pending" : "activity-filter-all" }
}

/// Activity feed & redline approval gate with localized Chinese states and vermilion redline markers.
struct ActivityView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @State private var filter: ActivityFilter = .pending
    @State private var rejecting: ActivityItem?

    private var filteredItems: [ActivityItem] {
        workspace.activity.filter { item in
            filter == .all || (item.kind == "approval" && item.state == "pending")
        }
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        ScrollView {
            VStack(spacing: 14) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("活动")
                            .font(.largeTitle.bold())
                            .tracking(-0.4)
                            .foregroundStyle(palette.ink)
                        Text("红线审批与桌面端任务轨迹")
                            .font(.footnote)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer()
                    ConnectionStatusPill(connection: workspace.connection)
                }

                LiquidGlassSegmentedControl(
                    options: ActivityFilter.allCases,
                    selection: $filter,
                    title: { $0.title },
                    accessibilityID: { $0.title }
                )

                if filteredItems.isEmpty {
                    emptyCard(palette: palette)
                } else {
                    ForEach(filteredItems) { item in
                        activityCard(item: item, palette: palette)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, AppMetrics.tabBarBottomClearance)
        }
        .trackVerticalScrollDepth()
        .background(palette.canvas.ignoresSafeArea())
        .refreshable { workspace.refresh() }
        .toolbar(.hidden, for: .navigationBar)
        .confirmationDialog(
            "拒绝此操作？",
            isPresented: Binding(get: { rejecting != nil }, set: { if !$0 { rejecting = nil } }),
            titleVisibility: .visible
        ) {
            Button("确认拒绝", role: .destructive) {
                if let item = rejecting { workspace.reject(item) }
                rejecting = nil
            }
            Button("取消", role: .cancel) { rejecting = nil }
        } message: {
            Text("拒绝信号会加密发往电脑端并立即拦截该高危动作。")
        }
    }

    private func emptyCard(palette: AppPalette) -> some View {
        ElevatedCard(padding: 26) {
            VStack(spacing: 12) {
                Image(systemName: filter == .pending ? "checkmark.shield.fill" : "clock.arrow.circlepath")
                    .font(.system(size: 34))
                    .foregroundStyle(filter == .pending ? palette.online : palette.accent)
                    .padding(14)
                    .background((filter == .pending ? palette.onlineSoft : palette.accentSoft), in: Circle())

                Text(workspace.connection == .online ? (filter == .pending ? "当前无待审批红线" : "暂无活动记录") : "等待电脑同步")
                    .font(.headline)
                    .foregroundStyle(palette.ink)

                Text(workspace.connection == .online ? "桌面端触发需要确认的敏感操作时，会立刻推送到这里。" : "连上你的电脑后，这里会实时同步审批和任务状态。")
                    .font(.subheadline)
                    .foregroundStyle(palette.inkSecondary)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
        }
    }

    private func activityCard(item: ActivityItem, palette: AppPalette) -> some View {
        let isPendingApproval = item.kind == "approval" && item.state == "pending"

        return ElevatedCard(padding: 0) {
            HStack(spacing: 0) {
                if isPendingApproval {
                    Rectangle()
                        .fill(palette.redline)
                        .frame(width: 4)
                }

                VStack(alignment: .leading, spacing: 11) {
                    HStack(alignment: .top, spacing: 8) {
                        Text(item.title ?? "任务")
                            .font(.headline)
                            .foregroundStyle(palette.ink)
                        Spacer()
                        statusBadge(item.state, palette: palette)
                    }

                    HStack(spacing: 8) {
                        if let risk = item.riskLevel {
                            riskBadge(risk, isPending: isPendingApproval, palette: palette)
                        }
                        if let agentName = item.payload?.agentName, !agentName.isEmpty {
                            Label(agentName, systemImage: "cpu")
                                .font(.caption)
                                .foregroundStyle(palette.inkSecondary)
                        }
                    }

                    if let summary = item.payload?.summary, !summary.isEmpty {
                        Text(summary)
                            .font(.subheadline)
                            .foregroundStyle(palette.inkSecondary)
                    }

                    if let command = item.payload?.command, !command.isEmpty {
                        DisclosureGroup("查看操作详情") {
                            Text(command)
                                .font(.caption.monospaced())
                                .foregroundStyle(palette.ink)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(10)
                                .background(palette.surfaceMuted, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                                .padding(.top, 6)
                        }
                        .font(.footnote.weight(.medium))
                        .tint(palette.accent)
                    }

                    if let note = item.decisionNote, !note.isEmpty {
                        Text(note)
                            .font(.footnote)
                            .foregroundStyle(palette.inkSecondary)
                    }

                    if isPendingApproval {
                        Divider().overlay(palette.hairline)
                        HStack(spacing: 10) {
                            Text("批准请返回电脑端操作")
                                .font(.caption)
                                .foregroundStyle(palette.inkSecondary)
                            Spacer()
                            Button {
                                rejecting = item
                            } label: {
                                Label("拒绝此操作", systemImage: "xmark.shield.fill")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 14)
                                    .frame(minHeight: 38)
                                    .background(palette.redline, in: Capsule())
                            }
                            .buttonStyle(SpringPressButtonStyle(scale: 0.95))
                            .disabled(workspace.connection != .online)
                            .opacity(workspace.connection == .online ? 1 : 0.45)
                        }
                    }
                }
                .padding(16)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: AppMetrics.cardRadius, style: .continuous))
    }

    private func statusBadge(_ state: String, palette: AppPalette) -> some View {
        let info: (String, Color, Color) = {
            switch state.lowercased() {
            case "pending": return ("待处理", palette.redline, palette.redlineSoft)
            case "completed", "approved": return (state.lowercased() == "approved" ? "已批准" : "已完成", palette.online, palette.onlineSoft)
            case "rejected": return ("已拒绝", palette.redline, palette.redlineSoft)
            case "failed", "error": return ("失败", palette.redline, palette.redlineSoft)
            case "cancelled", "stopped": return ("已取消", palette.inkSecondary, palette.surfaceMuted)
            case "running": return ("执行中", palette.accent, palette.accentSoft)
            default: return (state, palette.inkSecondary, palette.surfaceMuted)
            }
        }()

        return Text(info.0)
            .font(.caption.weight(.semibold))
            .foregroundStyle(info.1)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(info.2, in: Capsule())
    }

    private func riskBadge(_ risk: String, isPending: Bool, palette: AppPalette) -> some View {
        let upper = risk.uppercased()
        let label: String = {
            switch upper {
            case "LOW": return "低风险"
            case "MEDIUM": return "中风险"
            case "HIGH": return "高风险"
            case "CRITICAL": return "极高风险"
            default: return risk
            }
        }()
        let tint: Color = (isPending || upper == "HIGH" || upper == "CRITICAL") ? palette.redline : (upper == "MEDIUM" ? palette.warning : palette.inkSecondary)

        return Label(label, systemImage: "exclamationmark.shield")
            .font(.caption.weight(.medium))
            .foregroundStyle(tint)
            .padding(.horizontal, 8)
            .padding(.vertical, 3.5)
            .background(tint.opacity(palette.isDark ? 0.18 : 0.10), in: Capsule())
    }
}
