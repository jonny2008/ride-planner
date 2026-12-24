import CryptoKit
import Foundation
import Network

/// Locks what this iPhone and the linked computer say to each other. The layout matches server/seal.js: nonce, text, tag.
enum Lock {
    static func seal(_ text: String, key: String, about: String) -> String? {
        guard let key = Data(base64Encoded: key), key.count == 32 else { return nil }
        return try? AES.GCM.seal(Data(text.utf8), using: SymmetricKey(data: key), authenticating: Data(about.utf8)).combined?.base64EncodedString()
    }
    static func open(_ sealed: String, key: String, about: String) -> String? {
        guard let key = Data(base64Encoded: key), key.count == 32, let data = Data(base64Encoded: sealed), let box = try? AES.GCM.SealedBox(combined: data),
              let text = try? AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: Data(about.utf8)) else { return nil }
        return String(decoding: text, as: UTF8.self)
    }
}

/// Sends one line to the linked computer over the local network and waits for one line back.
/// The computer can have several addresses, so all are tried and the first to connect gets the message.
/// It uses Network rather than URLSession, because iOS 17 and later refuse plain connections to addresses there. The line is already locked.
/// Everything happens on the queue it is given.
final class WireCall: @unchecked Sendable {
    private struct Request: Decodable { let hosts: [String]; let port: UInt16; let text: String; let wait: Double }

    private let line: Data
    private var connections: [NWConnection] = []
    private var chosen: NWConnection?
    private var heard = Data()
    private var done: ((String?) -> Void)?

    /// Answers nil when the computer couldn’t be reached, and an empty line when it didn’t know this iPhone.
    static func start(_ json: String, on queue: DispatchQueue, done: @escaping (String?) -> Void) {
        guard let ask = try? JSONDecoder().decode(Request.self, from: Data(json.utf8)), let port = NWEndpoint.Port(rawValue: ask.port), !ask.hosts.isEmpty else { return done(nil) }
        WireCall(ask.text, done).run(ask.hosts, port, ask.wait / 1000, queue)
    }
    private init(_ text: String, _ done: @escaping (String?) -> Void) { line = Data((text + "\n").utf8); self.done = done }

    private func run(_ hosts: [String], _ port: NWEndpoint.Port, _ wait: Double, _ queue: DispatchQueue) {
        // While iOS is asking about the local network a connection waits, and carries on once the rider allows it.
        let local = NWParameters.tcp; local.prohibitedInterfaceTypes = [.cellular] // never over mobile data
        for host in hosts {
            let connection = NWConnection(host: NWEndpoint.Host(host), port: port, using: local)
            connections.append(connection)
            connection.stateUpdateHandler = { [self] state in
                switch state {
                case .ready: choose(connection)
                case .failed: if chosen === connection || chosen == nil && connections.allSatisfy({ $0 === connection || $0.hasFailed }) { finish(nil) }
                default: break
                }
            }
            connection.start(queue: queue)
        }
        queue.asyncAfter(deadline: .now() + wait) { [self] in finish(nil) }
    }
    private func choose(_ connection: NWConnection) {
        guard chosen == nil, done != nil else { return }
        chosen = connection
        for other in connections where other !== connection { other.cancel() }
        connection.send(content: line, completion: .contentProcessed { [self] error in if error != nil { finish(nil) } else { listen(connection) } })
    }
    private func listen(_ connection: NWConnection) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 1 << 16) { [self] data, _, ended, error in
            if let data { heard.append(data) }
            if heard.last == 10 { return finish(String(decoding: heard.dropLast(), as: UTF8.self)) }
            if ended || error != nil || heard.count > 12_000_000 { return finish(nil) }
            listen(connection)
        }
    }
    private func finish(_ text: String?) {
        guard let answer = done else { return }
        done = nil
        for connection in connections { connection.stateUpdateHandler = nil; connection.cancel() }
        connections = []
        answer(text)
    }
}
private extension NWConnection { var hasFailed: Bool { if case .failed = state { true } else { false } } }
