# NodeWeare for iOS

Native SwiftUI companion for NodeWeare 2.2+. iOS / iPadOS 17 or later. The application uses
Apple Foundation WebSockets, CryptoKit, Security (Keychain), VisionKit and system SwiftUI
controls. It does not embed a WebView or require the legacy uni-app build.

## Run on macOS

1. Install Xcode and the XcodeGen project generator (`brew install xcodegen`).
2. In this directory run `xcodegen generate`, then `open NodeWeare.xcodeproj`.
3. Select the NodeWeare scheme and an iPhone or iPad simulator. Run (⌘R).
4. For a physical iPhone, attach the device, select your own signing team under Signing &
   Capabilities, and use a unique bundle identifier if necessary. Build and Run.
   No signing credentials or Apple Developer team are stored in this repository.

## Pairing and daily use

- On the desktop open NodeWeare → Connection → Trusted LAN mode (iOS pairing). The desktop
  restarts after confirmation. This opens **only** the encrypted relay and its status page;
  the administration interface remains loopback. Use only a trusted local network.
- In the desktop workspace show the pairing QR and compare the key fingerprint. In the
  iOS Devices tab choose Add, scan the QR or paste the pairing link, confirm the fingerprint.
- In the desktop settings, explicitly enable sharing for each supported text-chat Agent
  you want visible on the phone.
- The client saves up to twenty computers in the device-only Keychain; it handshakes with one
  selected computer at a time. Shared Agent chat, stop requests, activity history, reject
  pending approvals, and turning on away protection are available. Sensitive approval and
  disabling away protection stay on the desktop.
- Connection status is based on an encrypted reply echoing a fresh sync request ID and a
  completed snapshot. It does not mark a relay handshake alone as an online host.
- Text chat is live in the foreground. Sessions are held in memory (up to 60 messages per
  Agent), not automatically saved to disk or iCloud. Share/copy is explicit. Leaving the
  background or losing the connection marks unfinished replies as unconfirmed, without
  automatically resending requests. The desktop might still be processing.
- Pairing URLs must use a supported private LAN address, local hostname, or valid TLS relay.
  Public plain WebSockets are not accepted. No global ATS exception is configured.

## Verification

```sh
xcodegen generate
xcodebuild -project NodeWeare.xcodeproj -scheme NodeWeare \
  -destination 'platform=iOS Simulator,name=iPhone 16' test
```

Choose an installed simulator name with `xcrun simctl list devices available`. CI uses an
available iPhone automatically. The tests include a fixed synthetic AES-GCM/HMAC test
vector created using Node, matching the desktop wire format. The native target has not
been compiled or installed on the Windows development machine. A successful macOS CI
run and an actual trusted-LAN phone test are release gates.

## Release

- Test on iPhone and iPad, light/dark appearances, large Dynamic Type, camera denied/offline,
  interrupted chat, device switching, and reconnect after lock/unlock.
- Use Xcode Archive and owner-controlled Apple signing for distribution. TestFlight/App Store
  publishing, app review, signing, and Apple account setup are not performed by this project.
- The included privacy manifest declares no analytics or tracking in the native client.
  Review the final distribution, third-party model providers and App Store privacy questions
  before publishing. The shared room key is not a unique per-device identity; pairing only
  trusted devices remains essential.
