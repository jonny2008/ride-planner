import SwiftUI

@main
struct RidePlannerApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var phase

    init() { Fonts.start() }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .font(.text).foregroundStyle(Color.ink).tint(.hard)
                .task { await model.start(); if phase == .active { model.follow(true) } }
                .onChange(of: phase) { old, new in if new == .active, old != .active { Task { await model.comeBack() } }; if new == .active { model.follow(true) } else if new == .background { model.follow(false) } }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        Group {
            if let text = model.startProblem {
                ContentUnavailableView("\(Product.name) couldn’t start", systemImage: "exclamationmark.triangle", description: Text(text))
            } else if let plan = model.plan {
                if plan.setup { tabs } else { SetupView() }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.page)
            }
        }
        .alert("That didn’t work", isPresented: Binding(get: { model.problem != nil }, set: { if !$0 { model.problem = nil } })) { Button("OK") {} } message: { Text(model.problem ?? "") }
        .overlay(alignment: .top) { NoteBanner() }
    }

    private var tabs: some View {
        @Bindable var model = model
        return TabView(selection: $model.tab) {
            TodayView().tabItem { Label("Today", systemImage: "sun.max") }.tag(AppTab.today)
            WeekView().tabItem { Label("Week", systemImage: "calendar") }.tag(AppTab.week)
            CoachView().tabItem { Label("Coach", systemImage: "bubble.left.and.text.bubble.right") }.tag(AppTab.coach)
            RidesView().tabItem { Label("Rides", systemImage: "bicycle") }.tag(AppTab.rides)
        }
    }
}

/// A short “done” message that goes away by itself.
private struct NoteBanner: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ZStack {
            if let note = model.note {
                Text(note).font(.smallStrong).foregroundStyle(Color.page)
                    .padding(.horizontal, 18).padding(.vertical, 11).background(Color.ink, in: .rect(cornerRadius: 8))
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .task(id: note) { try? await Task.sleep(for: .seconds(3)); model.note = nil }
                    .accessibilityAddTraits(.isStaticText)
            }
        }
        .animation(.snappy, value: model.note)
    }
}
