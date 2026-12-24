import Foundation
import JavaScriptCore
import os

struct PlannerError: LocalizedError {
    let message: String
    var code: String?
    var errorDescription: String? { message }
}

/// Runs the planning code (Resources/core.js) inside the app and answers its requests for the
/// database, network, keychain and calendar. Everything in here happens on one queue.
final class Engine: @unchecked Sendable {
    typealias Answer = (status: Int, body: Data)

    /// What services answer can repeat health data, so the text stays hidden in the system log.
    private static let log = Logger(subsystem: "app.rideplanner.ios", category: "planner")

    private let queue = DispatchQueue(label: "planner", qos: .userInitiated)
    private let database: Database
    private let calendar: PhoneCalendar
    private let session: URLSession
    private var context: JSContext!
    private var planner: JSValue!
    private var waiting: [Int: CheckedContinuation<Answer, Never>] = [:]
    private var fetches: [Int: URLSessionDataTask] = [:]
    private let counter = OSAllocatedUnfairLock(initialState: 0)

    init(database url: URL, calendar: PhoneCalendar) throws {
        self.calendar = calendar
        // iOS keeps keychain items when an app is deleted. With no plan here, any keys belong to an earlier install.
        if !FileManager.default.fileExists(atPath: url.path) { _ = Keychain.write("{}") }
        database = try Database(url: url)
        let settings = URLSessionConfiguration.ephemeral
        settings.timeoutIntervalForRequest = 180
        session = URLSession(configuration: settings)
        try queue.sync { try start() }
    }

    /// Asks the planning code for something, at the same addresses the computer version uses.
    func call(_ method: String, _ path: String, body: String? = nil, binary: Bool = false) async throws -> Data {
        let id = counter.withLock { $0 += 1; return $0 }
        let answer: Answer = await withTaskCancellationHandler {
            await withCheckedContinuation { waiter in
                queue.async { [self] in
                    waiting[id] = waiter
                    planner.invokeMethod("call", withArguments: [id, method, path, body ?? NSNull(), binary])
                }
            }
        } onCancel: {
            queue.async { [self] in planner.invokeMethod("cancel", withArguments: [id]) }
        }
        if (200..<300).contains(answer.status) { return answer.body }
        if answer.status == 499 { throw CancellationError() }
        struct Failure: Decodable { let error: String?; let code: String? }
        let failure = try? JSONDecoder().decode(Failure.self, from: answer.body)
        throw PlannerError(message: failure?.error ?? "Something went wrong. Try again.", code: failure?.code)
    }

    func calendarChanged() {
        queue.async { [self] in planner.invokeMethod("calendarChanged", withArguments: []) }
    }

    // MARK: - Starting

    private func start() throws {
        guard let file = Bundle.main.url(forResource: "core", withExtension: "js"), let context = JSContext() else { throw PlannerError(message: "The app is incomplete. Install it again.") }
        self.context = context
        var problem: String?
        context.exceptionHandler = { _, error in
            problem = error?.toString()
            Self.log.error("\(error?.toString() ?? "", privacy: .private) \(error?.objectForKeyedSubscript("stack")?.toString() ?? "", privacy: .private)")
        }
        context.setObject(makeHost(), forKeyedSubscript: "host" as NSString)
        context.evaluateScript(try String(contentsOf: file, encoding: .utf8), withSourceURL: URL(string: "core.js"))
        planner = context.objectForKeyedSubscript("planner")
        if problem != nil || planner.isUndefined { throw PlannerError(message: "The planner couldn’t start: \(problem ?? "unknown reason")") }
    }

