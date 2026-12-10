import SwiftUI

private enum ActivityFilter: String, CaseIterable, Identifiable {
    case pending
    case all

    var id: String { rawValue }
    func title(for lang: AppLanguage) -> String {
        switch self {
        case .pending: return lang.t("待处理", jp: "承認待ち", en: "Pending")
        case .all: return lang.t("全部记录", jp: "すべて", en: "All Activity")
        }
    }
    var accessibilityID: String { self == .pending ? "activity-filter-pending" : "activity-filter-all" }
}

/// Activity feed & redline approval gate with localized states and vermilion redline markers.
struct ActivityView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang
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
                        Text(lang.t("活动", jp: "活動", en: "Activity"))
                            .font(.largeTitle.bold())
                            .tracking(-0.4)
                            .foregroundStyle(palette.ink)
                        Text(lang.t("红线审批与桌面端任务轨迹", jp: "安全承認とデスクトップ実行履歴", en: "Redline approvals and desktop activity"))
                            .font(.footnote)
                            .foregroundStyle(palette.inkSecondary)
                    }
                    Spacer()
                    ConnectionStatusPill(connection: workspace.connection)
                }

                LiquidGlassSegmentedControl(
                    options: ActivityFilter.allCases,
                    selection: $filter,
                    title: { $0.title(for: lang) },
                    accessibilityID: { $0.title(for: lang) }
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
        .refreshable { workspace.refresh() }
        .toolbar(.hidden, for: .navigationBar)
        .confirmationDialog(
            lang.t("拒绝此操作？", jp: "この操作を拒否しますか？", en: "Reject This Action?"),
            isPresented: Binding(get: { rejecting != nil }, set: { if !$0 { rejecting = nil } }),
            titleVisibility: .visible
        ) {
            Button(lang.t("确认拒绝", jp: "拒否を確定", en: "Confirm Reject"), role: .destructive) {
                if let item = rejecting { workspace.reject(item) }
                rejecting = nil
            }
            Button(lang.t("取消", jp: "キャンセル", en: "Cancel"), role: .cancel) { rejecting = nil }
        } message: {
            Text(lang.t(
                "拒绝信号会加密发往电脑端并立即拦截该高危动作。",
                jp: "拒否シグナルを暗号化して PC へ送信し、高リスク操作を即時ブロックします。",
                en: "An encrypted rejection is sent to your computer to block this high-risk action immediately."
            ))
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

                Text(workspace.connection == .online
                    ? (filter == .pending
                        ? lang.t("当前无待审批红线", jp: "承認待ちの操作はありません", en: "No Pending Approvals")
                        : lang.t("暂无活动记录", jp: "アクティビティ履歴はありません", en: "No Activity Yet"))
                    : lang.t("等待电脑同步", jp: "PC との同期待機中", en: "Waiting for Desktop Sync"))
                    .font(.headline)
                    .foregroundStyle(palette.ink)

                Text(workspace.connection == .online
                    ? lang.t("桌面端触发需要确认的敏感操作时，会立刻推送到这里。", jp: "デスクトップで確認が必要な操作が発生すると、ここに即時通知されます。", en: "Sensitive desktop actions requiring review will appear here in real time.")
                    : lang.t("连上你的电脑后，这里会实时同步审批和任务状态。", jp: "PC に接続すると、承認やタスク状況がリアルタイムで同期されます。", en: "Connect your computer to sync approvals and task updates in real time."))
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
                        Text(item.title ?? lang.t("任务", jp: "タスク", en: "Task"))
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
                        DisclosureGroup(lang.t("查看操作详情", jp: "詳細を表示", en: "View Details")) {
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
                        decisionBar(item, palette: palette)
                    }
                }
                .padding(16)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: AppMetrics.cardRadius, style: .continuous))
    }

    /// Reject is always here. Approve needs Face ID and a computer that enrolled this phone;
    /// until then the left side says where to approve, or offers to turn Face ID approval on.
    @ViewBuilder
    private func decisionBar(_ item: ActivityItem, palette: AppPalette) -> some View {
        let online = workspace.connection == .online
        let canApprove = workspace.canApproveWithFaceID && item.payload?.phoneApprove != "never"
        HStack(spacing: 10) {
            if canApprove {
                Button {
                    Task { await workspace.approve(item) }
                } label: {
                    Label(lang.t("\(PhoneApprover.biometryName) 批准", jp: "\(PhoneApprover.biometryName) で承認", en: "Approve with \(PhoneApprover.biometryName)"),
                          systemImage: "faceid")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 38)
                        .background(palette.online, in: Capsule())
                }
                .buttonStyle(SpringPressButtonStyle(scale: 0.95))
                .accessibilityIdentifier("approve-faceid")
            } else {
                approveHint(item, palette: palette)
            }
            Spacer(minLength: 6)
            Button {
                rejecting = item
            } label: {
                Label(lang.t("拒绝此操作", jp: "拒否する", en: "Reject"), systemImage: "xmark.shield.fill")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 38)
                    .background(palette.redline, in: Capsule())
            }
            .buttonStyle(SpringPressButtonStyle(scale: 0.95))
        }
        .disabled(!online)
        .opacity(online ? 1 : 0.45)
    }

    @ViewBuilder
    private func approveHint(_ item: ActivityItem, palette: AppPalette) -> some View {
        if workspace.mayEnroll(for: item) {
            switch workspace.enrollment {
            case .waiting:
                Label(lang.t("去电脑上点“允许”", jp: "PC で「許可」を押してください", en: "Click Allow on the computer"), systemImage: "desktopcomputer")
                    .font(.caption)
                    .foregroundStyle(palette.inkSecondary)
            default:
                Button {
                    workspace.requestFaceIDApproval()
                } label: {
                    Text(workspace.enrollment == .rejected
                        ? lang.t("电脑拒绝了，再申请一次", jp: "PC で拒否されました。もう一度申請", en: "Refused on the computer. Ask again")
                        : workspace.enrollment == .failed
                        ? lang.t("没开成，再试一次", jp: "オンにできませんでした。再試行", en: "Couldn't turn it on. Try again")
                        : lang.t("开启 \(PhoneApprover.biometryName) 批准", jp: "\(PhoneApprover.biometryName) 承認をオン", en: "Turn on \(PhoneApprover.biometryName) approval"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.accent)
                        .multilineTextAlignment(.leading)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("enroll-faceid")
            }
        } else {
            Text(lang.t("批准请返回电脑端操作", jp: "承認は PC 側で行ってください", en: "Approve on desktop"))
                .font(.caption)
                .foregroundStyle(palette.inkSecondary)
        }
    }

    private func statusBadge(_ state: String, palette: AppPalette) -> some View {
        let info: (String, Color, Color) = {
            switch state.lowercased() {
            case "pending":
                return (lang.t("待处理", jp: "承認待ち", en: "Pending"), palette.redline, palette.redlineSoft)
            case "approved":
                return (lang.t("已批准", jp: "承認済み", en: "Approved"), palette.online, palette.onlineSoft)
            case "completed":
                return (lang.t("已完成", jp: "完了", en: "Done"), palette.online, palette.onlineSoft)
            case "rejected":
                return (lang.t("已拒绝", jp: "拒否済み", en: "Rejected"), palette.redline, palette.redlineSoft)
            case "failed", "error":
                return (lang.t("失败", jp: "失敗", en: "Failed"), palette.redline, palette.redlineSoft)
            case "cancelled", "stopped":
                return (lang.t("已取消", jp: "キャンセル", en: "Cancelled"), palette.inkSecondary, palette.surfaceMuted)
            case "running":
                return (lang.t("执行中", jp: "実行中", en: "Running"), palette.accent, palette.accentSoft)
            default:
                return (state, palette.inkSecondary, palette.surfaceMuted)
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
            case "LOW": return lang.t("低风险", jp: "低リスク", en: "Low Risk")
            case "MEDIUM": return lang.t("中风险", jp: "中リスク", en: "Medium Risk")
            case "HIGH": return lang.t("高风险", jp: "高リスク", en: "High Risk")
            case "CRITICAL": return lang.t("极高风险", jp: "最高リスク", en: "Critical")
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
