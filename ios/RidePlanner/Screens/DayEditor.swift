import SwiftUI

struct DayEditor: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let date: String
    @State private var adding = false

    var body: some View {
        NavigationStack {
            Form {
                if let plan = model.plan, let day = plan.days.first(where: { $0.date == date }) {
                    if !day.segments.isEmpty {
                        Section { EffortProfile(segments: day.segments, description: day.target).frame(height: 80).padding(.vertical, 6); Text(day.target).font(.subheadline) }.listRowBackground(Color.pale)
                    }
                    if day.fixed { Section { Text("This comes from your event goal. Change the date there to move it.") } } else if !day.isPast { session(day, plan) }
                    commitments(day, open: day.date >= plan.today)
                    Section("Why this") {
                        ForEach(Array(day.reasons.enumerated()), id: \.offset) { _, reason in
                            let words = VStack(alignment: .leading, spacing: 2) { Text(reason[0]).font(.subheadline.weight(.bold)).foregroundStyle(reason[0] == "Clash" ? Color.hard : .primary); Text(reason[1]).font(.subheadline).foregroundStyle(.secondary) }
                            if reason.count > 2 { NavigationLink { TopicView(id: reason[2]) } label: { words }.accessibilityHint("Shows the science behind this") } else { words }
                        }
                    }
                }
            }
            .navigationTitle(Dates.long(date))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .sheet(isPresented: $adding) { NewCommitment(date: date) }
        }
    }

    @ViewBuilder private func session(_ day: Day, _ plan: PlanView) -> some View {
        Section {
            Picker("Session", selection: Binding(get: { day.kind ?? "rest" }, set: { kind in Task { await model.change(Op("set_session", ["date": date, "kind": kind])) } })) {
                ForEach(Kinds.all, id: \.id) { Text($0.name).tag($0.id) }
            }
            if day.min > 0 {
                Stepper(value: Binding(get: { day.min }, set: { new in Task { await model.fix(day, ["minutes": new]) } }), in: 20...420, step: 15) {
                    LabeledContent("Length", value: Clock.length(day.min))
                }
                Picker("Start", selection: Binding(get: { day.wanted ?? -1 }, set: { new in Task { await model.fix(day, ["start": new < 0 ? "" : Clock.time(new)]) } })) {
                    Text(day.wanted == nil && day.start != nil ? "Best gap, \(Clock.time(day.start!))" : "Best gap").tag(-1)
                    ForEach(Array(stride(from: (plan.profile.earliest + 14) / 15 * 15, to: plan.profile.latest, by: 15)), id: \.self) { Text(Clock.time($0)).tag($0) }
                }
                let others = plan.days.filter { !$0.isPast && !$0.fixed && $0.date != date }
                if !others.isEmpty {
                    Menu("Swap with another day") { ForEach(others) { other in Button("\(other.day), \(other.name)") { Task { await model.swap(date, other.date) } } } }
                }
            }
            if day.isLocked {
                Button("Let the plan decide") { Task { await model.change(Op("free_day", ["date": date])) } }
            } else {
                Button("Keep this fixed") { Task { await model.fix(day) } }
            }
            if let strength = day.strength {
                LabeledContent("Strength", value: "\(strength.min) min at \(Clock.time(strength.start))")
                Button("Move strength elsewhere") { Task { await model.change(Op("skip_strength", ["date": date])) } }
            } else if day.noStrength {
                Button("Allow strength here") { Task { await model.change(Op("allow_strength", ["date": date])) } }
            }
        } header: { Text("Session") } footer: { Text(day.isClash ? "There is no free time for this. Try a shorter ride or another day." : day.isLocked ? "Fixed by you. The rest of the week is planned around it." : "") }
    }

    private func commitments(_ day: Day, open: Bool) -> some View {
        Section {
            ForEach(day.events) { event in
                VStack(alignment: .leading, spacing: 6) {
                    Text(event.title).fontWeight(.medium)
                    Text(event.allDay == true ? "All day" : "\(Clock.time(event.start)) to \(event.end == 1440 ? "midnight" : Clock.time(event.end))").font(.subheadline).foregroundStyle(.secondary)
                    if open { Toggle("Draining, so keep the riding easy", isOn: Binding(get: { event.draining ?? false }, set: { on in Task { await model.change(Op("mark_event", ["id": event.id, "draining": on])) } })).font(.subheadline) }
                }
                .swipeActions { if open { Button(event.own == true ? "Remove" : "Ignore", role: event.own == true ? .destructive : nil) { Task { await model.change(Op("remove_event", ["id": event.id])) } } } }
            }
            if day.events.isEmpty { Text("Nothing booked").foregroundStyle(.secondary) }
            if day.ignored > 0 { Button("Bring back \(many(day.ignored, "ignored event"))") { Task { await model.change(Op("restore_events", ["date": date])) } } }
            if open { Button("Add a commitment", systemImage: "plus") { adding = true } }
        } header: { Text("Commitments") } footer: { Text(open && !day.events.isEmpty ? "Swipe a commitment to ignore it here. Your iPhone calendar is never changed." : "") }
    }
}

private struct NewCommitment: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let date: String
    @State private var title = ""
    @State private var start = Clock.date(1080)
    @State private var end = Clock.date(1140)
    @State private var draining = false

    var body: some View {
        NavigationStack {
            Form {
                TextField("What is it?", text: $title)
                DatePicker("From", selection: $start, displayedComponents: .hourAndMinute)
                DatePicker("To", selection: $end, displayedComponents: .hourAndMinute)
                Section { Toggle("It will be draining", isOn: $draining) } footer: { Text(Clock.minutes(end) <= Clock.minutes(start) ? "The end needs to be after the start." : "Kept in Ride Planner only.") }
            }
            .navigationTitle("New commitment").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") { Task { if await model.change(Op("add_event", ["date": date, "title": title, "start": Clock.time(Clock.minutes(start)), "end": Clock.time(Clock.minutes(end)), "draining": draining])) { dismiss() } } }
                        .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || Clock.minutes(end) <= Clock.minutes(start))
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
