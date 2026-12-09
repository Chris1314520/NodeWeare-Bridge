import XCTest

/// English screenshots for the README (`en-*` attachments). Runs before `ReviewScreensTests`
/// alphabetically, so the fixture conversation is still working when it is captured.
final class ReadmeScreensEnglishTests: XCTestCase {
    private func capture(_ name: String, in app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    @discardableResult
    private func waitForHittable(_ element: XCUIElement, timeout: TimeInterval = 10) -> Bool {
        let predicate = NSPredicate(format: "exists == true AND hittable == true")
        let exp = XCTNSPredicateExpectation(predicate: predicate, object: element)
        return XCTWaiter().wait(for: [exp], timeout: timeout) == .completed
    }

    func testEnglishReadmeScreens() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        // `-nw.language en` sets the @AppStorage language for this launch only (argument domain).
        app.launchArguments = ["--reset-vault", "--skip-splash", "-nw.language", "en", "-nw.appearance", "light", "-AppleLanguages", "(en)"]
        app.launch()

        let tabDevices = app.buttons["tab-devices"].firstMatch
        XCTAssertTrue(tabDevices.waitForExistence(timeout: 15), "Tab bar did not appear")
        usleep(500_000)
        capture("en-01-devices", in: app)

        // Pair with the CI loopback fixture (public synthetic key, valid only for the fixture).
        let addComputer = app.buttons["add-computer-button"].firstMatch
        XCTAssertTrue(waitForHittable(addComputer, timeout: 8))
        addComputer.tap()
        let link = app.secureTextFields["pair-link"]
        XCTAssertTrue(link.waitForExistence(timeout: 5))
        link.tap()
        link.typeText("http://127.0.0.1:8790/m/#room=nw_fixture2026&key=KioqKioqKioqKioqKioqKioqKioqKioqKioqKioqKio")
        app.buttons["Verify Link"].firstMatch.tap()
        let connect = app.buttons["Confirm & Connect"].firstMatch
        XCTAssertTrue(connect.waitForExistence(timeout: 5))
        usleep(300_000)
        capture("en-02-fingerprint", in: app)
        connect.tap()
        XCTAssertTrue(app.staticTexts["Synced"].waitForExistence(timeout: 25))

        // The computer's conversations, live.
        app.buttons["tab-agents"].firstMatch.tap()
        let row = app.descendants(matching: .any)["live-conv-demo"].firstMatch
        XCTAssertTrue(waitForHittable(row, timeout: 12), "Live conversation row did not appear")
        usleep(450_000)
        capture("en-03-live-list", in: app)

        row.tap()
        XCTAssertTrue(app.staticTexts["Fixture reply: live view is working."].waitForExistence(timeout: 15))
        usleep(450_000)
        capture("en-04-live-thread", in: app)
        let back = app.navigationBars.buttons.element(boundBy: 0)
        if back.exists && back.isHittable { back.tap() }

        let tabActivity = app.buttons["tab-activity"].firstMatch
        XCTAssertTrue(waitForHittable(tabActivity, timeout: 8))
        tabActivity.tap()
        usleep(800_000)
        capture("en-05-activity", in: app)

        // Dark screens: relaunch with dark appearance from the argument domain, so nothing is saved
        // into the app's defaults (the Chinese review test that runs next stays as it was).
        app.terminate()
        app.launchArguments = ["--skip-splash", "-nw.language", "en", "-nw.appearance", "dark", "-AppleLanguages", "(en)"]
        app.launch()
        let tabSettings = app.buttons["tab-settings"].firstMatch
        XCTAssertTrue(waitForHittable(tabSettings, timeout: 15))
        tabSettings.tap()
        usleep(900_000)
        capture("en-06-settings-dark", in: app)
        app.buttons["tab-agents"].firstMatch.tap()
        XCTAssertTrue(waitForHittable(app.descendants(matching: .any)["live-conv-demo"].firstMatch, timeout: 20))
        usleep(600_000)
        capture("en-07-live-list-dark", in: app)
    }
}
