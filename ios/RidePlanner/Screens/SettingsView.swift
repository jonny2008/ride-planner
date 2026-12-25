import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @AppStorage(Reminders.onKey) private var reminder = false
    @AppStorage(Reminders.timeKey) private var reminderTime = 450
    @State private var importing = false
    @State private var wiping = false

    var body: some View {
        NavigationStack {
            Page {
                if let settings = model.settings {
                    Section {
                        ForEach(settings.sources.filter { Services.onPhone.contains($0.id) || $0.stored }) { source in
                            NavigationLink { SourceView(id: source.id) } label: { LabeledContent(source.name, value: source.on ? source.error == nil ? "Connected" : "Needs attention" : source.borrowed ? "From your computer" : source.stored ? "Data kept" : "Not connected") }
                        }
                        NavigationLink { AIView() } label: { LabeledContent("AI coach", value: settings.ai.ready ? settings.ai.options.first { $0.id == settings.ai.provider }?.name ?? "" : "Not set up") }
                    } header: { Heading("Connections") } footer: { Footnote("Nothing from a connected service goes to an AI unless you switch it on.") }
                }
                calendars
                Section {
                    Toggle("Morning reminder", isOn: $reminder)
                    if reminder { DatePicker("Time", selection: Binding(get: { Clock.date(reminderTime) }, set: { reminderTime = Clock.minutes($0) }), displayedComponents: .hourAndMinute) }
                } footer: { Footnote("Shows that day’s session. It covers up to two weeks after you last opened the app.") }
                if let profile = model.settings?.profile {
                    Section(header: Heading("You")) {
                        NavigationLink("Your riding details") { ProfileView(profile: profile) }
                        NavigationLink("Weather, indoor riding and travel") { AroundView() }
                    }
                }
                Section {
                    NavigationLink { LinkView() } label: { LabeledContent("Sync with your computer", value: model.link?.on == true ? model.link?.error == nil ? "On" : "Not in reach" : "Off") }
                } footer: { Footnote("One plan on both, over your own Wi-Fi. No account is needed.") }
                Section {
                    Button("Bring my plan from the computer") { importing = true }
                    Button("Delete everything", role: .destructive) { wiping = true }
                } header: { Heading("Your data") } footer: { Footnote("Your plan and rides are stored on this iPhone, and your keys in its keychain. They are left out of iCloud backups. Bringing a plan over replaces the one here. The computer’s file holds sleep, heart, calendar and chat data in plain text, so send it by cable and delete it afterwards.") }
                Section { NavigationLink("The science") { ScienceView() } } footer: { Footnote("The recovery score is a simple rule made for this app. It is not a score from Garmin, or medical advice. Weather by [Open-Meteo.com](https://open-meteo.com/). Version \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "").") }
            }
            .navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task { await model.loadSettings() }
            .onChange(of: reminder) { Task { if reminder, !(await Reminders.ask()) { reminder = false; model.problem = "Notifications are off for \(Product.name). Turn them on in the Settings app first." }; await remind() } }
            .onChange(of: reminderTime) { Task { await remind() } }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in if case .success(let file) = result { Task { if await model.importPlan(file) { dismiss() } } } }
            .confirmationDialog("Delete your plan, rides, chat and keys from this iPhone? This can’t be undone. A linked computer keeps its own copy.", isPresented: $wiping, titleVisibility: .visible) { Button("Delete it all", role: .destructive) { Task { await model.wipe(); dismiss() } } }
        }
    }
    private func remind() async { if reminder { if model.plan?.thisWeek == false { await model.load() } else { await model.planReminders() } } else { Reminders.schedule([]) } }

    private var calendars: some View {
        Section {
            if model.calendarAllowed {
                ForEach(model.calendars) { choice in
                    Toggle(isOn: Binding(get: { choice.used }, set: { on in Task { await model.use(choice, on) } })) { VStack(alignment: .leading) { Text(choice.name); Text(choice.account).font(.note).foregroundStyle(Color.mute) } }
                }
                if model.calendars.isEmpty { Text("No calendars on this iPhone yet").foregroundStyle(Color.mute) }
            } else if model.calendarRefused {
                Button("Allow calendar access in Settings") { if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) } }
            } else { Button("Use my iPhone calendar") { Task { await model.askForCalendar() } } }
        } header: { Heading("Calendars to plan around") } footer: { Footnote("Any account on your iPhone works, including Outlook and Google. Add one in the Settings app, under Apps, Calendar, Calendar Accounts. The Outlook app’s own calendar only shows if that account is added there too. If you travel to work or university, an event’s place is only used to tell whether it’s away from home. The place isn’t saved or sent anywhere.") }
    }
}

