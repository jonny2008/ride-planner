import EventKit
import Foundation

struct CalendarChoice: Identifiable, Equatable { let id: String; let name: String; let account: String; var used: Bool }

/// Reads commitments from the calendars already on the iPhone. It never writes to them.
final class PhoneCalendar: @unchecked Sendable {
    private let store = EKEventStore()
    private let skippedKey = "skippedCalendars"

    var allowed: Bool { EKEventStore.authorizationStatus(for: .event) == .fullAccess }
    var refused: Bool { [.denied, .restricted, .writeOnly].contains(EKEventStore.authorizationStatus(for: .event)) }

    func ask() async -> Bool { (try? await store.requestFullAccessToEvents()) ?? false }

    private var skipped: Set<String> {
        get { Set(UserDefaults.standard.stringArray(forKey: skippedKey) ?? []) }
        set { UserDefaults.standard.set(Array(newValue), forKey: skippedKey) }
    }
    /// Birthdays aren't commitments, so they are never read.
    private var calendars: [EKCalendar] { allowed ? store.calendars(for: .event).filter { $0.type != .birthday } : [] }

    func choices() -> [CalendarChoice] {
        let skipped = skipped
        return calendars.map { CalendarChoice(id: $0.calendarIdentifier, name: $0.title, account: $0.source?.title ?? "", used: !skipped.contains($0.calendarIdentifier)) }
            .sorted { ($0.account, $0.name) < ($1.account, $1.name) }
    }
    func use(_ id: String, _ on: Bool) { if on { skipped.remove(id) } else { skipped.insert(id) } }

    private struct Event: Encodable { let id: String; let title: String; let start: Double; let end: Double; let allDay: Bool; let calendar: String }

    func events(from: Date, to: Date) -> String {
        let skipped = skipped, used = calendars.filter { !skipped.contains($0.calendarIdentifier) }
        guard !used.isEmpty else { return "[]" } // an empty list would mean every calendar
        let found = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: used))
            .filter { $0.status != .canceled && $0.availability != .free && !declined($0) }
            .map { Event(id: $0.calendarItemIdentifier, title: $0.title ?? "", start: $0.startDate.timeIntervalSince1970 * 1000, end: $0.endDate.timeIntervalSince1970 * 1000, allDay: $0.isAllDay, calendar: $0.calendar.title) }
        return (try? JSONEncoder().encode(found)).map { String(decoding: $0, as: UTF8.self) } ?? "[]"
    }
    #if DEBUG
    /// Puts a made-up event in the simulator's calendar, to check that the plan sees it.
    func addForChecks(_ title: String, from: Date, to: Date) throws {
        let event = EKEvent(eventStore: store)
        event.title = title; event.startDate = from; event.endDate = to; event.calendar = store.defaultCalendarForNewEvents
        try store.save(event, span: .thisEvent)
    }
    #endif
    private func declined(_ event: EKEvent) -> Bool { event.attendees?.contains { $0.isCurrentUser && $0.participantStatus == .declined } ?? false }
}
