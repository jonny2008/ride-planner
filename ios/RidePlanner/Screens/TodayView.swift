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
                    VStack(alignment: .leading, spacing: 26) {
                        hero(day)
                        if let changed = plan.changed, !changed.isEmpty { ChangesPanel(changes: changed) }
                        Rule()
                        VStack(alignment: .leading, spacing: 10) {
                            if let links = model.links, !links.isEmpty { ConnectionLines(links: links, day: day, check: plan.check) } else { Heading("Why this") }
                            if !day.reasons.isEmpty { NavigationLink { ReasonsView(date: day.date) } label: { HStack { Text("All the reasons").font(.strong); Spacer(); Image(systemName: "chevron.right").font(.small).foregroundStyle(Color.mute) }.frame(minHeight: 44).contentShape(.rect) } }
                        }
                        Rule()
                        CheckIn(check: plan.check, load: plan.load, verdict: plan.verdict)
                        if let next = plan.days.first(where: { $0.date > day.date }) { Rule(); tomorrow(next) }
                    }
                    .font(.text).foregroundStyle(Color.ink)
                    .padding(.horizontal, 24).padding(.bottom, 32)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 200)
                }
            }
            .background(Color.page)
            .refreshable { await model.comeBack() }
            .navigationTitle("").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Settings", systemImage: "gearshape") { showSettings = true } } }
            .sheet(isPresented: $showSettings) { SettingsView() }
            .sheet(item: Binding(get: { editing.map(DayID.init) }, set: { editing = $0?.id })) { DayEditor(date: $0.id) }
            // This screen is always about today, whichever week was open before.
            .task(id: model.tab) { if model.tab == .today, model.plan?.thisWeek == false { await model.load() } }
            #if DEBUG
            .sheet(isPresented: $picturing) { NavigationStack { if Demo.screen == "topic" { TopicView(id: "hard") } else if Demo.screen == "why" { ReasonsView(date: model.plan?.today ?? "") } else { ScienceView() } } }
            .onAppear { if ["science", "topic", "why"].contains(Demo.screen) { picturing = true }; if Demo.screen == "settings" { showSettings = true }; if Demo.screen == "day" { editing = model.plan?.days.first { $0.start != nil }?.date } }
            #endif
        }
    }

    private func hero(_ day: Day) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(Dates.long(day.date)).foregroundStyle(Color.mute)
            Text(day.name).font(.session).tracking(-0.6).padding(.top, 2).accessibilityAddTraits(.isHeader)
            if let summary = summary(day) { Text(summary).font(.lead).padding(.top, 2) }
            if !day.segments.isEmpty { EffortProfile(segments: day.segments, description: day.target).frame(height: 116).padding(.top, 22) }
            if !day.target.isEmpty { Text(day.target).padding(.top, 12) }
            if !day.isPast, !day.fixed {
                Button(day.min > 0 ? "Change this session" : "Change today") { editing = day.date }.buttonStyle(.filledWide).padding(.top, 20)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private func summary(_ day: Day) -> String? {
        if day.isPast { return day.min > 0 ? "\(Clock.length(day.min)) done" : "No ride recorded" }
        if day.isClash { return "\(Clock.length(day.min)). It doesn’t fit around your day yet." }
        guard day.min > 0 else { return nil } // the line below says there is no riding
        return [Clock.length(day.min), day.start.map { "at \(Clock.time($0))" }, day.inside == true ? "indoors" : "outdoors"].compactMap { $0 }.joined(separator: " ")
    }

    private func tomorrow(_ day: Day) -> some View {
        Button { editing = day.date } label: {
            VStack(alignment: .leading, spacing: 10) {
                Heading("Tomorrow")
                HStack {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(day.name).font(.strong)
                        Text(day.min > 0 ? [Clock.length(day.min), day.start.map(Clock.time)].compactMap { $0 }.joined(separator: " at ") : "No riding").foregroundStyle(Color.mute)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.small).foregroundStyle(Color.mute)
                }
                DayTrack(day: day)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

/// What moved after the last change.
struct ChangesPanel: View {
    @Environment(AppModel.self) private var model
    let changes: [Change]
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack { Text("The plan adjusted").font(.strong); Spacer(); Button("Dismiss", systemImage: "xmark") { model.dismissChanged() }.labelStyle(.iconOnly).buttonStyle(.borderless).foregroundStyle(Color.mute).frame(minWidth: 44, minHeight: 32, alignment: .trailing) }
            ForEach(Array(changes.enumerated()), id: \.offset) { _, c in Text("\(c.day): \(c.from) is now \(c.to)").font(.small) }
        }
        .padding(.horizontal, 16).padding(.vertical, 12).background(Color.pale, in: .rect(cornerRadius: 8))
    }
}

struct DayID: Identifiable { let id: String }

private struct CheckIn: View {
    @Environment(AppModel.self) private var model
    let check: Check, load: Load, verdict: Verdict?
    @State private var sleep = 7.5
    @State private var dragging = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 6) {
                Heading("This morning")
                if let verdict { Text(verdict.title).font(.strong); Text(verdict.text).foregroundStyle(Color.mute) }
                if let score = check.score { Text("Recovery \(score) out of 100").contentTransition(.numericText()) }
                if check.score != nil { ScienceLink(title: "How recovery is worked out", topic: "recovery") }
                if check.score == nil { Text("How do you feel? Set any of these and today’s ride adjusts.").foregroundStyle(Color.mute) }
            }

            VStack(alignment: .leading, spacing: 4) {
                HStack { Text("Sleep").font(.strong); Spacer(); Text(sleepText).foregroundStyle(Color.mute).monospacedDigit() }
                Slider(value: $sleep, in: 3...11, step: 0.25) { editing in
                    dragging = editing
                    // A touch that changes nothing mustn't turn a service's number into the rider's own.
                    if let known = check.sleep, abs(sleep - (min(max(known, 3), 11) * 4).rounded() / 4) < 0.01 { sleep = known; return }
                    if !editing { Task { await model.change(Op("checkin", ["sleep": sleep])) } }
                } label: { Text("Hours of sleep") }
                .tint(check.sleep == nil ? .mute : .hard)
                .accessibilityValue(sleepText)
            }
            if model.plan?.askHrv ?? true { picker("HRV", "hrv", check.hrv, [("low", "Low"), ("unbalanced", "A bit off"), ("balanced", "Normal")], from: check.from.hrv) }
            if check.from.hrv == nil, let asks = model.plan?.askHrv { Button(asks ? "Don’t ask about HRV" : "My watch or app shows HRV") { Task { await model.change(Op("profile", ["hrv": !asks])) } }.font(.note) }
            picker("Legs", "legs", check.legs, [("heavy", "Heavy"), ("ok", "Normal"), ("fresh", "Fresh")], from: nil)

            if load.state != nil { Text("Training load is \(load.week) over the last 7 days. Your usual week is \(load.usual).").font(.note).foregroundStyle(Color.mute) }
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
            HStack { Text(title).font(.strong); Spacer(); if let from { Text("From \(from)").foregroundStyle(Color.mute) } }
            Picker(title, selection: Binding(get: { value ?? "" }, set: { new in Task { await model.change(Op("checkin", [key: new])) } })) {
                ForEach(options, id: \.0) { Text($0.1).tag($0.0) }
            }
            .pickerStyle(.segmented)
        }
    }
}

