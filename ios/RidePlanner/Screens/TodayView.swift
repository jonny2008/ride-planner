import SwiftUI

struct TodayView: View {
    @Environment(AppModel.self) private var model
    @State private var showSettings = false
    @State private var editing: String?
    #if DEBUG
    @State private var picturing = false
    #endif

    var body: some View {
        NavigationStack {
            ScrollView {
                if let plan = model.plan, let day = plan.days.first(where: \.today) {
                    VStack(spacing: 16) {
                        hero(day)
                        VStack(spacing: 16) {
                            CheckInCard(check: plan.check, load: plan.load, verdict: plan.verdict)
                            ReasonsCard(day: day)
                            if let next = plan.days.first(where: { $0.date > day.date }) { tomorrow(next) }
                        }
                        .padding(.horizontal, 16)
                    }
                    .padding(.bottom, 24)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 200)
                }
            }
            .background(alignment: .top) { Color.band.frame(height: 500).offset(y: -300).ignoresSafeArea() }
            .background(Color(.systemGroupedBackground))
            .refreshable { await model.comeBack() }
            .navigationTitle(Dates.date(model.plan?.today ?? "").formatted(.dateTime.weekday(.wide).day().month(.wide)))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Settings", systemImage: "gearshape") { showSettings = true } } }
            .sheet(isPresented: $showSettings) { SettingsView() }
            .sheet(item: Binding(get: { editing.map(DayID.init) }, set: { editing = $0?.id })) { DayEditor(date: $0.id) }
            // This screen is always about today, whichever week was open before.
            .task(id: model.tab) { if model.tab == .today, model.plan?.thisWeek == false { await model.load() } }
            #if DEBUG
            .sheet(isPresented: $picturing) { NavigationStack { if Demo.screen == "topic" { TopicView(id: "hard") } else { ScienceView() } } }
            .onAppear { if ["science", "topic"].contains(Demo.screen) { picturing = true }; if Demo.screen == "settings" { showSettings = true }; if Demo.screen == "day" { editing = model.plan?.days.first { $0.start != nil }?.date } }
            #endif
        }
    }

    private func hero(_ day: Day) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(day.name).font(.session)
            Text(summary(day)).font(.body.weight(.medium))
            if !day.segments.isEmpty { EffortProfile(segments: day.segments, description: day.target).frame(height: 110).padding(.top, 6) }
            if !day.target.isEmpty { Text(day.target).font(.subheadline).padding(.top, 4) }
            if !day.isPast, !day.fixed {
                Button("Change this session", systemImage: "slider.horizontal.3") { editing = day.date }
                    .buttonStyle(.borderedProminent).tint(.ink).foregroundStyle(Color(.systemBackground)).controlSize(.large).padding(.top, 4)
            }
        }
        .foregroundStyle(Color.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 20)
        .background(Color.band)
        .clipShape(.rect(bottomLeadingRadius: 28, bottomTrailingRadius: 28))
    }
    private func summary(_ day: Day) -> String {
        if day.isPast { return day.min > 0 ? "\(Clock.length(day.min)) done" : "No ride recorded" }
        if day.isClash { return "\(Clock.length(day.min)). It doesn’t fit around your day yet." }
        guard day.min > 0 else { return "No riding today" }
        return [Clock.length(day.min), day.start.map { "at \(Clock.time($0))" }, day.inside == true ? "indoors" : "outdoors"].compactMap { $0 }.joined(separator: " ")
    }

    private func tomorrow(_ day: Day) -> some View {
        Button { editing = day.date } label: {
            Card {
                Text("Tomorrow").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(day.name).font(.heading)
                        Text(day.min > 0 ? [Clock.length(day.min), day.start.map(Clock.time)].compactMap { $0 }.joined(separator: " at ") : "No riding").foregroundStyle(.secondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").foregroundStyle(.tertiary)
                }
                DayTrack(day: day)
            }
        }
        .buttonStyle(.plain)
    }
}

struct DayID: Identifiable { let id: String }

private struct CheckInCard: View {
    @Environment(AppModel.self) private var model
    let check: Check, load: Load, verdict: Verdict?
    @State private var sleep = 7.5
    @State private var dragging = false

