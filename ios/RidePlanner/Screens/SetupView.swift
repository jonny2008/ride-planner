import SwiftUI

struct SetupView: View {
    @Environment(AppModel.self) private var model
    @State private var aim = "ftp"
    @State private var event = ""
    @State private var date = Date.now.addingTimeInterval(84 * 86400)
    @State private var level = "some"
    @State private var hours = 6.0
    @State private var rest = 1
    @State private var power = false
    @State private var trainer = false
    @State private var ftp: Int?
    @State private var importing = false
    @State private var saving = false
    private let aims = [("ftp", "Get stronger", "Ride harder for longer", "bolt"), ("event", "An event", "A race, sportive or tour", "flag.checkered"), ("long", "Go further", "Build up to longer rides", "point.topleft.down.to.point.bottomright.curvepath"), ("hours", "Ride regularly", "Keep a steady habit", "calendar")]

    var body: some View {
        NavigationStack {
            Page {
                Section {
                    ForEach(aims, id: \.0) { id, title, text, icon in
                        Button { aim = id } label: {
                            HStack(spacing: 14) {
                                Image(systemName: icon).font(.title3).frame(width: 28).foregroundStyle(Color.ink)
                                VStack(alignment: .leading, spacing: 1) { Text(title).font(.strong); Text(text).font(.small).foregroundStyle(Color.mute) }
                                Spacer()
                                Image(systemName: aim == id ? "checkmark.circle.fill" : "circle").foregroundStyle(aim == id ? AnyShapeStyle(Color.ink) : AnyShapeStyle(Color.mute))
                            }
                            .contentShape(.rect).alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
                        }
                        .buttonStyle(.plain).accessibilityAddTraits(aim == id ? .isSelected : [])
                    }
                    if aim == "event" { TextField("Event name", text: $event); DatePicker("Date", selection: $date, in: Date.now..., displayedComponents: .date) }
                } header: { Heading("What are you riding for?") }
                Section(header: Heading("Your week")) {
                    Picker("I ride now", selection: $level) { Text("Not at the moment").tag("new"); Text("An hour or two a week").tag("some"); Text("3 to 5 hours a week").tag("often"); Text("6 hours or more").tag("lots") }
                    Stepper(value: $hours, in: 1...25, step: 0.5) { LabeledContent("Riding", value: "\(GoalText.number(hours)) hours") }
                    Stepper(value: $rest, in: 0...5) { LabeledContent("Rest", value: many(rest, "day")) }
                }
                Section {
                    Toggle("I have a power meter", isOn: $power)
                    Toggle("I can ride indoors", isOn: $trainer)
                    LabeledContent("FTP in watts") { TextField("Optional", value: $ftp, format: .number).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                } header: { Heading("Your riding") } footer: { Footnote("Leave FTP empty if you don’t know it. Sessions will use effort out of 10.") }
                Section {
                    if model.calendarAllowed { Label("Using your iPhone calendar", systemImage: "checkmark") } else { Button("Use my iPhone calendar", systemImage: "calendar.badge.plus") { Task { await model.askForCalendar() } }.disabled(model.calendarRefused) }
                } header: { Heading("Commitments") } footer: { Footnote(model.calendarRefused ? "Calendar access is off. You can turn it on in the Settings app, under Apps, \(Product.name)." : "Rides are planned around what is already in it. Your calendar is never changed.") }
                Section { Button("Bring my plan from the computer", systemImage: "square.and.arrow.down") { importing = true } } footer: { Footnote("On the computer, open Settings, press Download my data and send that file to your iPhone by cable. It holds health and calendar data in plain text, so delete it afterwards.") }
            }
            .safeAreaInset(edge: .bottom) {
                Button { save() } label: { Text("Make my week") }
                    .buttonStyle(.filledWide).disabled(saving).padding(16).background(Color.page)
            }
            .navigationTitle("Set up your plan")
            .scrollDismissesKeyboard(.interactively)
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in if case .success(let file) = result { Task { _ = await model.importPlan(file) } } }
        }
    }

    private func save() {
        if let ftp, !(80...500).contains(ftp) { model.problem = "FTP needs to be between 80 and 500 watts."; return }
        saving = true
        var ops = [Op("profile", ["ftp": ftp ?? NSNull(), "power": power, "trainer": trainer, "level": level] as [String: Any])]
        switch aim {
        case "ftp": ops.append(Op("add_goal", ftp.map { ["type": "ftp", "target": (Double($0) * 1.06).rounded()] } ?? ["type": "ftp"]))
        case "event": ops.append(Op("add_goal", ["type": "event", "name": event.isEmpty ? "My event" : event, "date": Dates.string(date)]))
        case "long": ops.append(Op("add_goal", ["type": "long", "target": max(1.5, (hours * 0.9).rounded() / 2)]))
        default: break
        }
        ops += [Op("add_goal", ["type": "hours", "target": hours]), Op("add_goal", ["type": "rest", "target": rest]), Op("finish_setup")]
        Task { await model.change(ops); model.dismissChanged(); saving = false }
    }
}
