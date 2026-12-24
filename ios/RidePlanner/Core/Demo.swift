#if DEBUG
import Foundation

/// Made-up data for the pictures and checks in .github/workflows/iphone.yml. Not in the app people install.
enum Demo {
    static let on = CommandLine.arguments.contains("-demo")
    static var screen: String { UserDefaults.standard.string(forKey: "screen") ?? "" }

    @MainActor static func fill(_ model: AppModel) async {
        guard screen != "setup" else { print("DEMO ready"); return }
        await model.load()
        guard let today = model.plan?.today else { print("DEMO FAIL no plan"); return }
        func busy(_ day: Int, _ title: String, _ from: String, _ to: String, _ draining: Bool = false) -> Op { Op("add_event", ["date": Dates.add(day, to: today), "title": title, "start": from, "end": to, "draining": draining]) }
        await model.change([
            Op("profile", ["ftp": 240, "power": true, "trainer": true]), Op("add_goal", ["type": "event", "name": "Spring sportive", "date": Dates.add(80, to: today)]), Op("add_goal", ["type": "hours", "target": 7]), Op("add_goal", ["type": "rest", "target": 1]), Op("add_goal", ["type": "strength", "target": 1]),
            busy(0, "Lectures", "09:00", "13:00"), busy(1, "Lab", "10:00", "16:00"), busy(2, "Exam", "09:30", "12:30", true), busy(3, "Work", "09:00", "17:00"), busy(4, "Family lunch", "12:00", "15:00"),
            Op("checkin", ["sleep": 7.5, "hrv": "balanced", "legs": "ok"]), Op("finish_setup"),
        ])
        for n in 1...30 where n % 7 != 0 && n % 3 != 0 { _ = await model.addRide(["name": n % 4 == 0 ? "Hill loop" : "Morning loop", "date": Dates.add(-n, to: today), "time": "07:30", "min": 50 + n * 7 % 60, "km": Double(20 + n), "effort": n % 4 == 0 ? "hard" : "steady"]) }
        model.dismissChanged()
        await check(model)
        if screen == "tired" { // a bad night, with the lines timed the way an iPhone runs them
            await model.change(Op("checkin", ["sleep": 4.5, "legs": "heavy"]))
            struct Answer: Decodable { let links: [Connection]? }
            let clock = ContinuousClock(); var answer: Answer?
            let took = await clock.measure { answer = try? await model.send("GET", "/phone/links?ref=\(model.plan?.links?.ref ?? 0)") }
            print("DEMO lines took", took, answer?.links?.contains(where: \.turned) == true ? "ok" : "FAIL")
        }
        model.tab = AppTab(rawValue: screen) ?? .today
        if screen == "chat" {
            model.tab = .coach
            model.show([
                Message(id: 1, who: "me", text: "I have an exam on Friday, keep Thursday easy"),
                Message(id: 2, who: "ai", text: "Good luck with it. I’d make Thursday a short recovery spin and mark the exam as draining, so nothing hard lands on Friday.", state: "open", notes: ["Thursday fixed: Recovery spin, 40 min", "Exam marked as draining"], moves: [Move(day: "Thursday", to: "Recovery spin, 40 min"), Move(day: "Saturday", to: "Threshold, 1 h 5 min")]),
            ])
        }
        print("DEMO ready")
        fflush(stdout)
    }

    /// The parts that only exist on a real system: keychain, network and planning speed.
    @MainActor private static func check(_ model: AppModel) async {
        let old = Keychain.read()
        print("DEMO keychain", Keychain.write(#"{"check":"é"}"#) && Keychain.read() == #"{"check":"é"}"# ? "ok" : "FAIL")
        _ = Keychain.write(old)
        // Town search is a live service, so one missed answer isn't held against the app. Each miss is printed with its reason.
        let clock = ContinuousClock()
        var reached = false
        for attempt in 1...3 where !reached {
            let took = await clock.measure { reached = !(await model.places("Leeds")).isEmpty }
            if !reached { print("DEMO network missed, try", attempt, "after", took, model.problem ?? "no towns found"); try? await Task.sleep(for: .seconds(3)) }
            model.problem = nil
        }
        print("DEMO network", reached ? "ok" : "FAIL")
        let time = await clock.measure { await model.change(Op("checkin", ["sleep": 6.5])) }
        print("DEMO one change took", time, model.plan?.check.sleep == 6.5 ? "ok" : "FAIL")
        await model.change(Op("checkin", ["sleep": 7.5]))
        model.dismissChanged()
        if model.calendarAllowed {
            do {
                let start = Calendar.current.startOfDay(for: .now).addingTimeInterval(86400 + 19 * 3600)
                func found() async -> Event? { await model.comeBack(); await model.load(Dates.string(start)); return model.plan?.days.flatMap(\.events).first { $0.title == "Dentist" } }
                if await found() == nil { try model.calendarForChecks.addForChecks("Dentist", at: "High Street", from: start, to: start.addingTimeInterval(3600)) }
                let found = await found()
                print("DEMO calendar", found?.start == 1140 && found?.away == true ? "ok" : "FAIL")
                await model.load()
            } catch { print("DEMO calendar FAIL", error) }
        } else { print("DEMO calendar not checked, access", model.calendarAllowed) }
        print("DEMO rides", model.rides?.rides.count ?? 0, "plan", model.plan?.days.count == 7 ? "ok" : "FAIL")
    }
}
#endif
