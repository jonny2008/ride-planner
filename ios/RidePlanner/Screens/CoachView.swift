import SwiftUI

struct CoachView: View {
    @Environment(AppModel.self) private var model
    @AppStorage("aiAgreed") private var agreed = "" // the AI company the rider last agreed to send messages to
    @State private var waiting: String?
    @State private var showSettings = false
    @FocusState private var typing: Bool
    private let starters = ["Build a plan with me, ask me what you need", "I slept badly and my legs are heavy", "I have less time to ride this week", "Why is this week planned like this?"]

    var body: some View {
        NavigationStack {
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        bubble("Tell me what you’re aiming for and what your week looks like. I’ll suggest changes, and you decide whether to use them.", mine: false)
                        ForEach(model.plan?.messages ?? []) { message in
                            bubble(message.text, mine: message.who == "me")
                            if let notes = message.notes { offer(message, notes) }
                        }
                        if let asking = model.asking {
                            bubble(asking, mine: true)
                            HStack(spacing: 8) { ProgressView(); Text("Thinking about your week").foregroundStyle(.secondary) }
                        }
                        if let plan = model.plan {
                            if !plan.ai { setUp } else if plan.messages.isEmpty, model.asking == nil { chips }
                            if plan.ai, !plan.withheld.isEmpty { Text("Not shared with the AI: \(plan.withheld.joined(separator: ", ")). You can change that in Settings.").font(.footnote).foregroundStyle(.secondary) }
                        }
                        if let problem = model.chatProblem { Text(problem).font(.subheadline).foregroundStyle(Color.hard) }
                        Color.clear.frame(height: 1).id("end")
                    }
                    .padding(16)
                }
                .background(Color(.systemGroupedBackground))
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: model.plan?.messages.count) { withAnimation { scroll.scrollTo("end") } }
                .onChange(of: model.asking) { withAnimation { scroll.scrollTo("end") } }
                .onAppear { scroll.scrollTo("end") }
            }
            .safeAreaInset(edge: .bottom) { if model.plan?.ai == true { composer } }
            .navigationTitle("Coach").navigationBarTitleDisplayMode(.inline)
            .toolbar { if model.plan?.messages.isEmpty == false { ToolbarItem(placement: .topBarTrailing) { Button("Clear chat", systemImage: "trash") { Task { await model.clearChat() } }.disabled(model.asking != nil) } } }
            .sheet(isPresented: $showSettings) { SettingsView() }
            .alert("Send this to \(model.plan?.aiName ?? "the AI")?", isPresented: Binding(get: { waiting != nil }, set: { if !$0 { waiting = nil } })) {
                Button("Agree and send") { if let text = waiting { agreed = model.plan?.aiName ?? ""; waiting = nil; model.ask(text) } }
                Button("Not now", role: .cancel) { model.draft = waiting ?? ""; waiting = nil }
            } message: { Text("Each message also sends your plan, goals, riding details, calendar titles, check-in, recovery, training load, rides and recent chat. Garmin and other connected services are left out unless you switch them on in Settings. Some free AIs may train on what you send. Settings says which.") }
        }
    }

    private func send(_ text: String) {
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        typing = false
        if agreed == model.plan?.aiName { model.ask(text) } else { waiting = text }
    }

    private func bubble(_ text: String, mine: Bool) -> some View {
        Text(text).textSelection(.enabled)
            .padding(.horizontal, 14).padding(.vertical, 10)
            .foregroundStyle(mine ? Color.ink : .primary)
            .background(mine ? Color.band : Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 18))
            .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
            .padding(mine ? .leading : .trailing, 40)
    }

    private func offer(_ message: Message, _ notes: [String]) -> some View {
        Card {
            Text(message.state == "open" ? "Suggested changes" : message.state == "used" ? "Applied" : "Not used").fontWeight(.bold)
            ForEach(Array(notes.enumerated()), id: \.offset) { _, note in Text(note).font(.subheadline) }
            if message.state == "open" {
                if let moves = message.moves {
                    Text("What would move").font(.subheadline.weight(.bold))
                    if moves.isEmpty { Text("The sessions stay the same.").font(.subheadline).foregroundStyle(.secondary) }
                    ForEach(Array(moves.enumerated()), id: \.offset) { _, move in Text("\(move.next == true ? "Next " : "")\(move.day): \(move.to)").font(.subheadline).foregroundStyle(.secondary) }
                }
                HStack {
                    Button("Apply") { Task { await model.answer(message, use: true) } }.buttonStyle(.borderedProminent)
                    Button("No thanks") { Task { await model.answer(message, use: false) } }.buttonStyle(.bordered)
                }
            }
        }
    }

    private var setUp: some View {
        Card {
            Text("Add an AI to start").font(.heading)
            Text("Pick one and paste its key. Some are free. Everything else in the app works without it.").foregroundStyle(.secondary)
            Button("Open Settings") { showSettings = true }.buttonStyle(.borderedProminent)
        }
    }
    private var chips: some View {
        VStack(alignment: .leading, spacing: 8) { ForEach(starters, id: \.self) { text in Button(text) { send(text) }.buttonStyle(.bordered).buttonBorderShape(.capsule).tint(.primary) } }
    }
    private var composer: some View {
        @Bindable var model = model
        return HStack(alignment: .bottom, spacing: 8) {
            TextField("Message", text: $model.draft, axis: .vertical).lineLimit(1...5).focused($typing)
                .padding(.horizontal, 14).padding(.vertical, 10).background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 22))
            if model.asking != nil {
                Button("Stop", systemImage: "stop.circle.fill") { model.stopAsking() }.labelStyle(.iconOnly).font(.system(size: 34))
            } else {
                Button("Send", systemImage: "arrow.up.circle.fill") { send(model.draft) }.labelStyle(.iconOnly).font(.system(size: 34)).disabled(model.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 8).background(Color(.systemGroupedBackground))
    }
}
