import SwiftUI

struct WeekView: View {
    @Environment(AppModel.self) private var model
    @State private var editing: DayID?

    var body: some View {
        NavigationStack {
            Page {
                if let plan = model.plan {
                    if let changed = plan.changed, !changed.isEmpty { Section { ChangesPanel(changes: changed) } }
                    Section {
                        ForEach(plan.days) { day in
                            Button { editing = DayID(id: day.date) } label: { DayRow(day: day) }.buttonStyle(.plain).accessibilityIdentifier("day-\(day.date)")
                                .swipeActions(edge: .trailing) {
                                    if !day.isPast, !day.fixed, day.min > 0 { Button("Rest", systemImage: "bed.double") { Task { await model.change(Op("set_session", ["date": day.date, "kind": "rest"])) } }.tint(.hard) }
                                }
                        }
                    } header: { if let text = plan.priorities?.text { Footnote(text) } } footer: { Footnote("From 06:00 to 22:00. Grey is your calendar, strong green is a hard session, soft green is an easier one and an outline is strength.") }
                    Section { NavigationLink { GoalsView() } label: { goalsRow(plan) } }
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) { header }
            .refreshable { await model.load(model.plan?.monday) }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Undo", systemImage: "arrow.uturn.backward") { Task { await model.undo() } }.disabled(model.plan?.canUndo != true) } }
            .sheet(item: $editing) { DayEditor(date: $0.id) }
        }
    }

    private var title: String {
        guard let plan = model.plan else { return "Week" }
        return plan.thisWeek ? "This week" : "\(Dates.short(plan.monday)) to \(Dates.short(Dates.add(6, to: plan.monday)))"
    }
    private var header: some View {
        HStack {
            Button("Week before", systemImage: "chevron.left") { move(-7) }.labelStyle(.iconOnly).frame(width: 44, height: 44)
            Spacer()
            if let plan = model.plan {
                VStack(spacing: 1) {
                    Text(Clock.length(plan.sum.min)).font(.lead.weight(.semibold))
                    Text("\(many(plan.sum.hard, "hard session")), \(many(plan.sum.off, "day")) off").font(.note)
                }
                .accessibilityElement(children: .combine)
                .onTapGesture { if !plan.thisWeek { Task { await model.load() } } }
            }
            Spacer()
            Button("Week after", systemImage: "chevron.right") { move(7) }.labelStyle(.iconOnly).frame(width: 44, height: 44)
        }
        .foregroundStyle(Color.ink)
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(Color.page)
    }
    private func move(_ days: Int) { guard let monday = model.plan?.monday else { return }; Task { await model.load(Dates.add(days, to: monday)) } }

    private func goalsRow(_ plan: PlanView) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Goals").font(.name)
            Text(plan.goals.first.map { "\(GoalText.name($0)). \($0.progress)" } ?? "None yet").font(.small).foregroundStyle(Color.mute)
        }
    }
}

private struct DayRow: View {
    let day: Day
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 0) {
                Text(day.day.prefix(3)).font(.name)
                Text(String(Int(day.date.suffix(2)) ?? 0)).font(day.today ? .smallStrong : .small).foregroundStyle(day.today ? Color.ink : .mute)
            }
            .frame(minWidth: 46)
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline) {
                    Text(day.name).font(.strong).foregroundStyle(day.isPast ? Color.mute : .ink)
                    Spacer(minLength: 8)
                    if day.isLocked { Image(systemName: "lock.fill").font(.caption).foregroundStyle(Color.mute).accessibilityLabel("Fixed by you") }
                    Text(detail).font(.small).foregroundStyle(day.isClash ? Color.ink : .mute).monospacedDigit()
                }
                DayTrack(day: day)
                if let ride = day.commute, ride > 0 { Text("Cycling there and back, \(Clock.length(ride))").font(.small).foregroundStyle(Color.mute) }
            }
        }
        .padding(.vertical, 6)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens the day")
        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
    }
    private var detail: String {
        if day.isClash { return "Doesn’t fit" }
        if day.min == 0 { return "" }
        return [Clock.length(day.min), day.isPast ? nil : day.start.map(Clock.time)].compactMap { $0 }.joined(separator: ", ")
    }
}