private struct ScienceLink: View {
    let title: String, topic: String
    var body: some View { NavigationLink { TopicView(id: topic) } label: { Text(title).font(.smallStrong).underline().frame(minHeight: 44).contentShape(.rect) }.buttonStyle(.plain) }
}

/// Every reason for a day, one step away from the drawing.
struct ReasonsView: View {
    @Environment(AppModel.self) private var model
    let date: String
    var body: some View {
        ScrollView {
            if let day = model.plan?.days.first(where: { $0.date == date }) {
                VStack(alignment: .leading, spacing: 20) {
                    Text(day.name).font(.session).tracking(-0.6).accessibilityAddTraits(.isHeader)
                    ForEach(Array(day.reasons.enumerated()), id: \.offset) { _, reason in
                        Rule()
                        VStack(alignment: .leading, spacing: 3) {
                            VStack(alignment: .leading, spacing: 3) { ReasonTitle(text: reason[0]); Text(reason[1]).foregroundStyle(Color.mute) }.accessibilityElement(children: .combine)
                            // The third part, where there is one, names the topic behind the reason.
                            if reason.count > 2 { ScienceLink(title: "The science", topic: reason[2]).accessibilityLabel("The science behind \(reason[0].lowercased())") }
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 24).padding(.bottom, 32)
                .font(.text).foregroundStyle(Color.ink)
            }
        }
        .background(Color.page)
        .navigationTitle("Why this").navigationBarTitleDisplayMode(.inline)
    }
}
struct ReasonTitle: View {
    let text: String
    var body: some View { HStack(spacing: 6) { if text == "Clash" { Image(systemName: "exclamationmark.triangle") }; Text(text) }.font(.strong) }
}
