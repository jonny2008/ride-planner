import EventKit
import SwiftUI
import UserNotifications

/// What the screens show, and the one place they send changes to.
@MainActor @Observable
final class AppModel {
    private(set) var plan: PlanView? { didSet { followLinks() } }
    private(set) var rides: RideList?
    /// What today's session hangs on. Nil when there is nothing to explain.
    private(set) var links: [Connection]?
    private(set) var trends: Trends?
    private(set) var settings: AppSettings?
    private(set) var science: Science?
    private(set) var calendars: [CalendarChoice] = []
    private(set) var calendarAllowed = false
    private(set) var calendarRefused = false
    private(set) var link: Link?
    private(set) var startProblem: String?
    private(set) var syncing: Set<String> = []
    /// The message being answered, and why the last one failed.
    private(set) var asking: String?
    var chatProblem: String?
    var draft = ""
    var problem: String?
    var note: String?
    var tab = AppTab.today

    private var engine: Engine?
    private let calendar = PhoneCalendar()
    private var chat: Task<Void, Never>?
    private var watching = false
    private var linking: Task<Void, Never>?
    private var following: Task<Void, Never>?
    private var nudging: Task<Void, Never>?
    private var linked: Int?

    // MARK: - Starting

    func start() async {
        guard engine == nil else { return }
        let calendar = calendar
        do {
            engine = try await Task.detached(priority: .userInitiated) { try Engine(database: Self.file(), calendar: calendar) }.value
        } catch { startProblem = error.localizedDescription; return }
        refreshCalendars()
        await load()
        #if DEBUG
        if Demo.on { await Demo.fill(self) }
        #endif
        if !watching {
            watching = true
            Task { [weak self] in
                for await _ in NotificationCenter.default.notifications(named: .EKEventStoreChanged) {
                    self?.engine?.calendarChanged()
                    self?.refreshCalendars()
                    await self?.load(self?.plan?.monday)
                }
            }
        }
    }

    nonisolated private static func file() throws -> URL {
        #if DEBUG
        if Demo.on { let url = URL.temporaryDirectory.appending(path: "demo.db"); try? FileManager.default.removeItem(at: url); return url }
        #endif
        var folder = URL.applicationSupportDirectory.appending(path: "Planner")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // It holds sleep and heart data, which Apple's rules (5.1.3) keep out of iCloud, backups included.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        return folder.appending(path: "planner.db")
    }

    // MARK: - Asking the planner

    func send<T: Decodable>(_ method: String, _ path: String, _ body: [String: Any]? = nil) async throws -> T {
        try await decode(method, path, body: body.map { String(decoding: try JSONSerialization.data(withJSONObject: $0), as: UTF8.self) })
    }
    private func decode<T: Decodable>(_ method: String, _ path: String, body: String?, binary: Bool = false) async throws -> T {
        guard let engine else { throw PlannerError(message: "The planner is still starting.") }
        let data = try await engine.call(method, path, body: body, binary: binary)
        do { return try JSONDecoder().decode(T.self, from: data) } catch {
            #if DEBUG
            print("DEMO FAIL unreadable", path, error)
            #endif
            throw PlannerError(message: "That answer couldn’t be shown.")
        }
    }
    /// Runs something the rider asked for and shows what went wrong, if anything did.
    @discardableResult
    func attempt(_ work: () async throws -> Void) async -> Bool {
        do { try await work(); return true } catch is CancellationError { return false } catch { problem = error.localizedDescription; return false }
    }

    // MARK: - The plan

