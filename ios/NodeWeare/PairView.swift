import SwiftUI
import Vision
import VisionKit
import AVFoundation
import UIKit

struct PairView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang
    @State private var input = ""
    @State private var parsed: Pairing?
    @State private var scanning = false
    @State private var issue: String?

    var body: some View {
        let palette = AppPalette(scheme: scheme)

        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    ElevatedCard(padding: 18) {
                        VStack(alignment: .leading, spacing: 14) {
                            Text(lang.t("从自己的电脑获取配对码", jp: "PC からペアリングコードを取得", en: "Get Pairing Code from Your Computer"))
                                .font(.headline)
                                .foregroundStyle(palette.ink)

                            if DataScannerViewController.isSupported {
                                Button {
                                    Task {
                                        let allowed = await AVCaptureDevice.requestAccess(for: .video)
                                        if allowed && DataScannerViewController.isAvailable { scanning = true }
                                        else { issue = lang.t("无法使用相机，可以复制电脑的配对链接后粘贴。", jp: "カメラを利用できません。PC からペアリングリンクを貼り付けてください。", en: "Camera unavailable. Copy and paste the pairing link from your computer.") }
                                    }
                                } label: {
                                    Label(lang.t("扫描电脑二维码", jp: "PC の QR コードをスキャン", en: "Scan Computer QR Code"), systemImage: "qrcode.viewfinder")
                                        .font(.headline)
                                        .foregroundStyle(.white)
                                        .frame(maxWidth: .infinity, minHeight: 48)
                                        .background(palette.accent, in: RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous))
                                }
                                .buttonStyle(SpringPressButtonStyle(scale: 0.97))
                            }

                            SecureField(lang.t("粘贴配对链接", jp: "ペアリングリンクを貼り付け", en: "Paste pairing link"), text: $input)
                                .accessibilityIdentifier("pair-link")
                                .textContentType(.none)
                                .autocorrectionDisabled()
                                .textInputAutocapitalization(.never)
                                .padding(.horizontal, 14)
                                .frame(minHeight: 46)
                                .background(
                                    RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous)
                                        .fill(palette.surfaceMuted)
                                        .overlay(
                                            RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous)
                                                .strokeBorder(palette.hairline, lineWidth: 0.75)
                                        )
                                )
                                .onChange(of: input) { _, _ in
                                    parsed = nil
                                    issue = nil
                                }

                            Button {
                                validate(input)
                            } label: {
                                Text(lang.t("验证链接", jp: "リンクを検証", en: "Verify Link"))
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(input.isEmpty ? palette.inkTertiary : palette.accent)
                                    .frame(maxWidth: .infinity, minHeight: 44)
                                    .background(palette.accentSoft.opacity(input.isEmpty ? 0.45 : 1), in: RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous))
                            }
                            .buttonStyle(SpringPressButtonStyle(scale: 0.97))
                            .disabled(input.isEmpty)

                            if let issue {
                                Text(issue)
                                    .font(.footnote)
                                    .foregroundStyle(palette.redline)
                            }

                            Text(lang.t(
                                "配对二维码包含端到端加密密钥，请勿截图分享，仅连接你信任的电脑。",
                                jp: "QR コードには E2EE 暗号鍵が含まれます。共有せず信頼できる PC にのみ接続してください。",
                                en: "The pairing QR contains your E2EE key. Never share screenshots; only pair computers you trust."
                            ))
                                .font(.caption)
                                .foregroundStyle(palette.inkSecondary)
                        }
                    }

                    if let pair = parsed {
                        ElevatedCard(padding: 18) {
                            VStack(alignment: .leading, spacing: 12) {
                                Label(lang.t("核对电脑上的指纹信息", jp: "PC 側のフィンガープリントを確認", en: "Verify Desktop Fingerprint"), systemImage: "checkmark.shield.fill")
                                    .font(.headline)
                                    .foregroundStyle(palette.online)

                                HStack {
                                    Text(lang.t("主机", jp: "ホスト", en: "Host"))
                                        .font(.subheadline)
                                        .foregroundStyle(palette.inkSecondary)
                                    Spacer()
                                    Text(pair.relay.host ?? "")
                                        .font(.subheadline.monospaced())
                                        .foregroundStyle(palette.ink)
                                }

                                HStack {
                                    Text(lang.t("指纹", jp: "指紋", en: "Fingerprint"))
                                        .font(.subheadline)
                                        .foregroundStyle(palette.inkSecondary)
                                    Spacer()
                                    Text(pair.fingerprint)
                                        .font(.caption.monospaced())
                                        .foregroundStyle(palette.ink)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 4)
                                        .background(palette.surfaceMuted, in: Capsule())
                                }

                                HStack {
                                    Text(lang.t("传输通道", jp: "通信経路", en: "Transport"))
                                        .font(.subheadline)
                                        .foregroundStyle(palette.inkSecondary)
                                    Spacer()
                                    Text(pair.relay.scheme == "wss" ? "TLS · E2EE" : "LAN · E2EE")
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(palette.accent)
                                }

                                Button {
                                    if workspace.add(pair) {
                                        TactileHaptics.notification(.success)
                                        input = ""
                                        dismiss()
                                    }
                                } label: {
                                    Label(lang.t("确认指纹并连接", jp: "指紋を確認して接続", en: "Confirm & Connect"), systemImage: "lock.shield")
                                        .font(.headline)
                                        .foregroundStyle(.white)
                                        .frame(maxWidth: .infinity, minHeight: 48)
                                        .background(palette.accent, in: RoundedRectangle(cornerRadius: AppMetrics.controlRadius, style: .continuous))
                                }
                                .buttonStyle(SpringPressButtonStyle(scale: 0.97))
                                .padding(.top, 4)
                            }
                        }
                        .transition(.opacity.combined(with: .move(edge: .bottom)))
                    }
                }
                .padding(16)
            }
            .background(palette.canvas.ignoresSafeArea())
            .navigationTitle(lang.t("添加电脑", jp: "PC を追加", en: "Add Computer"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("取消", jp: "キャンセル", en: "Cancel")) { dismiss() }
                }
            }
            .sheet(isPresented: $scanning) {
                NavigationStack {
                    ScannerView(onCode: { value in
                        scanning = false
                        validate(value)
                    }, onFailure: {
                        scanning = false
                        issue = lang.t("扫描不可用，请粘贴配对链接。", jp: "スキャンを利用できません。リンクを貼り付けてください。", en: "Scanner unavailable. Please paste the pairing link.")
                    })
                    .ignoresSafeArea(edges: .bottom)
                    .navigationTitle(lang.t("扫描配对码", jp: "QR コードをスキャン", en: "Scan Pairing Code"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang.t("取消", jp: "キャンセル", en: "Cancel")) { scanning = false } } }
                }
            }
        }
    }

    private func validate(_ value: String) {
        withAnimation(AppMetrics.pillSpring) {
            do { parsed = try Pairing.parse(value); issue = nil }
            catch { parsed = nil; issue = error.localizedDescription }
        }
    }
}

