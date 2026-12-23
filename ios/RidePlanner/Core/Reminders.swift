import Foundation
import UserNotifications

/// One notification each morning with that day's session. It is made on the phone, from the plan as it was last seen.
enum Reminders {
    static let onKey = "morningReminder", timeKey = "morningReminderTime"
    static var isOn: Bool { UserDefaults.standard.bool(forKey: onKey) }
    static var minutes: Int { UserDefaults.standard.object(forKey: timeKey) as? Int ?? 450 }

    static func ask() async -> Bool { (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false }

    static func schedule(_ days: [Day]) {
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        guard isOn else { return }
        for day in days where !day.isPast {
            guard var when = Dates.parts(day.date) else { continue }
            when.hour = minutes / 60
            when.minute = minutes % 60
            let content = UNMutableNotificationContent()
            content.title = day.min == 0 ? "Rest day" : "\(day.name), \(Clock.length(day.min))"
            content.body = day.min == 0 ? "Nothing to ride today. Check in if you want to change that." : [day.start.map { "Fits at \(Clock.time($0))." }, "Check in and the plan adjusts to how you feel."].compactMap { $0 }.joined(separator: " ")
            content.sound = .default
            center.add(UNNotificationRequest(identifier: day.date, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
        }
    }
}