    func load(_ week: String? = nil) async {
        await attempt {
            plan = try await send("GET", "/api/view" + (week.map { "?week=\($0)" } ?? ""))
            await planReminders()
        }
    }
    /// The lines plan today again for each unusual input, which takes a moment on a phone, so they follow the plan instead of holding it up.
    private func followLinks() {
        guard let plan, plan.thisWeek else { return }
        linking?.cancel()
        guard let ref = plan.links?.ref else { links = nil; return }
        guard ref != linked else { return }
        linking = Task {
            struct Answer: Decodable { let links: [Connection]? }
            try? await Task.sleep(for: .milliseconds(80))
            guard !Task.isCancelled, let answer: Answer = try? await send("GET", "/phone/links?ref=\(ref)"), !Task.isCancelled else { return }
            links = answer.links; linked = ref
        }
    }
    /// Keeps in step with the linked computer while the app is on screen.
    func follow(_ on: Bool) {
        following?.cancel()
        guard on else { following = nil; return }
        following = Task { while !Task.isCancelled { await syncComputer(); try? await Task.sleep(for: .seconds(15)) } }
    }
    /// Sends a change on after a short pause, so a run of them goes once.
    private func nudge() {
        guard link?.on == true else { return }
        nudging?.cancel()
        nudging = Task { try? await Task.sleep(for: .seconds(1.5)); if !Task.isCancelled { await syncComputer() } }
    }
    private func syncComputer() async {
        guard engine != nil else { return }
        if link == nil { link = try? await send("GET", "/api/link") }
        guard link?.on == true else { return }
        await syncNow()
    }
    func syncNow() async {
        let before = link?.rev
        // A computer that is off is normal, so the reason only shows on the sync screen.
        if let now: Link = try? await send("POST", "/phone/link/sync") { link = now } else { link = try? await send("GET", "/api/link") }
        if link?.rev != before, asking == nil { await load(plan?.monday); if rides != nil { await loadRides() } }
    }
    func pair(_ code: String, keep: String) async -> Bool {
        let done = await attempt { link = try await send("POST", "/phone/link", ["code": code, "keep": keep]) }
        if done { await load(); await loadSettings(); follow(true); note = "Linked to your computer" }
        return done
    }
    func unpair() async {
        await attempt { link = try await send("DELETE", "/api/link") }
        await load(plan?.monday); await loadSettings()
    }

    func comeBack() async {
        guard engine != nil, asking == nil else { return }
        engine?.calendarChanged()
        refreshCalendars()
        await load(plan?.thisWeek == false ? plan?.monday : nil)
    }
    @discardableResult
    func change(_ ops: Op...) async -> Bool { await change(ops) }
    @discardableResult
    func change(_ ops: [Op]) async -> Bool {
        await attempt {
            let next: PlanView = try await send("POST", "/api/change", ["week": plan?.monday ?? "", "changes": ops.map(\.fields)])
            withAnimation(.snappy) { plan = next }
            await planReminders()
            nudge()
        }
    }
    func swap(_ a: String, _ b: String) async {
        await attempt { let next: PlanView = try await send("POST", "/api/swap", ["week": plan?.monday ?? "", "a": a, "b": b]); withAnimation(.snappy) { plan = next }; nudge() }
    }
    func undo() async {
        await attempt { let next: PlanView = try await send("POST", "/api/undo", ["week": plan?.monday ?? ""]); withAnimation(.snappy) { plan = next }; nudge() }
    }
    func dismissChanged() { withAnimation { plan?.changed = nil } }

    /// Fixes a session as it is now, with some details changed.
    func fix(_ day: Day, _ more: [String: Any] = [:]) async {
        var fields: [String: Any] = ["date": day.date, "kind": day.kind ?? "rest", "minutes": day.min]
        if let wanted = day.wanted { fields["start"] = Clock.time(wanted) }
        await change(Op("set_session", fields.merging(more) { $1 }))
    }

    func planReminders() async {
        guard Reminders.isOn, let plan, plan.setup, plan.thisWeek else { return }
        let next: PlanView? = try? await send("GET", "/api/view?week=" + Dates.add(7, to: plan.monday))
        Reminders.schedule(plan.days + (next?.days ?? []))
    }

    #if DEBUG
    func show(_ messages: [Message]) { plan?.messages = messages; plan?.ai = true }
    var calendarForChecks: PhoneCalendar { calendar }
    #endif

    // MARK: - The AI

