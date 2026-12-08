import Foundation

/// One conversation on the paired computer, as the live view lists it (host: src/host/live-feed.mjs).
struct LiveConversation: Codable, Identifiable, Hashable {
    let id: String
    let title: String
    let kind: String
    let agents: [String]
    /// "computer" (this computer), "folder" (a project folder), "group", or "chat" (older chats).
    let place: String
    let folder: String?
    let branch: String?
    var busy: Bool
    let updatedAt: Double
    let preview: String

    enum CodingKeys: String, CodingKey {
        case id, title, kind, agents, folder, branch, busy, updatedAt, preview
        case place = "where"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        kind = (try? c.decode(String.self, forKey: .kind)) ?? "task"
        agents = (try? c.decode([String].self, forKey: .agents)) ?? []
        place = (try? c.decode(String.self, forKey: .place)) ?? "chat"
        folder = try? c.decode(String.self, forKey: .folder)
        branch = try? c.decode(String.self, forKey: .branch)
        busy = (try? c.decode(Bool.self, forKey: .busy)) ?? false
        updatedAt = (try? c.decode(Double.self, forKey: .updatedAt)) ?? 0
        preview = (try? c.decode(String.self, forKey: .preview)) ?? ""
    }

    var updatedDate: Date { Date(timeIntervalSince1970: updatedAt / 1000) }
}

struct LiveTool: Codable, Hashable, Identifiable {
    let id: String
    let name: String
    let summary: String
    let status: String
}

struct LiveTodo: Codable, Hashable {
    let text: String
    let status: String
}

struct LiveSubagent: Codable, Hashable {
    let text: String
    let status: String
    let steps: Int
}

struct LiveQuota: Codable, Hashable {
    let resetsAt: Double?
    let autoResumeAt: Double?
}

/// One message of a watched conversation: text tail, tool steps, to-dos, sub-agents, quota stop.
struct LiveMessage: Codable, Identifiable, Hashable {
    let id: String
    let sender: String
    let senderType: String
    let status: String
    let at: Double
    let text: String
    let tools: [LiveTool]
    let toolCount: Int
    let todos: [LiveTodo]
    let subagents: [LiveSubagent]
    let plan: Bool
    let quota: LiveQuota?
    let attachments: Int

    enum CodingKeys: String, CodingKey {
        case id, sender, senderType, status, at, text, tools, toolCount, todos, subagents, plan, quota, attachments
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        sender = (try? c.decode(String.self, forKey: .sender)) ?? ""
        senderType = (try? c.decode(String.self, forKey: .senderType)) ?? "agent"
        status = (try? c.decode(String.self, forKey: .status)) ?? "done"
        at = (try? c.decode(Double.self, forKey: .at)) ?? 0
        text = (try? c.decode(String.self, forKey: .text)) ?? ""
        tools = (try? c.decode([LiveTool].self, forKey: .tools)) ?? []
        toolCount = (try? c.decode(Int.self, forKey: .toolCount)) ?? 0
        todos = (try? c.decode([LiveTodo].self, forKey: .todos)) ?? []
        subagents = (try? c.decode([LiveSubagent].self, forKey: .subagents)) ?? []
        plan = (try? c.decode(Bool.self, forKey: .plan)) ?? false
        quota = try? c.decode(LiveQuota.self, forKey: .quota)
        attachments = (try? c.decode(Int.self, forKey: .attachments)) ?? 0
    }

    var isHuman: Bool { senderType == "human" }
    var isStreaming: Bool { status == "streaming" }
    var date: Date { Date(timeIntervalSince1970: at / 1000) }
}
