import WidgetKit
import SwiftUI
import ActivityKit

@main
struct NodeWeareWidgets: WidgetBundle {
    var body: some Widget {
        AgentStatusWidget()
        AgentLiveActivity()
    }
}

// MARK: Home-screen / Lock Screen widget

struct AgentEntry: TimelineEntry {
    let date: Date
    let snapshot: AgentSnapshot
}

struct AgentProvider: TimelineProvider {
    func placeholder(in context: Context) -> AgentEntry {
        var sample = AgentSnapshot()
        sample.computers["demo"] = .init(name: "Studio-PC", busy: 2, pending: 1, latest: "Fix the login page", updatedAt: .now)
        return AgentEntry(date: .now, snapshot: sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (AgentEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : AgentEntry(date: .now, snapshot: .load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<AgentEntry>) -> Void) {
        // The app reloads the widget whenever it learns something new; this is only a fallback refresh.
        let entry = AgentEntry(date: .now, snapshot: .load())
        completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(30 * 60))))
    }
}

struct AgentStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NodeWeareAgentStatus", provider: AgentProvider()) { entry in
            AgentStatusView(entry: entry)
                .containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("NodeWeare")
        .description("Agents working and actions waiting for you.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular])
    }
}

struct AgentStatusView: View {
    @Environment(\.widgetFamily) private var family
    let entry: AgentEntry

    private var s: AgentSnapshot { entry.snapshot }
    private let accent = Color(red: 0.106, green: 0.306, blue: 0.847)

    var body: some View {
        switch family {
        case .accessoryCircular:
            Gauge(value: Double(min(s.busy, 9)), in: 0...9) {
                Image(systemName: "bubble.left.and.bubble.right")
            } currentValueLabel: {
                Text("\(s.busy)")
            }
            .gaugeStyle(.accessoryCircularCapacity)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(s.t("\(s.busy) 个 Agent 在干活", jp: "\(s.busy) 件の Agent が作業中", en: "\(s.busy) agents working")).font(.headline)
                if s.pending > 0 {
                    Text(s.t("\(s.pending) 件等你确认", jp: "\(s.pending) 件が確認待ち", en: "\(s.pending) waiting for you"))
                }
                if let latest = s.newest?.latest, !latest.isEmpty {
                    Text(latest).foregroundStyle(.secondary).lineLimit(1)
                }
            }
        default:
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: "bubble.left.and.bubble.right.fill").foregroundStyle(accent)
                    Text("NodeWeare").font(.caption.weight(.semibold))
                    Spacer()
                }
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text("\(s.busy)").font(.system(size: 34, weight: .bold, design: .rounded)).foregroundStyle(s.busy > 0 ? accent : .secondary)
                    Text(s.t("在干活", jp: "作業中", en: "working")).font(.caption).foregroundStyle(.secondary)
                }
                if s.pending > 0 {
                    Label(s.t("\(s.pending) 件等你确认", jp: "\(s.pending) 件が確認待ち", en: "\(s.pending) waiting"), systemImage: "exclamationmark.shield.fill")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.red)
                }
                Spacer(minLength: 0)
                if let newest = s.newest {
                    Text(family == .systemMedium && !newest.latest.isEmpty ? "\(newest.name) · \(newest.latest)" : newest.name)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Text(newest.updatedAt, style: .relative).font(.caption2).foregroundStyle(.tertiary)
                } else {
                    Text(s.t("打开 App 配对电脑", jp: "アプリで PC とペアリング", en: "Open the app to pair")).font(.caption2).foregroundStyle(.secondary)
                }
            }
        }
    }
}

// MARK: Live Activity (Lock Screen + Dynamic Island)

struct AgentLiveActivity: Widget {
    private let accent = Color(red: 0.106, green: 0.306, blue: 0.847)

    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AgentActivityAttributes.self) { context in
            lockScreen(context)
                .padding(16)
                .activityBackgroundTint(Color(.systemBackground).opacity(0.85))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("\(context.state.busy)", systemImage: "bubble.left.and.bubble.right.fill")
                        .foregroundStyle(accent)
                        .font(.headline)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.attributes.computer).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(context.state.title).font(.subheadline.weight(.semibold)).lineLimit(1)
                        if context.state.total > 0 {
                            ProgressView(value: Double(context.state.done), total: Double(context.state.total)).tint(accent)
                        }
                        if !context.state.detail.isEmpty {
                            Text(context.state.detail).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                }
            } compactLeading: {
                Image(systemName: "bubble.left.and.bubble.right.fill").foregroundStyle(accent)
            } compactTrailing: {
                Text(context.state.total > 0 ? "\(context.state.done)/\(context.state.total)" : "\(context.state.busy)")
                    .font(.caption.monospacedDigit())
            } minimal: {
                Text("\(context.state.busy)").foregroundStyle(accent)
            }
        }
    }

    private func lockScreen(_ context: ActivityViewContext<AgentActivityAttributes>) -> some View {
        let lang = AgentSnapshot(computers: [:], language: context.attributes.language)
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: "bubble.left.and.bubble.right.fill").foregroundStyle(accent)
                Text(lang.t("\(context.state.busy) 个 Agent 在干活", jp: "\(context.state.busy) 件の Agent が作業中", en: "\(context.state.busy) agents working"))
                    .font(.subheadline.weight(.semibold))
                Spacer()
                Text(context.attributes.computer).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Text(context.state.title).font(.headline).lineLimit(1)
            if context.state.total > 0 {
                ProgressView(value: Double(context.state.done), total: Double(context.state.total)) {
                    Text(lang.t("任务清单 \(context.state.done)/\(context.state.total)", jp: "タスク \(context.state.done)/\(context.state.total)", en: "To-dos \(context.state.done)/\(context.state.total)"))
                        .font(.caption)
                }
                .tint(accent)
            }
            if !context.state.detail.isEmpty {
                Text(context.state.detail).font(.caption).foregroundStyle(.secondary).lineLimit(2)
            }
            HStack(spacing: 4) {
                Text(lang.t("更新于", jp: "更新", en: "Updated"))
                Text(context.state.updatedAt, style: .relative)
            }
            .font(.caption2)
            .foregroundStyle(.tertiary)
        }
    }
}
