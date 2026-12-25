import Foundation

// The answers from the planning code. Only what the screens use is read.

struct PlanView: Decodable {
    var monday: String, today: String, thisWeek: Bool
    var check: Check, load: Load, sum: Sum, links: LinesRef?
    var days: [Day], goals: [Goal], season: Season?, verdict: Verdict?, profile: Profile
    var askHrv: Bool?
    var setup: Bool, canUndo: Bool, ai: Bool, aiName: String
    var withheld: [String], messages: [Message], changed: [Change]?, around: Around?, priorities: Priorities?
}
/// What each setting in "What your week is planned around" is doing to the week, in a few words.
struct Around: Decodable { var town: String, outside: String, indoors: String, travel: String, weekday: String? }
/// The rides that matter most this week, and the one to leave out first.
struct Priorities: Decodable { var text: String }
/// One input behind today's session. `turned` is true when it really changed the session.
struct Connection: Decodable, Identifiable, Equatable { var id: String; var name: String; var text: String; var turned: Bool }
/// Stands in for the connections until they are asked for. See ios/core/shims/engine.js.
struct LinesRef: Decodable { var ref: Int }
struct Check: Decodable { var sleep: Double?; var hrv: String?; var legs: String?; var score: Int?; var from: Origin }
struct Origin: Decodable { var sleep: String?; var hrv: String? }
struct Load: Decodable { var week: Int; var usual: Int; var state: String? }
struct Sum: Decodable { var min: Int; var hard: Int; var off: Int }
struct Change: Decodable { var day: String; var from: String; var to: String }
struct Verdict: Decodable { var call: String; var title: String; var text: String }

struct Day: Decodable, Identifiable {
    var date: String, day: String, label: String, name: String, target: String
    var kind: String?, min: Int, start: Int?, wanted: Int?
    var past: Bool?, today: Bool, hard: Bool, fixed: Bool, inside: Bool?, locked: Bool?, clash: Bool?
    var strength: Slot?, noStrength: Bool, ignored: Int, commute: Int?
    var segments: [[Int]], reasons: [[String]], events: [Event], rides: [DayRide]
    var id: String { date }
    var isPast: Bool { past ?? false }
    var isLocked: Bool { locked ?? false }
    var isClash: Bool { clash ?? false }
}
struct Slot: Decodable { var start: Int; var min: Int }
struct Event: Decodable, Identifiable { var id: String; var title: String; var start: Int; var end: Int; var allDay: Bool?; var draining: Bool?; var away: Bool?; var own: Bool?; var `repeat`: String?; var calendar: String? }
struct DayRide: Decodable, Identifiable { var id: Int; var name: String; var min: Int; var start: Int?; var hard: Bool }

struct Goal: Decodable, Identifiable { var id: String; var type: String; var target: Double?; var name: String?; var date: String?; var flat: Bool?; var progress: String }
struct Season: Decodable { var name: String; var date: String; var weeks: [SeasonWeek] }
struct SeasonWeek: Decodable, Identifiable { var monday: String; var phase: String; var easy: Bool; var hours: Double; var id: String { monday } }
struct Origins: Decodable { var source: String }
struct Profile: Decodable { var ftp: Int?; var ftpFrom: [Origins]?; var maxHr: Int?; var power: Bool; var trainer: Bool; var earliest: Int; var latest: Int; var prefer: String; var place: String
    var lat: Double?, wet: String?, dark: Bool?, indoors: Bool?, indoorMax: Int?, weekdayMax: Int?, travel: Int?, cycleIn: Bool?
}

struct Message: Decodable, Identifiable { var id: Int; var who: String; var text: String; var state: String?; var notes: [String]?; var moves: [Move]? }
struct Move: Decodable { var day: String; var to: String; var next: Bool? }

