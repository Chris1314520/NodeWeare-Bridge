import Foundation

/// One conversation in the "All computers" list, tagged with the computer it runs on.
struct FleetRow: Identifiable, Hashable {
    let pairingID: String
    let computer: String
    let conversation: LiveConversation
    var id: String { pairingID + "/" + conversation.id }
}

/// The conversations of every paired computer other than the active one, refreshed while the
/// "All computers" list is on screen. The active computer's rows come live from `Workspace`.
@MainActor
final class LiveFleet: ObservableObject {
    enum State: Equatable { case loading, ready, offline, disabled }

    @Published private(set) var rows: [String: [LiveConversation]] = [:]
    @Published private(set) var states: [String: State] = [:]

    private var loop: Task<Void, Never>?

    /// Starts (or restarts) polling the given computers every 20 s until `stop()`.
    func watch(_ pairings: [Pairing]) {
        loop?.cancel()
        let ids = Set(pairings.map(\.id))
        rows = rows.filter { ids.contains($0.key) }
        states = states.filter { ids.contains($0.key) }
        guard !pairings.isEmpty else { return }
        loop = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refresh(pairings)
                try? await Task.sleep(for: .seconds(20))
            }
        }
    }

    func stop() {
        loop?.cancel(); loop = nil
    }

    func refresh(_ pairings: [Pairing]) async {
        for pairing in pairings where states[pairing.id] == nil { states[pairing.id] = .loading }
        await withTaskGroup(of: (String, HostPeek.Result?).self) { group in
            for pairing in pairings {
                group.addTask { (pairing.id, try? await HostPeek.look(at: pairing)) }
            }
            for await (id, result) in group {
                guard !Task.isCancelled else { return }
                if let result {
                    rows[id] = result.conversations
                    states[id] = result.liveDisabled ? .disabled : .ready
                } else {
                    states[id] = .offline
                }
            }
        }
    }
}
