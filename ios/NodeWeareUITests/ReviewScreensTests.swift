import XCTest

final class ReviewScreensTests: XCTestCase {
    private func capture(_ name: String, in app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testNativeDesktopCompanion() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--reset-vault"]
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["设备"].waitForExistence(timeout: 15))
        capture("01-devices", in: app)
        app.tabBars.buttons["Agent"].tap()
        capture("02-agents-empty", in: app)
        app.tabBars.buttons["活动"].tap()
        capture("03-activity-empty", in: app)
        app.tabBars.buttons["设备"].tap()
        let addComputer = app.navigationBars.buttons["添加电脑"].firstMatch
        XCTAssertTrue(addComputer.waitForExistence(timeout: 10), "Add-computer button did not appear")
        addComputer.tap()
        let link = app.secureTextFields["pair-link"]
        XCTAssertTrue(link.waitForExistence(timeout: 5))
        capture("04-pairing", in: app)
        // This is a public synthetic room key. It is only valid for the CI loopback fixture.
        link.tap()
        link.typeText("http://127.0.0.1:8790/m/#room=nw_fixture2026&key=KioqKioqKioqKioqKioqKioqKioqKioqKioqKioqKio")
        app.buttons["验证链接"].tap()
        XCTAssertTrue(app.buttons["确认指纹并连接"].waitForExistence(timeout: 5))
        capture("05-fingerprint", in: app)
        app.buttons["确认指纹并连接"].tap()
        XCTAssertTrue(app.staticTexts["已同步"].waitForExistence(timeout: 25))
        capture("06-connected-device", in: app)
        app.tabBars.buttons["Agent"].tap()
        let agent = app.descendants(matching: .any)["agent-fixture-sim"].firstMatch
        XCTAssertTrue(agent.waitForExistence(timeout: 10))
        capture("07-shared-agent", in: app)
        agent.tap()
        let composer = app.descendants(matching: .any)["chat-input"].firstMatch
        XCTAssertTrue(composer.waitForExistence(timeout: 5))
        composer.tap()
        composer.typeText("Summarize the demo.")
        app.buttons["发送"].tap()
        XCTAssertTrue(app.staticTexts["Fixture reply: Native E2EE chat is working."].waitForExistence(timeout: 20))
        capture("08-chat-reply", in: app)
        let back = app.navigationBars.buttons.element(boundBy: 0)
        if back.exists && back.isHittable { back.tap() }
        XCTAssertTrue(app.tabBars.buttons["活动"].waitForExistence(timeout: 5))
        app.tabBars.buttons["活动"].tap()
        // The tab's list (and its segmented filter) renders after the tab switch; tapping at once was flaky.
        let allRecords = app.buttons["全部记录"].firstMatch
        XCTAssertTrue(allRecords.waitForExistence(timeout: 10), "Activity filter did not appear")
        allRecords.tap()
        XCTAssertTrue(app.staticTexts["Sample workspace review"].waitForExistence(timeout: 5))
        capture("09-activity", in: app)
    }
}
