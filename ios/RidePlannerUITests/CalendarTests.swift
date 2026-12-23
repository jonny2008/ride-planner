import XCTest

/// Goes through the real calendar permission, then checks that an event in the iPhone's calendar reaches the plan.
final class CalendarTests: XCTestCase {
    func testCalendarReachesThePlan() {
        continueAfterFailure = false
        let app = XCUIApplication(), system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        app.launchArguments = ["-demo", "-screen", "settings"]
        app.launch()
        let ask = app.buttons["Use my iPhone calendar"]
        XCTAssertTrue(ask.waitForExistence(timeout: 60))
        ask.tap()
        let allow = system.buttons["Allow Full Access"]
        XCTAssertTrue(allow.waitForExistence(timeout: 20))
        allow.tap()
        XCTAssertTrue(app.staticTexts["Calendars to plan around"].waitForExistence(timeout: 20))
        XCTAssertTrue(ask.waitForNonExistence(timeout: 20))

        // The demo adds “Dentist” to the simulator's calendar, tomorrow at 19:00.
        app.terminate()
        app.launchArguments = ["-demo", "-screen", "today"]
        app.launch()
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: .now)!
        app.tabBars.buttons["Week"].tap()
        if Calendar.current.component(.weekday, from: tomorrow) == 2 { app.buttons["Week after"].tap() }
        let day = tomorrow.formatted(.dateTime.day())
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", ", \(day), ")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        row.tap()
        XCTAssertTrue(app.staticTexts["Dentist"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.staticTexts["19:00 to 20:00"].exists)
    }
}
