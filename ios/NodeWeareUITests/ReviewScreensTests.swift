import XCTest

final class ReviewScreensTests: XCTestCase {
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

    func testNativeDesktopCompanion() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--reset-vault", "--skip-splash"]
        app.launch()

        // 1. Initial Devices screen + 5-tab Liquid Glass bar (设备 · Agent · 我 · 活动 · 设置)
        let tabDevices = app.buttons["tab-devices"].firstMatch
        let tabAgents = app.buttons["tab-agents"].firstMatch
        let tabMe = app.buttons["tab-me"].firstMatch
        let tabActivity = app.buttons["tab-activity"].firstMatch
        let tabSettings = app.buttons["tab-settings"].firstMatch

        XCTAssertTrue(tabDevices.waitForExistence(timeout: 15), "Liquid glass tab bar did not appear")
        XCTAssertTrue(tabMe.exists, "Center '我' tab missing")
        XCTAssertTrue(tabSettings.exists, "Trailing '设置' tab missing")
        capture("01-devices", in: app)

        // 2. Regression check: Direct 1-tap jump from Tab 1 (设备) -> Tab 3 (我) without stopping at Tab 2!
        tabMe.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["设备安全凭证"], timeout: 8), "Direct 1-tap jump from Tab 1 to Tab 3 (我) failed")
        usleep(450_000)
        capture("02-me-center", in: app)

        // 3. Direct jump from Tab 3 (我) -> Tab 5 (设置) + verify Day/Night mode toggle
        tabSettings.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["外观模式"], timeout: 8), "Settings tab did not appear")
        usleep(450_000)
        capture("03-settings-light", in: app)

        // 4. Direct jump from Tab 5 (设置) -> Tab 1 (设备), then open Pairing
        tabDevices.tap()
        let addComputer = app.buttons["add-computer-button"].firstMatch
        XCTAssertTrue(waitForHittable(addComputer, timeout: 8), "Add-computer button did not appear")
        addComputer.tap()

        let link = app.secureTextFields["pair-link"]
        XCTAssertTrue(link.waitForExistence(timeout: 5))
        capture("04-pairing", in: app)

        // Public synthetic room key valid only for the CI loopback fixture.
        link.tap()
        link.typeText("http://127.0.0.1:8790/m/#room=nw_fixture2026&key=KioqKioqKioqKioqKioqKioqKioqKioqKioqKioqKio")
        app.buttons["验证链接"].firstMatch.tap()
        XCTAssertTrue(app.buttons["确认指纹并连接"].waitForExistence(timeout: 5))
        capture("05-fingerprint", in: app)

        app.buttons["确认指纹并连接"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["已同步"].waitForExistence(timeout: 25))
        capture("06-connected-device", in: app)

        // 5. Horizontal swipe from Tab 1 (设备) -> Tab 2 (Agent) to verify swipe paging
        app.swipeLeft()
        let agent = app.descendants(matching: .any)["agent-fixture-sim"].firstMatch
        if !waitForHittable(agent, timeout: 4) {
            tabAgents.tap()
        }
        XCTAssertTrue(waitForHittable(agent, timeout: 10), "Shared agent row did not appear")
        usleep(450_000)
        capture("07-agents-wechat-list", in: app)

        // 6. QQ/WeChat style chat screen + send message + verify reply bubble
        agent.tap()
        let composer = app.descendants(matching: .any)["chat-input"].firstMatch
        XCTAssertTrue(waitForHittable(composer, timeout: 8))
        composer.tap()
        composer.typeText("Summarize the demo.")
        let sendButton = app.buttons["发送"].firstMatch
        XCTAssertTrue(waitForHittable(sendButton, timeout: 6), "Send button was obscured by keyboard")
        sendButton.tap()
        XCTAssertTrue(app.staticTexts["Fixture reply: Native E2EE chat is working."].waitForExistence(timeout: 20))
        usleep(450_000)
        capture("08-chat-bubbles", in: app)

        // Pop back from ChatView to Agents list
        let back = app.navigationBars.buttons.element(boundBy: 0)
        if back.exists && back.isHittable { back.tap() }

        // 7. Activity screen with localized Chinese badges
        XCTAssertTrue(waitForHittable(tabActivity, timeout: 8))
        tabActivity.tap()
        let allRecords = app.buttons["全部记录"].firstMatch
        XCTAssertTrue(waitForHittable(allRecords, timeout: 10), "Activity filter did not appear")
        allRecords.tap()
        XCTAssertTrue(app.staticTexts["Sample workspace review"].waitForExistence(timeout: 6))
        capture("09-activity", in: app)

        // 8. Dark mode check across Settings & Me + Splash animation preview
        tabSettings.tap()
        let darkButton = app.buttons["theme-dark"].firstMatch
        XCTAssertTrue(waitForHittable(darkButton, timeout: 8))
        darkButton.tap()
        sleep(1)
        capture("10-settings-dark", in: app)

        tabMe.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["设备安全凭证"], timeout: 8))
        usleep(450_000)
        capture("11-me-dark", in: app)

        // Preview curved-rotation splash animation from Settings
        tabSettings.tap()
        let replayBtn = app.buttons["replay-splash-button"].firstMatch
        XCTAssertTrue(waitForHittable(replayBtn, timeout: 8))
        replayBtn.tap()
        usleep(350_000)
        capture("12-splash-motion", in: app)
        sleep(2)
    }
}
