import SwiftUI

struct WeekView: View {
    @Environment(AppModel.self) private var model
    @State private var editing: DayID?

    var body: some View {
        NavigationStack {
            List {
                if let plan = model.plan {
                    if let changed = plan.changed, !changed.isEmpty { changes(changed) }
                    Section {
                        ForEach(plan.days) { day in
                            Button { editing = DayID(id: day.date) } label: { DayRow(day: day) }.buttonStyle(.plain).accessibilityIdentifier("day-\(day.date)")
                                .swipeActions(edge: .trailing) {
                                    if !day.isPast, !day.fixed, day.min > 0 { Button("Rest", systemImage: "bed.double") { Task { await model.change(Op("set_session", ["date": day.date, "kind": "rest"])) } }.tint(.fitness) }
                                }
                        }
                    } footer: { Text("From 06:00 to 22:00. Grey is your calendar, red is a hard session and blue is strength.") }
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
                    Text(Clock.length(plan.sum.min)).font(.heading)
                    Text("\(many(plan.sum.hard, "hard session")), \(many(plan.sum.off, "day")) off").font(.footnote)
                }
                .accessibilityElement(children: .combine)
                .onTapGesture { if !plan.thisWeek { Task { await model.load() } } }
            }
            Spacer()
            Button("Week after", systemImage: "chevron.right") { move(7) }.labelStyle(.iconOnly).frame(width: 44, height: 44)
        }
        .foregroundStyle(Color.ink)
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(Color.band)
    }
    private func move(_ days: Int) { guard let monday = model.plan?.monday else { return }; Task { await model.load(Dates.add(days, to: monday)) } }

    private func changes(_ list: [Change]) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 4) {
                HStack { Text("The plan adjusted").fontWeight(.bold); Spacer(); Button("Dismiss", systemImage: "xmark") { model.dismissChanged() }.labelStyle(.iconOnly).buttonStyle(.borderless).foregroundStyle(.secondary) }
                ForEach(Array(list.enumerated()), id: \.offset) { _, c in Text("\(c.day): \(c.from) is now \(c.to)").font(.subheadline) }
            }
        }
        .listRowBackground(Color.pale)
    }
    private func goalsRow(_ plan: PlanView) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Goals").fontWeight(.semibold)
            Text(plan.goals.first.map { "\(GoalText.name($0)). \($0.progress)" } ?? "None yet").font(.subheadline).foregroundStyle(.secondary)
        }
    }
}

private struct DayRow: View {
    let day: Day
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 0) {
                Text(day.day.prefix(3)).font(.caption.weight(.semibold))
                Text(String(Int(day.date.suffix(2)) ?? 0)).font(.system(.title2, weight: .heavy).width(.condensed))
            }
            .foregroundStyle(day.today ? Color.hard : .primary).frame(width: 36)
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text(day.name).fontWeight(.semibold).foregroundStyle(day.isPast ? .secondary : .primary)
                    Spacer(minLength: 8)
                    if day.isLocked { Image(systemName: "lock.fill").font(.caption).foregroundStyle(.secondary).accessibilityLabel("Fixed by you") }
                    Text(detail).font(.subheadline).foregroundStyle(day.isClash ? Color.hard : .secondary).monospacedDigit()
                }
                DayTrack(day: day)
            }
        }
        .padding(.vertical, 4)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens the day")
    }
    private var detail: String {
        if day.isClash { return "Doesn’t fit" }
        if day.min == 0 { return "" }
        return [Clock.length(day.min), day.isPast ? nil : day.start.map(Clock.time)].compactMap { $0 }.joined(separator: ", ")
    }
}