    var body: some View {
        Card {
            HStack(alignment: .firstTextBaseline) {
                Text("This morning").font(.heading)
                Spacer()
                if let score = check.score {
                    Text("\(score)").font(.system(size: 40, weight: .heavy).width(.condensed)).contentTransition(.numericText())
                        .accessibilityLabel("Recovery \(score) out of 100")
                }
            }
            if let verdict {
                VStack(alignment: .leading, spacing: 2) { Text(verdict.title).fontWeight(.bold); Text(verdict.text).foregroundStyle(.secondary) }
            }
            if check.score != nil { ScienceLink(title: "How recovery is worked out", topic: "recovery") }
            if check.score == nil { Text("How do you feel? Set any of these and today’s ride adjusts.").foregroundStyle(.secondary) }

            VStack(alignment: .leading, spacing: 4) {
                HStack { Text("Sleep").fontWeight(.semibold); Spacer(); Text(sleepText).foregroundStyle(.secondary).monospacedDigit() }
                Slider(value: $sleep, in: 3...11, step: 0.25) { editing in
                    dragging = editing
                    // A touch that changes nothing mustn't turn a service's number into the rider's own.
                    if let known = check.sleep, abs(sleep - (min(max(known, 3), 11) * 4).rounded() / 4) < 0.01 { sleep = known; return }
                    if !editing { Task { await model.change(Op("checkin", ["sleep": sleep])) } }
                } label: { Text("Hours of sleep") }
                .tint(check.sleep == nil ? .secondary : .hard)
                .accessibilityValue(sleepText)
            }
            picker("HRV", "hrv", check.hrv, [("low", "Low"), ("unbalanced", "Unbalanced"), ("balanced", "Balanced")], from: check.from.hrv)
            picker("Legs", "legs", check.legs, [("heavy", "Heavy"), ("ok", "Normal"), ("fresh", "Fresh")], from: nil)

            if load.state != nil { Text("Training load is \(load.week) over the last 7 days. Your usual week is \(load.usual).").font(.footnote).foregroundStyle(.secondary) }
        }
        .onAppear { sleep = check.sleep ?? 7.5 }
        .onChange(of: check.sleep) { if !dragging { sleep = check.sleep ?? 7.5 } }
    }

    private var sleepText: String {
        if check.sleep == nil, !dragging { return "Not set" }
        return "\(sleep.formatted(.number.precision(.fractionLength(0...2)))) h" + (dragging ? "" : check.from.sleep.map { " from \($0)" } ?? "")
    }
    private func picker(_ title: String, _ key: String, _ value: String?, _ options: [(String, String)], from: String?) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack { Text(title).fontWeight(.semibold); Spacer(); if let from { Text("From \(from)").foregroundStyle(.secondary) } }
            Picker(title, selection: Binding(get: { value ?? "" }, set: { new in Task { await model.change(Op("checkin", [key: new])) } })) {
                ForEach(options, id: \.0) { Text($0.1).tag($0.0) }
            }
            .pickerStyle(.segmented)
        }
    }
}

private struct ScienceLink: View {
    let title: String, topic: String
    var body: some View { NavigationLink(title) { TopicView(id: topic) }.font(.subheadline.weight(.medium)).padding(.vertical, 6).contentShape(.rect) }
}

struct ReasonsCard: View {
    let day: Day
    var body: some View {
        Card {
            Text("Why this").font(.heading)
            ForEach(Array(day.reasons.enumerated()), id: \.offset) { _, reason in
                VStack(alignment: .leading, spacing: 2) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(reason[0]).font(.subheadline.weight(.bold)).foregroundStyle(reason[0] == "Clash" ? Color.hard : .primary)
                        Text(reason[1]).foregroundStyle(.secondary)
                    }
                    .accessibilityElement(children: .combine)
                    // The third part, where there is one, names the topic behind the reason.
                    if reason.count > 2 { ScienceLink(title: "The science", topic: reason[2]).accessibilityLabel("The science behind \(reason[0].lowercased())") }
                }
            }
        }
    }
}
