import SwiftUI

struct DayEditor: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let date: String
    @State private var adding = false

    var body: some View {
        NavigationStack {
            Page {
                if let plan = model.plan, let day = plan.days.first(where: { $0.date == date }) {
                    Section {
                        Text(day.name).font(.session).tracking(-0.6).listRowSeparator(.hidden)
                        if !day.segments.isEmpty { EffortProfile(segments: day.segments, description: day.target).frame(height: 80).padding(.bottom, 6).listRowSeparator(.hidden); Text(day.target) }
                    }
                    if day.fixed { Section { Text("This comes from your event goal. Change the date there to move it.") } } else if !day.isPast { session(day, plan) }
                    commitments(day, open: day.date >= plan.today, travels: plan.profile.travel != nil)
                    Section(header: Heading("Why this")) {
                        ForEach(Array(day.reasons.enumerated()), id: \.offset) { _, reason in
                            let words = VStack(alignment: .leading, spacing: 2) { ReasonTitle(text: reason[0]); Text(reason[1]).font(.small).foregroundStyle(Color.mute) }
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
        } header: { Heading("Session") } footer: { Footnote(day.isClash ? "There is no free time for this. Try a shorter ride or another day." : day.isLocked ? "Fixed by you. The rest of the week is planned around it." : "") }
    }

    private func commitments(_ day: Day, open: Bool, travels: Bool) -> some View {
        Section {
            ForEach(day.events) { event in
                VStack(alignment: .leading, spacing: 6) {
                    Text(event.title).font(.strong)
                    Text(event.allDay == true ? "All day" : "\(Clock.time(event.start)) to \(event.end == 1440 ? "midnight" : Clock.time(event.end))").font(.small).foregroundStyle(Color.mute)
                    if open { Toggle("Draining, so keep the riding easy", isOn: Binding(get: { event.draining ?? false }, set: { on in Task { await model.change(Op("mark_event", ["id": event.id, "draining": on])) } })).font(.small) }
                    if open, travels, event.allDay != true { Toggle("Away from home, so keep travel time free", isOn: Binding(get: { event.away ?? false }, set: { on in Task { await model.change(Op("mark_away", ["id": event.id, "away": on])) } })).font(.small) }
                }
                .swipeActions {
                    if open, let weekly = event.repeat { Button("Stop every week", role: .destructive) { Task { await model.change(Op("remove_routine", ["id": weekly])) } } }
                    if open { Button(event.own == true ? "Remove" : "Ignore", role: event.own == true ? .destructive : nil) { Task { await model.change(Op("remove_event", ["id": event.id])) } } }
                }
            }
            if day.events.isEmpty { Text("Nothing booked").foregroundStyle(Color.mute) }
            if day.ignored > 0 { Button("Bring back \(many(day.ignored, "ignored event"))") { Task { await model.change(Op("restore_events", ["date": date])) } } }
            if open { Button("Add a commitment", systemImage: "plus") { adding = true } }
        } header: { Heading("Commitments") } footer: { Footnote(open && !day.events.isEmpty ? "Swipe a commitment to ignore it here. Your iPhone calendar is never changed." : "") }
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
    @State private var away = false

    var body: some View {
        NavigationStack {
            Page {
                TextField("What is it?", text: $title)
                DatePicker("From", selection: $start, displayedComponents: .hourAndMinute)
                DatePicker("To", selection: $end, displayedComponents: .hourAndMinute)
                Section {
                    Toggle("It will be draining", isOn: $draining)
                    if model.plan?.profile.travel != nil { Toggle("It’s away from home", isOn: $away) }
                } footer: { Footnote(Clock.minutes(end) <= Clock.minutes(start) ? "The end needs to be after the start." : "Not added to your iPhone calendar. If you use the AI, it gets the title and times.") }
            }
            .navigationTitle("New commitment").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") { Task { if await model.change(Op("add_event", ["date": date, "title": title, "start": Clock.time(Clock.minutes(start)), "end": Clock.time(Clock.minutes(end)), "draining": draining, "away": away])) { dismiss() } } }
                        .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || Clock.minutes(end) <= Clock.minutes(start))
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