struct RideList: Decodable { var rides: [Ride]; var load: Load; var today: String }
struct Ride: Decodable, Identifiable {
    var id: Int, source: String, name: String, date: String, min: Int, km: Double?, hr: Double?, np: Double?, load: Int, by: String, bike: Bool, effort: String?, review: String?
}
struct Trends: Decodable {
    struct Point: Decodable, Identifiable { var date: String; var fitness: Double; var fatigue: Double; var id: String { date } }
    struct Night: Decodable, Identifiable { var date: String; var sleep: Double?; var hrv: Double?; var id: String { date } }
    struct Estimate: Decodable { var watts: Int; var date: String }
    struct Ftp: Decodable { var now: Int?; var estimate: Estimate? }
    var series: [Point], form: Int?, history: Int, days: [Night], hrvFrom: String?, ftp: Ftp
}

struct Science: Decodable {
    struct Topic: Decodable, Identifiable { var id: String, title: String, level: String, who: String?, does: String, found: String?, unsure: String, sources: [Paper] }
    struct Paper: Decodable, Identifiable { var authors: String, year: Int, about: String, url: String, full: Bool; var id: String { url } }
    var checked: String, levels: [String: [String]], topics: [Topic]
}

/// Syncing with the computer. `rev` goes up whenever something came across.
struct Link: Decodable { var rev: Int; var on: Bool; var name: String?; var at: Double?; var error: String? }
struct AppSettings: Decodable { var link: Link; var sources: [Source]; var sent: Sent; var ai: AI; var profile: Profile }
struct Source: Decodable, Identifiable {
    var id: String, name: String, type: String, ai: String, sharing: Bool, stored: Bool, borrowed: Bool, on: Bool, busy: Bool
    var ok: Double?, error: String?, nights: Int?, hrv: Int?, rides: Int?, left: Int?
}
struct Sent: Decodable { var auto: Bool; var count: Int?; var at: Double?; var error: String? }
struct AI: Decodable { var provider: String; var ready: Bool; var options: [AIOption] }
struct AIOption: Decodable, Identifiable { var id: String, name: String, who: String, price: String, about: String, data: String, keys: String, garmin: Bool, key: Bool }
struct Place: Decodable, Identifiable { var name: String; var lat: Double; var lon: Double; var id: String { "\(lat),\(lon)" } }

/// One instruction for the planning code, such as `Op("set_session", ["date": …])`.
struct Op { let fields: [String: Any]; init(_ op: String, _ fields: [String: Any] = [:]) { self.fields = fields.merging(["op": op]) { $1 } } }

enum Kinds {
    static let all: [(id: String, name: String)] = [("rest", "Rest day"), ("recovery", "Recovery spin"), ("endurance", "Endurance ride"), ("sweetspot", "Sweet spot"), ("threshold", "Threshold"), ("vo2", "Short hard efforts"), ("climb", "Climbing repeats"), ("long", "Long ride")]
}

enum Clock {
    static func time(_ m: Int) -> String { String(format: "%02d:%02d", m / 60, m % 60) }
    static func length(_ m: Int) -> String { m < 60 ? "\(m) min" : m % 60 == 0 ? "\(m / 60) h" : "\(m / 60) h \(m % 60) min" }
    static func date(_ m: Int) -> Date { Calendar.current.date(bySettingHour: min(m / 60, 23), minute: m % 60, second: 0, of: .now) ?? .now }
    static func minutes(_ d: Date) -> Int { let c = Calendar.current.dateComponents([.hour, .minute], from: d); return (c.hour ?? 0) * 60 + (c.minute ?? 0) }
}

/// Dates travel as YYYY-MM-DD in the rider's own time zone.
enum Dates {
    static func parts(_ s: String) -> DateComponents? { let p = s.split(separator: "-").compactMap { Int($0) }; return p.count == 3 ? DateComponents(year: p[0], month: p[1], day: p[2]) : nil }
    static func date(_ s: String) -> Date { parts(s).flatMap { gregorian.date(from: $0) } ?? .now }
    static func string(_ d: Date) -> String { let c = gregorian.dateComponents([.year, .month, .day], from: d); return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!) }
    static func add(_ n: Int, to s: String) -> String { string(gregorian.date(byAdding: .day, value: n, to: date(s)) ?? .now) }
    static func long(_ s: String) -> String { date(s).formatted(.dateTime.weekday(.wide).day().month(.wide)) }
    static func short(_ s: String) -> String { date(s).formatted(.dateTime.day().month(.abbreviated)) }
    private static let gregorian = Calendar(identifier: .gregorian)
}

func many(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }
