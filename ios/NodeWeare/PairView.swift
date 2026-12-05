import SwiftUI
import Vision
import VisionKit
import AVFoundation
import UIKit

struct PairView: View {
    @EnvironmentObject var workspace: Workspace
    @Environment(\.dismiss) private var dismiss
    @State private var input = ""
    @State private var parsed: Pairing?
    @State private var scanning = false
    @State private var issue: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if DataScannerViewController.isSupported {
                        Button {
                            Task {
                                let allowed = await AVCaptureDevice.requestAccess(for: .video)
                                if allowed && DataScannerViewController.isAvailable { scanning = true }
                                else { issue = "无法使用相机，可以复制电脑的配对链接后粘贴。" }
                            }
                        } label: { Label("扫描二维码", systemImage: "qrcode.viewfinder").frame(minHeight: 44) }
                    }
                    SecureField("粘贴配对链接", text: $input)
                        .accessibilityIdentifier("pair-link")
                        .textContentType(.none).autocorrectionDisabled().textInputAutocapitalization(.never)
                        .onChange(of: input) { _, _ in parsed = nil; issue = nil }
                    Button("验证链接") { validate(input) }.disabled(input.isEmpty)
                    if let issue { Text(issue).font(.footnote).foregroundStyle(.red) }
                } header: { Text("从自己的电脑获取链接") }
                footer: {
                    Text("配对二维码包含密钥，请勿截图分享。只连接可信的局域网与中继。")
                }
                if let pair = parsed {
                    Section("核对电脑上的信息") {
                        LabeledContent("主机", value: pair.relay.host ?? "")
                        LabeledContent("指纹") { Text(pair.fingerprint).font(.caption.monospaced()) }
                        LabeledContent("连接", value: pair.relay.scheme == "wss" ? "TLS · E2EE" : "LAN · E2EE")
                        Button {
                            if workspace.add(pair) { input = ""; dismiss() }
                        } label: { Label("确认指纹并连接", systemImage: "lock.shield").frame(minHeight: 44) }
                    }
                }
            }
            .navigationTitle("添加电脑")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } } }
            .sheet(isPresented: $scanning) {
                NavigationStack {
                    ScannerView(onCode: { value in
                        scanning = false
                        validate(value)
                    }, onFailure: {
                        scanning = false
                        issue = "扫描不可用，请粘贴配对链接。"
                    })
                    .ignoresSafeArea(edges: .bottom)
                    .navigationTitle("扫描配对码")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { scanning = false } } }
                }
            }
        }
    }

    private func validate(_ value: String) {
        do { parsed = try Pairing.parse(value); issue = nil }
        catch { parsed = nil; issue = error.localizedDescription }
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
