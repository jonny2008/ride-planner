import Charts
import SwiftUI
import UniformTypeIdentifiers

struct RidesView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false
    @State private var importing = false

    var body: some View {
        NavigationStack {
            List {
                if let list = model.rides {
                    if list.rides.isEmpty {
                        ContentUnavailableView { Label("No rides yet", systemImage: "bicycle") } description: { Text("Connect Garmin in Settings, import ride files or add one by hand.") } actions: { Button("Add a ride") { adding = true }.buttonStyle(.borderedProminent) }
                    } else {
                        if let trends = model.trends { TrendSections(trends: trends) }
                        Section("Rides") { ForEach(list.rides.prefix(200)) { row($0) } }
                    }
                } else { ProgressView().frame(maxWidth: .infinity) }
            }
            .navigationTitle("Rides").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Add", systemImage: "plus") {
                        Button("Add by hand", systemImage: "pencil") { adding = true }
                        Button("Import ride files", systemImage: "square.and.arrow.down") { importing = true }
                    }
                }
            }
            .task { await model.loadRides() }
            .refreshable { await model.loadRides() }
            .sheet(isPresented: $adding) { NewRide() }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.data], allowsMultipleSelection: true) { result in if case .success(let files) = result { Task { await model.importRides(files) } } }
        }
    }

    private func row(_ ride: Ride) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) { Text(ride.name).fontWeight(.semibold); Spacer(); Text(Dates.short(ride.date)).font(.subheadline).foregroundStyle(.secondary) }
            Text([["garmin": "Garmin", "intervals": "intervals.icu", "polar": "Polar"][ride.source], Clock.length(ride.min), ride.km.map { "\(GoalText.number($0)) km" }, "load \(ride.load) from \(ride.by)", ride.bike ? nil : "not a ride"].compactMap { $0 }.joined(separator: ", ")).font(.subheadline).foregroundStyle(.secondary)
            if let review = ride.review {
                if !review.isEmpty { Text(review).font(.subheadline) }
                Picker("How it felt", selection: Binding(get: { ride.effort ?? "" }, set: { effort in Task { await model.rate(ride, effort) } })) {
                    if ride.effort == nil { Text("Not set").tag("") }
                    Text("Easy").tag("easy"); Text("Steady").tag("steady"); Text("Hard").tag("hard")
                }
                .font(.subheadline)
            }
        }
        .swipeActions { Button("Remove", role: .destructive) { Task { await model.remove(ride) } } }
    }
}

private struct TrendSections: View {
    @Environment(AppModel.self) private var model
    let trends: Trends

    var body: some View {
        if let estimate = trends.ftp.estimate, abs(estimate.watts - (trends.ftp.now ?? 0)) >= 3 {
            Section {
                Text("Your best 20 minutes suggests an FTP of \(estimate.watts) W\(trends.ftp.now.map { ". You have \($0) W set" } ?? "").")
                NavigationLink("How close is it?") { TopicView(id: "ftp") }
                Button("Use \(estimate.watts) W") { Task { await model.useEstimate() } }
            }
        }
        if trends.series.count > 6 {
            Section("Fitness and fatigue") {
                Chart(trends.series) { point in
                    LineMark(x: .value("Day", Dates.date(point.date)), y: .value("Load", point.fitness), series: .value("Line", "Fitness")).foregroundStyle(by: .value("Line", "Fitness"))
                    LineMark(x: .value("Day", Dates.date(point.date)), y: .value("Load", point.fatigue), series: .value("Line", "Fatigue")).foregroundStyle(by: .value("Line", "Fatigue"))
                }
                .chartForegroundStyleScale(["Fitness": Color.fitness, "Fatigue": Color.fatigue])
                .frame(height: 170).padding(.vertical, 6)
                Text(trends.history < 42 ? "This needs six weeks of rides before it means much. You have \(many(trends.history, "day"))." : "Form is \(trends.form ?? 0). Below zero means you are carrying fatigue.").font(.footnote).foregroundStyle(.secondary)
                NavigationLink("What these can and can’t tell you") { TopicView(id: "load") }.font(.subheadline)
            }
        }
        nights("Sleep", "Hours", trends.days.filter { $0.sleep != nil }, \.sleep, note: nil)
        nights("HRV", "ms", trends.days.filter { $0.hrv != nil }, \.hrv, note: trends.hrvFrom.map { "From \($0)" })
    }
    @ViewBuilder private func nights(_ title: String, _ unit: String, _ days: [Trends.Night], _ value: KeyPath<Trends.Night, Double?>, note: String?) -> some View {
        if days.count > 6 {
            Section(title) {
                Chart(days) { PointMark(x: .value("Night", Dates.date($0.date)), y: .value(unit, $0[keyPath: value] ?? 0)).foregroundStyle(Color.fitness).symbolSize(24) }
                    .chartYScale(domain: .automatic(includesZero: false)).chartYAxisLabel(unit).frame(height: 130).padding(.vertical, 6)
                if let note { Text(note).font(.footnote).foregroundStyle(.secondary) }
            }
        }
    }
}

private struct NewRide: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var when = Date.now.addingTimeInterval(-7200)
    @State private var minutes = 60
    @State private var km: Double?
    @State private var heart: Int?
    @State private var effort = "steady"

    var body: some View {
        NavigationStack {
            Form {
                TextField("Name", text: $name)
                DatePicker("Started", selection: $when, in: ...Date.now)
                Stepper(value: $minutes, in: 5...1440, step: 5) { LabeledContent("Time", value: Clock.length(minutes)) }
                LabeledContent("Distance in km") { TextField("Optional", value: $km, format: .number).keyboardType(.decimalPad).multilineTextAlignment(.trailing) }
                LabeledContent("Average heart rate") { TextField("Optional", value: $heart, format: .number).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                Picker("How it felt", selection: $effort) { Text("Easy").tag("easy"); Text("Steady").tag("steady"); Text("Hard").tag("hard") }.pickerStyle(.segmented)
            }
            .navigationTitle("Add a ride").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        var fields: [String: Any] = ["name": name, "date": Dates.string(when), "time": Clock.time(Clock.minutes(when)), "min": minutes, "effort": effort]
                        if let km { fields["km"] = km }
                        if let heart { fields["hr"] = heart }
                        Task { if await model.addRide(fields) { dismiss() } }
                    }
                }
            }
        }
    }
}