enum Services {
    /// Polar and WHOOP sign in by sending a browser back to a computer, so they stay on the computer version for now.
    static let onPhone = ["garmin", "intervals"]
}

private struct SourceView: View {
    @Environment(AppModel.self) private var model
    let id: String
    @State private var key = ""
    @State private var removing = false

    var body: some View {
        Page {
            if let settings = model.settings, let source = settings.sources.first(where: { $0.id == id }) {
                let ai = settings.ai.options.first { $0.id == settings.ai.provider }
                if Services.onPhone.contains(id) { Section {
                    if model.syncing.contains(id) { HStack(spacing: 10) { ProgressView(); Text("Syncing") } } else if let error = source.error { Text(error).foregroundStyle(Color.hard) } else if source.on { Text(state(source)) }
                    if source.on { Button("Sync now") { Task { await model.sync(source) } }.disabled(model.syncing.contains(id)) }
                } footer: { Footnote(id == "garmin" ? "Reads your sleep, HRV and rides." : "Reads rides from other services, and can put your sessions on your Garmin or Wahoo. Rides that reached it from Strava or Garmin are skipped.") } } else { Section { Text("This data came over from your computer. \(source.name) can’t be connected on the iPhone yet.") } }
                if Services.onPhone.contains(id), !source.on || source.error != nil {
                    Section {
                        SecureField(id == "garmin" ? "Personal API key" : "API key", text: $key)
                        Button("Connect") { Task { if await model.connect(source, key: key) { key = "" } } }.disabled(key.isEmpty || model.syncing.contains(id))
                        Link(id == "garmin" ? "Make a key at Garmin Connect" : "Find your key at intervals.icu", destination: URL(string: id == "garmin" ? "https://connect.garmin.com/app/settings/personalApiToken" : "https://intervals.icu/settings")!)
                    } footer: { Footnote(id == "garmin" ? "The key is for your own, non-commercial use, and Garmin says not to share it." : "It is near the bottom, under Developer Settings.") }
                }
                if source.ai == "ask", source.on || source.stored {
                    Section {
                        Toggle("Let \(ai?.who ?? "the AI") use this", isOn: Binding(get: { source.sharing }, set: { on in Task { _ = await model.setting("POST", "/api/sources/\(id)/ai", ["on": on]) } })).disabled(ai?.garmin != true)
                    } footer: { Footnote(ai?.garmin == true ? "Off unless you turn it on, and off again if you change to another AI company. When off, the AI gets a plan worked out without this data." : "Not available with \(ai?.name ?? "this AI"), because what you send may be used for training. Groq, OpenAI and Claude can use it.") }
                }
                if id == "intervals", source.on { sending(settings.sent) }
                if source.on || source.stored { Section { Button("Disconnect and delete its data", role: .destructive) { removing = true } } }
            }
        }
        .navigationTitle(model.settings?.sources.first { $0.id == id }?.name ?? "").navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Its rides, sleep and HRV are deleted from this iPhone, with any chat that used them.", isPresented: $removing, titleVisibility: .visible) { Button("Disconnect", role: .destructive) { Task { _ = await model.setting("DELETE", "/api/sources/\(id)") } } }
    }
    private func state(_ s: Source) -> String {
        guard let ok = s.ok else { return "Saved, not synced yet." }
        let found = [s.nights.map { many($0, "night") }, s.rides.map { "\($0) new \($0 == 1 ? "activity" : "activities")" }].compactMap { $0 }.joined(separator: ", ")
        return "Synced \(Date(timeIntervalSince1970: ok / 1000).formatted(.relative(presentation: .named))). \(found)."
    }
    private func sending(_ sent: Sent) -> some View {
        Section {
            Button("Send my sessions now") { Task { if await model.setting("POST", "/api/send", [:]) { model.note = "Sent" } } }
            Toggle("Keep them up to date", isOn: Binding(get: { sent.auto }, set: { on in Task { _ = await model.setting("POST", "/api/send", ["auto": on]) } }))
            if let error = sent.error { Text(error).foregroundStyle(Color.hard) }
        } header: { Heading("Sessions on your bike computer") } footer: { Footnote("Sends this week and next. Connect Garmin or Wahoo in intervals.icu settings and tick “Upload planned workouts”. Use this on either your iPhone or your computer, not both, or they replace each other’s sessions.") }
    }
}