struct ScannerView: UIViewControllerRepresentable {
    let onCode: (String) -> Void
    let onFailure: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }
    func makeUIViewController(context: Context) -> ScannerContainer {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                                qualityLevel: .balanced, recognizesMultipleItems: false,
                                                isHighFrameRateTrackingEnabled: false, isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        return ScannerContainer(scanner: scanner, onFailure: onFailure)
    }
    func updateUIViewController(_ uiViewController: ScannerContainer, context: Context) {}
    static func dismantleUIViewController(_ uiViewController: ScannerContainer, coordinator: Coordinator) { uiViewController.scanner.stopScanning() }

    final class ScannerContainer: UIViewController {
        let scanner: DataScannerViewController
        let onFailure: () -> Void
        init(scanner: DataScannerViewController, onFailure: @escaping () -> Void) {
            self.scanner = scanner
            self.onFailure = onFailure
            super.init(nibName: nil, bundle: nil)
        }
        required init?(coder: NSCoder) { return nil }
        override func viewDidLoad() {
            super.viewDidLoad()
            addChild(scanner)
            scanner.view.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(scanner.view)
            NSLayoutConstraint.activate([
                scanner.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                scanner.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                scanner.view.topAnchor.constraint(equalTo: view.topAnchor),
                scanner.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            ])
            scanner.didMove(toParent: self)
        }
        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            do { try scanner.startScanning() }
            catch { onFailure() }
        }
        override func viewWillDisappear(_ animated: Bool) {
            scanner.stopScanning()
            super.viewWillDisappear(animated)
        }
    }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let parent: ScannerView
        private var handled = false
        init(parent: ScannerView) { self.parent = parent }
        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !handled else { return }
            for item in addedItems {
                if case .barcode(let barcode) = item, let value = barcode.payloadStringValue {
                    handled = true; dataScanner.stopScanning(); parent.onCode(value); return
                }
            }
        }
        func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            if !handled { handled = true; parent.onFailure() }
        }
    }
}
