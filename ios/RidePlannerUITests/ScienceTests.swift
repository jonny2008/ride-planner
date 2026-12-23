import XCTest

/// Follows the link beside one of today's reasons to the studies behind it.
final class ScienceTests: XCTestCase {
    func testReasonLeadsToItsStudies() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-screen", "today"]
        app.launch()
        let link = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "The science behind")).firstMatch
        XCTAssertTrue(app.staticTexts["This morning"].waitForExistence(timeout: 60))
        for _ in 0..<5 where !link.isHittable { app.swipeUp() }
        XCTAssertTrue(link.isHittable)
        link.tap()
        XCTAssertTrue(app.staticTexts["What the app does"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.staticTexts["What we can’t be sure of"].exists)
    }
}
