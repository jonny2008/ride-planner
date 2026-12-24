import Charts
import SwiftUI

enum GoalText {
    static let types: [(id: String, name: String, start: Double?)] = [("hours", "Weekly hours", 6), ("ftp", "Get stronger", nil), ("event", "Event or race", nil), ("long", "Long ride length", 3), ("rest", "Rest days", 1), ("strength", "Strength sessions", 2), ("own", "My own goal", nil)]
    static func number(_ v: Double) -> String { v.formatted(.number.precision(.fractionLength(0...1))) }
    static func name(_ g: Goal) -> String {
        let n = number(g.target ?? 0)
        switch g.type {
        case "hours": return "Ride \(n) hours a week"
        case "ftp": return g.target == nil ? "Get stronger" : "Raise FTP to \(n) W"
        case "rest": return "Rest at least \(n) \(n == "1" ? "day" : "days") a week"
        case "strength": return "\(n) strength \(n == "1" ? "session" : "sessions") a week"
        case "long": return "One long ride of \(n) hours"
        default: return g.name ?? "Goal"
        }
    }
    /// What each kind of goal can be set to, matching the planning rules.
    static func range(_ type: String) -> (ClosedRange<Double>, Double) {
        switch type { case "hours": (1...25, 0.5); case "ftp": (80...500, 1); case "rest": (0...5, 1); case "strength": (1...3, 1); default: (1...8, 0.5) }
    }
}

struct GoalsView: View {
    @Environment(AppModel.self) private var model
    @State private var editing: Goal?
    private let phases = ["base": "Base", "build": "Build", "peak": "Peak", "taper": "Taper"]

    var body: some View {
        Page {
            if let plan = model.plan {
                Section {
                    ForEach(plan.goals) { goal in
                        Button { editing = goal } label: {
                            VStack(alignment: .leading, spacing: 2) { Text(GoalText.name(goal)).font(.strong); Text(goal.progress).font(.small).foregroundStyle(Color.mute) }.frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .swipeActions(edge: .trailing) { Button("Remove", role: .destructive) { Task { await model.change(Op("remove_goal", ["id": goal.id])) } } }
                        .swipeActions(edge: .leading) { if goal.id != plan.goals.first?.id { Button("Put first") { Task { await model.change(Op("update_goal", ["id": goal.id, "first": true])) } }.tint(.hard) } }
                    }
                    if plan.goals.isEmpty { Text("No goals yet. The plan is using about 5 hours a week.").foregroundStyle(Color.mute) }
                    Menu("Add a goal", systemImage: "plus") { ForEach(GoalText.types, id: \.id) { type in Button(type.name) { add(type.id, type.start, plan) } } }
                } footer: { Footnote("The goal at the top decides what your hard sessions are. Swipe right to put one first.") }
                if let season = plan.season { seasonSection(season) }
            }
        }
        .navigationTitle("Goals")
        .sheet(item: $editing) { GoalEditor(goal: $0) }
    }

    private func add(_ type: String, _ start: Double?, _ plan: PlanView) {
        if start != nil || type == "ftp", let old = plan.goals.first(where: { $0.type == type }) { editing = old; return }
        var fields: [String: Any] = ["type": type, "name": type == "own" ? "My goal" : "My event"]
        // Without an FTP the goal works without a number. One worked out from a service's rides isn't copied into a goal, where nothing would say whose it was.
        let ftp = plan.profile.ftpFrom == nil ? plan.profile.ftp : nil
        if let target = type == "ftp" ? ftp.map({ Double($0 + 15) }) : start { fields["target"] = target }
        if type == "event" { fields["date"] = Dates.add(84, to: plan.today) }
        Task { if await model.change(Op("add_goal", fields)) { editing = model.plan?.goals.last { $0.type == type } } }
    }

    private func seasonSection(_ season: Season) -> some View {
        Section {
            if let now = season.weeks.first {
                Text("You are in the \((phases[now.phase] ?? "").lowercased()) phase\(now.easy ? ", in an easier week" : ""), aiming for about \(GoalText.number(now.hours)) hours.")
            }
            Chart(season.weeks) { week in
                BarMark(x: .value("Week", Dates.date(week.monday), unit: .weekOfYear), y: .value("Hours", week.hours)).foregroundStyle(week.monday == season.weeks.first?.monday ? Color.hard : week.easy ? Color.rule : Color.easy)
            }
            .chartYAxisLabel("Hours")
            .frame(height: 160)
            .accessibilityLabel("Planned hours for each week until \(season.name)")
        } header: { Heading("The way to \(season.name)") } footer: { Footnote("Every fourth week is easier, so tiredness can clear.") }
    }
}

private struct GoalEditor: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let goal: Goal
    @State private var target = 0.0
    @State private var name = ""
    @State private var date = Date.now
    @State private var flat = false

    var body: some View {
        NavigationStack {
            Page {
                if goal.type == "ftp" {
                    LabeledContent("Watts") { TextField("Watts", value: $target, format: .number.precision(.fractionLength(0))).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                } else if goal.target != nil {
                    let (range, step) = GoalText.range(goal.type)
                    Stepper(value: $target, in: range, step: step) { Text(GoalText.name(changed)) }
                } else {
                    TextField(goal.type == "event" ? "Event name" : "Your goal", text: $name, axis: .vertical)
                    if goal.type == "event" {
                        DatePicker("Date", selection: $date, in: Date.now..., displayedComponents: .date)
                        Picker("Terrain", selection: $flat) { Text("Hilly").tag(false); Text("Mostly flat").tag(true) }
                    }
                }
                if goal.type == "own" { Section {} footer: { Footnote("The AI reads this. The planning rules can’t use it by themselves.") } }
            }
            .navigationTitle("Goal").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save") { save() } }
            }
        }
        .presentationDetents([.medium])
        .onAppear { target = goal.target ?? 0; name = goal.name ?? ""; date = goal.date.flatMap { $0.isEmpty ? nil : Dates.date($0) } ?? .now; flat = goal.flat ?? false }
    }
    private var changed: Goal { var g = goal; g.target = target; return g }
    private func save() {
        var fields: [String: Any] = ["id": goal.id]
        if goal.type == "ftp" { if target >= 80 { fields["target"] = target } } else if goal.target != nil { fields["target"] = target } else { fields["name"] = name }
        if goal.type == "event" { fields["date"] = Dates.string(date); fields["flat"] = flat }
        Task { if await model.change(Op("update_goal", fields)) { dismiss() } }
    }
}