    func ask(_ text: String) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, asking == nil else { return }
        asking = text; draft = ""; chatProblem = nil
        chat = Task {
            do { plan = try await send("POST", "/api/chat", ["week": plan?.monday ?? "", "text": text]) } catch {
                draft = text
                if !(error is CancellationError) { chatProblem = error.localizedDescription + " Your message is still here." }
            }
            asking = nil
        }
    }
    func stopAsking() { chat?.cancel() }
    func answer(_ message: Message, use: Bool) async {
        await attempt {
            let next: PlanView = try await send("POST", "/api/chat/\(message.id)", ["week": plan?.monday ?? "", "use": use])
            withAnimation(.snappy) { plan = next }
            await planReminders()
            nudge()
        }
    }
    func clearChat() async { await attempt { plan = try await send("DELETE", "/api/chat?week=\(plan?.monday ?? "")") } }

    // MARK: - Rides

    func loadRides() async { await attempt { rides = try await send("GET", "/api/rides"); trends = try await send("GET", "/api/trends") } }
    func addRide(_ fields: [String: Any]) async -> Bool {
        await attempt { rides = try await send("POST", "/api/rides", fields); await afterRides() }
    }
    func rate(_ ride: Ride, _ effort: String) async { await attempt { rides = try await send("POST", "/api/rides/\(ride.id)", ["effort": effort]); await afterRides() } }
    func remove(_ ride: Ride) async { await attempt { rides = try await send("DELETE", "/api/rides/\(ride.id)"); await afterRides() } }
    func importRides(_ files: [URL]) async {
        var added = 0, last: String?
        for file in files {
            do { rides = try await decode("POST", "/api/rides/file", body: try Self.read(file).base64EncodedString(), binary: true); added += 1 } catch { last = "\(file.lastPathComponent): \(error.localizedDescription)" }
        }
        if let last { problem = last } else { note = many(added, "ride") + " imported" }
        await afterRides()
    }
    private func afterRides() async { trends = try? await send("GET", "/api/trends"); await load(plan?.monday); nudge() }

    /// Asks the planner to use its own FTP estimate, so it knows which service's rides the number came from.
    func useEstimate() async {
        await attempt { plan = try await send("POST", "/api/estimate", ["week": plan?.monday ?? ""]) }
        await loadRides()
    }

    /// Brings in the file made by “Download my data” in the computer version.
    func importPlan(_ file: URL) async -> Bool {
        await attempt {
            struct Done: Decodable { let added: Int }
            let done: Done = try await decode("POST", "/phone/import", body: String(decoding: try Self.read(file), as: UTF8.self))
            note = "Your plan and \(many(done.added, "ride")) are here"
            await load()
        }
    }
    nonisolated private static func read(_ file: URL) throws -> Data {
        let open = file.startAccessingSecurityScopedResource()
        defer { if open { file.stopAccessingSecurityScopedResource() } }
        guard let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size < 45_000_000 else { throw PlannerError(message: "That file is too large.") }
        return try Data(contentsOf: file)
    }

    // MARK: - Settings

    func loadScience() async { if science == nil { await attempt { science = try await send("GET", "/api/science") } } }
    func loadSettings() async { await attempt { settings = try await send("GET", "/api/settings"); link = settings?.link } }
    func setting(_ method: String, _ path: String, _ body: [String: Any]? = nil) async -> Bool {
        let done = await attempt { settings = try await send(method, path, body) }
        if !done { settings = try? await send("GET", "/api/settings") }
        if done { await load(plan?.monday) }
        return done
    }
    func connect(_ source: Source, key: String) async -> Bool {
        guard await setting("POST", "/api/sources/\(source.id)", ["key": key]) else { return false }
        await sync(source)
        return true
    }
    func sync(_ source: Source) async {
        syncing.insert(source.id)
        _ = await setting("POST", "/api/sources/\(source.id)/sync")
        syncing.remove(source.id)
    }
    func places(_ text: String) async -> [Place] {
        var found: [Place] = []
        await attempt { found = try await send("GET", "/api/places?q=" + (text.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")) }
        return found
    }
    func wipe() async {
        stopAsking() // or its answer would be saved afterwards
        await chat?.value
        struct Nothing: Decodable {}
        await attempt {
            let _: Nothing = try await send("POST", "/api/wipe", ["sure": true])
            UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
            UNUserNotificationCenter.current().removeAllDeliveredNotifications()
            for key in ["aiAgreed", "skippedCalendars", Reminders.onKey, Reminders.timeKey] { UserDefaults.standard.removeObject(forKey: key) }
            draft = ""; chatProblem = nil
            rides = nil; trends = nil; settings = nil; link = nil; links = nil; tab = .today
            await load()
        }
    }

    // MARK: - The iPhone's calendar

    func refreshCalendars() { calendarAllowed = calendar.allowed; calendarRefused = calendar.refused; calendars = calendar.choices() }
    func askForCalendar() async {
        _ = await calendar.ask()
        engine?.calendarChanged()
        refreshCalendars()
        await load(plan?.monday)
    }
    func use(_ choice: CalendarChoice, _ on: Bool) async {
        calendar.use(choice.id, on)
        engine?.calendarChanged()
        refreshCalendars()
        await load(plan?.monday)
    }
}

enum AppTab: String { case today, week, coach, rides }