private struct AIView: View {
    @Environment(AppModel.self) private var model
    @State private var key = ""
    @State private var saving = false

    var body: some View {
        Page {
            if let ai = model.settings?.ai, let chosen = ai.options.first(where: { $0.id == ai.provider }) {
                Section {
                    Picker("AI", selection: Binding(get: { ai.provider }, set: { new in key = ""; Task { _ = await model.setting("POST", "/api/ai", ["provider": new]) } })) {
                        ForEach(ai.options) { option in VStack(alignment: .leading) { Text(option.name); Text(option.price).font(.note).foregroundStyle(Color.mute) }.tag(option.id) }
                    }
                    .pickerStyle(.inline).labelsHidden()
                } footer: { Footnote("Prices and limits were checked in December 2026 and can change.") }
                Section {
                    SecureField(chosen.key ? "Key saved" : "\(chosen.who) API key", text: $key)
                    Button("Save key") { saving = true; Task { if await model.setting("POST", "/api/ai", ["provider": chosen.id, "key": key]) { key = ""; model.note = "Key saved" }; saving = false } }.disabled(key.isEmpty || saving)
                    if chosen.key { Button("Remove key", role: .destructive) { Task { _ = await model.setting("POST", "/api/ai", ["provider": chosen.id, "key": ""]) } } } else if let url = URL(string: chosen.keys) { Link("Get your \(chosen.who) key", destination: url) }
                } footer: { Footnote("\(chosen.about) \(chosen.data)\n\nEach message sends \(chosen.who) your plan, goals, riding details, travel time and cycling there and back, calendar titles, check-in, recovery, training load, rides and recent chat. Each connected service has its own switch.") }
            }
        }
        .navigationTitle("AI coach").navigationBarTitleDisplayMode(.inline)
    }
}

