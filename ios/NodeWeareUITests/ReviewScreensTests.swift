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

    private func resolveButton(id: String, title: String, in app: XCUIApplication) -> XCUIElement {
        let byID = app.buttons[id].firstMatch
        if byID.exists { return byID }
        return app.buttons[title].firstMatch
    }

    func testNativeDesktopCompanion() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--reset-vault", "--skip-splash"]
        app.launch()

        // 1. Wait for 5-tab native Liquid Glass bar (设备 · Agent · 我 · 活动 · 设置)
        XCTAssertTrue(
            app.buttons["设备"].firstMatch.waitForExistence(timeout: 15) ||
            app.buttons["tab-devices"].firstMatch.waitForExistence(timeout: 2),
            "Liquid Glass 5-tab bar did not appear"
        )
        let tabDevices = resolveButton(id: "tab-devices", title: "设备", in: app)
        let tabAgents = resolveButton(id: "tab-agents", title: "Agent", in: app)
        let tabMe = resolveButton(id: "tab-me", title: "我", in: app)
        let tabActivity = resolveButton(id: "tab-activity", title: "活动", in: app)
        let tabSettings = resolveButton(id: "tab-settings", title: "设置", in: app)

        XCTAssertTrue(tabMe.exists, "Center '我' tab missing")
        XCTAssertTrue(tabSettings.exists, "Trailing '设置' tab missing")
        let devicesLogo = app.buttons["devices-interactive-logo"].firstMatch
        if waitForHittable(devicesLogo, timeout: 4) {
            devicesLogo.tap()
            usleep(250_000)
        }
        capture("01-devices", in: app)

        // 2. Regression check: Direct 1-tap jump from Tab 1 (设备) -> Tab 3 (我)
        tabMe.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["设备安全凭证"], timeout: 8), "Direct 1-tap jump from Tab 1 to Tab 3 (我) failed")
        usleep(450_000)
        capture("02-me-center", in: app)

        // 3. Direct jump from Tab 3 (我) -> Tab 5 (设置)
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

        // 5. Horizontal swipe from Tab 1 (设备) -> Tab 2 (Agent): the computer's conversations, live
        app.swipeLeft()
        let row = app.descendants(matching: .any)["live-conv-demo"].firstMatch
        if !waitForHittable(row, timeout: 4) {
            tabAgents.tap()
        }
        XCTAssertTrue(waitForHittable(row, timeout: 30), "Live conversation row did not appear")
        XCTAssertTrue(app.staticTexts["Tidy the demo folder"].exists, "Conversation title missing")
        usleep(450_000)
        capture("07-live-list", in: app)

        // 6. Watch that conversation: to-dos, steps and the streaming reply; then stop it from the phone
        row.tap()
        usleep(1_000_000)
        XCTAssertTrue(app.staticTexts["Fixture reply: live view is working."].waitForExistence(timeout: 20), "Live reply missing")
        XCTAssertTrue(app.staticTexts["Grouping files by type"].waitForExistence(timeout: 5), "Live to-do missing")
        usleep(450_000)
        capture("08-live-thread", in: app)
        let stop = app.buttons["live-stop"].firstMatch
        XCTAssertTrue(waitForHittable(stop, timeout: 6), "Stop button missing while the agent works")
        stop.tap()
        let confirm = app.buttons["确认停止"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 5), "Stop confirmation did not appear")
        confirm.tap()
        XCTAssertTrue(app.staticTexts["已停止"].waitForExistence(timeout: 12), "Stop did not reach the computer")
        usleep(300_000)
        capture("08b-live-stopped", in: app)

        let back = app.navigationBars.buttons.element(boundBy: 0)
        if back.exists && back.isHittable { back.tap() }

        // 7. Activity screen with localized Chinese badges
        XCTAssertTrue(waitForHittable(tabActivity, timeout: 8))
        tabActivity.tap()
        let allRecords = app.buttons["全部记录"].firstMatch
        XCTAssertTrue(waitForHittable(allRecords, timeout: 10), "Activity filter did not appear")
        allRecords.tap()
        XCTAssertTrue(app.staticTexts["Sample workspace review"].waitForExistence(timeout: 6))
        usleep(300_000)
        capture("09-activity", in: app)

        // 8. Dark mode + CN/JP/EN live language switcher check
        tabSettings.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["外观模式"], timeout: 8))
        let darkButton = resolveButton(id: "theme-dark", title: "黑夜", in: app)
        XCTAssertTrue(waitForHittable(darkButton, timeout: 6), "Dark mode segment not found")
        darkButton.tap()
        sleep(1)
        capture("10-settings-dark", in: app)

        // Verify instant CN -> JP -> EN -> CN switching
        let jpButton = resolveButton(id: "lang-jp", title: "日本語", in: app)
        XCTAssertTrue(waitForHittable(jpButton, timeout: 6), "Japanese language segment not found")
        jpButton.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["表示言語"], timeout: 15), "Japanese localization did not apply")
        usleep(300_000)
        capture("10b-settings-jp", in: app)

        let enButton = resolveButton(id: "lang-en", title: "EN", in: app)
        XCTAssertTrue(waitForHittable(enButton, timeout: 6), "English language segment not found")
        enButton.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["Language"], timeout: 15), "English localization did not apply")
        usleep(300_000)
        capture("10c-settings-en", in: app)

        let cnButton = resolveButton(id: "lang-cn", title: "中文", in: app)
        XCTAssertTrue(waitForHittable(cnButton, timeout: 6), "Chinese language segment not found")
        cnButton.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["显示语言"], timeout: 15), "Chinese localization restore failed")

        tabMe.tap()
        XCTAssertTrue(waitForHittable(app.staticTexts["设备安全凭证"], timeout: 8))
        usleep(450_000)
        capture("11-me-dark", in: app)

        // 9. Preview bare-triangle 120° curved spin + rack-focus Gaussian blur handoff
        tabSettings.tap()
        let replayBtn = app.buttons["replay-splash-button"].firstMatch
        if !replayBtn.isHittable {
            app.swipeUp()
        }
        XCTAssertTrue(waitForHittable(replayBtn, timeout: 8))
        replayBtn.tap()
        usleep(440_000)
        capture("12-splash-spin", in: app)
        usleep(860_000)
        capture("13-splash-rackfocus", in: app)
        sleep(1)
    }
}