    private func makeHost() -> JSValue {
        let host = JSValue(newObjectIn: context)!
        func add(_ name: String, _ block: Any) { host.setObject(block, forKeyedSubscript: name as NSString) }

        let log: @convention(block) (String, String) -> Void = { kind, text in Self.log.log("\(kind): \(text, privacy: .private)") }
        let uuid: @convention(block) () -> String = { UUID().uuidString }
        let sql: @convention(block) (String, String, String) -> String = { [database] in database.run(mode: $0, sql: $1, arguments: $2) }
        let secrets: @convention(block) () -> String = { Keychain.read() }
        let saveSecrets: @convention(block) (String) -> Void = { text in
            if !Keychain.write(text) { JSContext.current()?.exception = JSValue(newErrorFromMessage: "The keychain is unavailable", in: JSContext.current()) }
        }
        let events: @convention(block) (Double, Double) -> String = { [calendar] from, to in
            calendar.events(from: Date(timeIntervalSince1970: from / 1000), to: Date(timeIntervalSince1970: to / 1000))
        }
        let timer: @convention(block) (Int, Double) -> Void = { [weak self] id, wait in
            self?.queue.asyncAfter(deadline: .now() + wait / 1000) { [weak self] in
                _ = self?.context.objectForKeyedSubscript("__timer")?.call(withArguments: [id])
            }
        }
        let fetch: @convention(block) (Int, String) -> Void = { [weak self] id, request in self?.fetch(id, request) }
        let stopFetch: @convention(block) (Int) -> Void = { [weak self] id in self?.fetches.removeValue(forKey: id)?.cancel() }
        let answer: @convention(block) (Int, Int, String, String) -> Void = { [weak self] id, status, body, _ in
            self?.waiting.removeValue(forKey: id)?.resume(returning: (status, Data(body.utf8)))
        }
        let seal: @convention(block) (String, String, String) -> String? = { Lock.seal($1, key: $0, about: $2) }
        let unseal: @convention(block) (String, String, String) -> String? = { Lock.open($1, key: $0, about: $2) }
        let talk: @convention(block) (Int, String) -> Void = { [weak self] id, request in
            guard let queue = self?.queue else { return }
            queue.async { // never answered before the planner has finished asking
                WireCall.start(request, on: queue) { [weak self] text in _ = self?.context.objectForKeyedSubscript("__talked")?.call(withArguments: [id, text ?? NSNull()]) }
            }
        }
        add("seal", seal); add("unseal", unseal); add("talk", talk)
        add("log", log); add("uuid", uuid); add("sql", sql); add("secrets", secrets); add("saveSecrets", saveSecrets)
        add("events", events); add("timer", timer); add("fetch", fetch); add("stopFetch", stopFetch); add("answer", answer)
        return host
    }

    // MARK: - Network

    private struct Request: Decodable { let url: String; let method: String; let headers: [String: String]; let body: String? }
    private struct Reply: Encodable { var status = 0; var headers: [String: String] = [:]; var text: String?; var base64: String?; var error: String? }

    private func fetch(_ id: Int, _ json: String) {
        guard let ask = try? JSONDecoder().decode(Request.self, from: Data(json.utf8)), let url = URL(string: ask.url) else {
            queue.async { [weak self] in self?.finish(id, Reply(error: "Bad address")) }
            return
        }
        var request = URLRequest(url: url)
        request.httpMethod = ask.method
        request.allHTTPHeaderFields = ask.headers
        request.httpBody = ask.body.map { Data($0.utf8) }
        let task = session.dataTask(with: request) { [weak self] data, response, error in
            var reply = Reply()
            if let response = response as? HTTPURLResponse {
                reply.status = response.statusCode
                for (key, value) in response.allHeaderFields { reply.headers["\(key)"] = "\(value)" }
                if let text = String(data: data ?? Data(), encoding: .utf8) { reply.text = text } else { reply.base64 = data?.base64EncodedString() }
            }
            if let error { reply.error = error.localizedDescription }
            self?.queue.async { self?.finish(id, reply) }
        }
        fetches[id] = task
        task.resume()
    }

    private func finish(_ id: Int, _ reply: Reply) {
        fetches[id] = nil
        guard let data = try? JSONEncoder().encode(reply) else { return }
        context.objectForKeyedSubscript("__fetched")?.call(withArguments: [id, String(decoding: data, as: UTF8.self)])
    }
}