private struct ProfileView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let profile: Profile
    @State private var ftp: Int?
    @State private var heart: Int?
    @State private var earliest = Date.now
    @State private var latest = Date.now
    @State private var prefer = "any"
    @State private var power = false

    var body: some View {
        Page {
            Section {
                LabeledContent("FTP in watts") { TextField("Not set", value: $ftp, format: .number).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                LabeledContent("Highest heart rate") { TextField("Not set", value: $heart, format: .number).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                Toggle("I have a power meter", isOn: $power)
            }
            Section(header: Heading("When you can ride")) {
                DatePicker("Earliest start", selection: $earliest, displayedComponents: .hourAndMinute)
                DatePicker("Latest finish", selection: $latest, displayedComponents: .hourAndMinute)
                Picker("Best time", selection: $prefer) { Text("Any time").tag("any"); Text("Mornings").tag("morning"); Text("Evenings").tag("evening") }
            }
        }
        .navigationTitle("Your riding details").navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Save", action: save) } }
        .onAppear { ftp = profile.ftp; heart = profile.maxHr; earliest = Clock.date(profile.earliest); latest = Clock.date(profile.latest); prefer = profile.prefer; power = profile.power }
    }
    private func save() {
        let from = Clock.minutes(earliest), to = Clock.minutes(latest)
        if to - from < 60 { model.problem = "Leave at least an hour between the earliest start and latest finish."; return }
        let fields: [String: Any] = ["ftp": ftp ?? NSNull(), "maxHr": heart ?? NSNull(), "earliest": Clock.time(from), "latest": Clock.time(to), "prefer": prefer, "power": power]
        Task { if await model.change(Op("profile", fields)) { await model.loadSettings(); dismiss() } }
    }
}

/// The simple settings. Each says underneath what it is doing to the week on screen, in words from the planning rules.
private struct AroundView: View {
    @Environment(AppModel.self) private var model
    @State private var town = ""
    @State private var found: [Place] = []

    var body: some View {
        Page {
            if let plan = model.plan {
                let me = plan.profile, travel = me.travel ?? 0
                Section {
                    if me.lat != nil { LabeledContent("Town", value: me.place.isEmpty ? "Set" : me.place) }
                    HStack { TextField("Search for a town", text: $town).onSubmit(search); Button("Search", action: search).disabled(town.count < 2) }
                    ForEach(found) { place in Button(place.name) { Task { if await put(["lat": place.lat, "lon": place.lon, "place": place.name]) { found = []; town = "" } } } }
                    if me.lat != nil { Button("Remove my town") { Task { await put(["lat": NSNull()]) } } }
                } header: { Heading("Where you live") } footer: { Footnote("\(effect(plan.around?.town)) What you type, and then the town’s rough position, go to Open-Meteo for the forecast. Without a town, daylight is for London.") }
                Section {
                    Picker("Ride outside in", selection: Binding(get: { me.wet ?? "light" }, set: { new in Task { await put(["wet": new]) } })) { Text("Dry weather only").tag("none"); Text("Up to light rain").tag("light"); Text("Any rain").tag("any") }
                    Toggle("Ride outside in the dark", isOn: Binding(get: { me.dark ?? false }, set: { on in Task { await put(["dark": on]) } }))
                } header: { Heading("Outside") } footer: { Footnote("\(effect(plan.around?.outside))") }
                Section {
                    Picker("Ride indoors", selection: Binding(get: { !me.trainer ? "no" : me.indoors == true ? "always" : "bad" }, set: { new in Task { await put(["trainer": new != "no", "indoors": new == "always"]) } })) { Text("I can’t").tag("no"); Text("When it’s bad outside").tag("bad"); Text("Always").tag("always") }
                    if me.trainer { Stepper(value: Binding(get: { me.indoorMax ?? 120 }, set: { new in Task { await put(["indoorMax": new]) } }), in: 60...300, step: 15) { LabeledContent("For up to", value: Clock.length(me.indoorMax ?? 120)) } }
                } header: { Heading("Indoors") } footer: { Footnote("\(effect(plan.around?.indoors))") }
                Section {
                    Picker("Longest weekday ride", selection: Binding(get: { me.weekdayMax ?? 0 }, set: { new in Task { await put(["weekdayMax": new]) } })) { Text("As long as my free time").tag(0); Text("Up to 45 minutes").tag(45); Text("Up to 1 hour").tag(60); Text("Up to 1 h 30 min").tag(90) }
                } header: { Heading("Weekdays") } footer: { Footnote("\(effect(plan.around?.weekday))") }
                Section {
                    Stepper(value: Binding(get: { travel }, set: { new in Task { await put(["travel": new]) } }), in: 0...180, step: 5) { LabeledContent("Each way", value: travel == 0 ? "Not set" : Clock.length(travel)) }
                    if travel > 0 { Toggle("I cycle there and back", isOn: Binding(get: { me.cycleIn ?? false }, set: { on in Task { await put(["cycleIn": on]) } })) }
                } header: { Heading("Work or university") } footer: { Footnote("\(effect(plan.around?.travel)) If you use the AI, it gets the settings on this page and the minutes you cycle on each day, but not your town.") }
            }
        }
        .navigationTitle("Planned around").navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .onDisappear { Task { await model.loadSettings() } }
    }
    private func effect(_ text: String?) -> String { text.map { $0 + "." } ?? "" }
    @discardableResult private func put(_ fields: [String: Any]) async -> Bool { await model.change(Op("profile", fields)) }
    private func search() { Task { found = await model.places(town); if found.isEmpty, model.problem == nil { model.problem = "No match. Try a bigger town nearby." } } }
}
