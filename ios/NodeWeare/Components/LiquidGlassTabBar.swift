import SwiftUI
import UIKit

/// Floating 5-Tab Liquid Glass Bar:
/// - On iOS 26+ (Xcode 26 SDK): uses Apple's genuine UIGlassEffect + UISegmentedControl
///   (_UILiquidLensView hardware refraction, chromatic dispersion, touch-down lens expansion,
///   and CADisplayLink accent masking, adapted from MIT ryanashcraft/FabBar).
/// - On iOS 17-18: uses our Metal-shader optical LiquidGlassLens fallback.
struct LiquidGlassTabBar: View {
    let selectedTab: AppTab
    let pageProgress: CGFloat
    let pendingApprovals: Int
    let onSelect: (AppTab) -> Void
    let onLiveScrub: (CGFloat?) -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            NativeIOS26GlassTabBar(
                selectedTab: selectedTab,
                pendingApprovals: pendingApprovals,
                isDark: scheme == .dark,
                language: lang,
                onSelect: onSelect
            )
            .frame(height: AppMetrics.tabBarHeight)
            .padding(.horizontal, 14)
            .padding(.bottom, 6)
        } else {
            FallbackMetalGlassTabBar(
                selectedTab: selectedTab,
                pageProgress: pageProgress,
                pendingApprovals: pendingApprovals,
                onSelect: onSelect,
                onLiveScrub: onLiveScrub
            )
        }
        #else
        FallbackMetalGlassTabBar(
            selectedTab: selectedTab,
            pageProgress: pageProgress,
            pendingApprovals: pendingApprovals,
            onSelect: onSelect,
            onLiveScrub: onLiveScrub
        )
        #endif
    }
}

// MARK: - Genuine iOS 26 Hardware Liquid Glass Tab Bar (adapted from MIT FabBar)

#if compiler(>=6.2)
@available(iOS 26.0, *)
private struct NativeIOS26GlassTabBar: UIViewRepresentable {
    let selectedTab: AppTab
    let pendingApprovals: Int
    let isDark: Bool
    let language: AppLanguage
    let onSelect: (AppTab) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(parent: self)
    }

    func makeUIView(context: Context) -> NativeGlassTabContainerView {
        let tabs = AppTab.allCases
        let control = NodeWeareTabSegmentedControl(items: tabs.map { $0.title(for: language) })
        control.showsLargeContentViewer = false
        control.selectedSegmentIndex = selectedTab.rawValue
        control.addTarget(
            context.coordinator,
            action: #selector(Coordinator.segmentChanged(_:)),
            for: .valueChanged
        )
        let container = NativeGlassTabContainerView(segmentedControl: control)
        configureTabs(on: control, isDark: isDark, pendingApprovals: pendingApprovals, language: language)
        return container
    }

    func updateUIView(_ uiView: NativeGlassTabContainerView, context: Context) {
        context.coordinator.parent = self
        uiView.overrideUserInterfaceStyle = isDark ? .dark : .light
        let control = uiView.segmentedControl
        let palette = AppPalette(scheme: isDark ? .dark : .light)
        control.activeTintColor = UIColor(palette.accent)
        control.inactiveTintColor = UIColor(palette.inkSecondary)
        control.selectedSegmentTintColor = isDark
            ? UIColor.white.withAlphaComponent(0.14)
            : UIColor.black.withAlphaComponent(0.06)

        if context.coordinator.lastPendingApprovals != pendingApprovals || context.coordinator.lastLanguage != language {
            context.coordinator.lastPendingApprovals = pendingApprovals
            context.coordinator.lastLanguage = language
            configureTabs(on: control, isDark: isDark, pendingApprovals: pendingApprovals, language: language)
        }

        if !control.isTrackingTouch && control.selectedSegmentIndex != selectedTab.rawValue {
            control.selectedSegmentIndex = selectedTab.rawValue
            control.refreshIndicatorMasks()
        }
    }

    private func configureTabs(
        on control: NodeWeareTabSegmentedControl,
        isDark: Bool,
        pendingApprovals: Int,
        language: AppLanguage
    ) {
        let tabs = AppTab.allCases
        let palette = AppPalette(scheme: isDark ? .dark : .light)
        for (idx, tab) in tabs.enumerated() {
            control.setTitle(tab.title(for: language), forSegmentAt: idx)
            control.setWidth(0, forSegmentAt: idx)
        }
        let baseViews = tabs.map { tab in
            NativeTabItemContentView(
                title: tab.title(for: language),
                symbolName: tab.symbol,
                badgeCount: tab == .activity ? pendingApprovals : 0,
                badgeColor: UIColor(palette.redline)
            )
        }
        let accentViews = tabs.map { tab in
            NativeTabItemContentView(
                title: tab.title(for: language),
                symbolName: tab.activeSymbol,
                badgeCount: tab == .activity ? pendingApprovals : 0,
                badgeColor: UIColor(palette.redline)
            )
        }
        control.currentLanguage = language
        control.activeTintColor = UIColor(palette.accent)
        control.inactiveTintColor = UIColor(palette.inkSecondary)
        control.configureContentViews(baseViews, accent: accentViews)
    }

    @MainActor
    final class Coordinator: NSObject {
        var parent: NativeIOS26GlassTabBar
        var lastPendingApprovals: Int
        var lastLanguage: AppLanguage

        init(parent: NativeIOS26GlassTabBar) {
            self.parent = parent
            self.lastPendingApprovals = parent.pendingApprovals
            self.lastLanguage = parent.language
        }

        @objc func segmentChanged(_ control: UISegmentedControl) {
            let idx = control.selectedSegmentIndex
            if let tab = AppTab(rawValue: idx) {
                TactileHaptics.impact(.light, intensity: 0.6)
                parent.onSelect(tab)
            }
        }
    }
}

@available(iOS 26.0, *)
private final class NativeGlassTabContainerView: UIView {
    let glassEffectView: UIVisualEffectView
    let segmentedControl: NodeWeareTabSegmentedControl

    init(segmentedControl: NodeWeareTabSegmentedControl) {
        self.segmentedControl = segmentedControl
        let effect = UIGlassEffect()
        effect.isInteractive = true
        self.glassEffectView = UIVisualEffectView(effect: effect)
        super.init(frame: .zero)

        glassEffectView.translatesAutoresizingMaskIntoConstraints = false
        segmentedControl.translatesAutoresizingMaskIntoConstraints = false
        addSubview(glassEffectView)
        glassEffectView.contentView.addSubview(segmentedControl)

        let pad: CGFloat = 3
        NSLayoutConstraint.activate([
            glassEffectView.leadingAnchor.constraint(equalTo: leadingAnchor),
            glassEffectView.trailingAnchor.constraint(equalTo: trailingAnchor),
            glassEffectView.topAnchor.constraint(equalTo: topAnchor),
            glassEffectView.bottomAnchor.constraint(equalTo: bottomAnchor),

            segmentedControl.leadingAnchor.constraint(equalTo: glassEffectView.contentView.leadingAnchor, constant: pad),
            segmentedControl.trailingAnchor.constraint(equalTo: glassEffectView.contentView.trailingAnchor, constant: -pad),
            segmentedControl.topAnchor.constraint(equalTo: glassEffectView.contentView.topAnchor, constant: pad),
            segmentedControl.bottomAnchor.constraint(equalTo: glassEffectView.contentView.bottomAnchor, constant: -(pad + 1)),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        glassEffectView.cornerConfiguration = .capsule()
    }
}

@available(iOS 26.0, *)
@MainActor
private final class NodeWeareTabSegmentedControl: UISegmentedControl {
    private static let baseTag = 7_777
    private static let accentTag = 7_778

    private var originalIndex: Int?
    private(set) var isTrackingTouch = false
    private var contentViews: [NativeTabItemContentView] = []
    private var accentViews: [NativeTabItemContentView] = []
    private var displayLink: CADisplayLink?
    private var displayLinkProxy: GlassDisplayLinkProxy?
    private var lastIndicatorRect: CGRect = .zero
    private var stableFrames = 0
    private weak var cachedIndicator: UIView?

    var currentLanguage: AppLanguage = .cn
    var activeTintColor: UIColor = .systemBlue { didSet { applyColors() } }
    var inactiveTintColor: UIColor = .secondaryLabel { didSet { applyColors() } }

    override init(items: [Any]?) {
        super.init(items: items)
        accessibilityTraits = .tabBar
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        wakeDisplayLink()
        for subview in subviews where subview is UIImageView {
            subview.alpha = 0
        }
        hideLabels(in: self)
        injectIfNeeded()
        applyColors()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            startDisplayLink()
        } else {
            stopDisplayLink()
        }
    }

    override func didAddSubview(_ subview: UIView) {
        super.didAddSubview(subview)
        hideLabels(in: subview)
    }

    func refreshIndicatorMasks() {
        wakeDisplayLink()
        updateAccentMasks()
    }

    func configureContentViews(_ base: [NativeTabItemContentView], accent: [NativeTabItemContentView]) {
        cachedIndicator = nil
        for seg in findSegmentViews() {
            seg.viewWithTag(Self.baseTag)?.removeFromSuperview()
            seg.viewWithTag(Self.accentTag)?.removeFromSuperview()
        }
        contentViews = base
        accentViews = accent
        setNeedsLayout()
        if bounds.width > 1 {
            layoutIfNeeded()
            refreshIndicatorMasks()
        }
    }

    private func injectIfNeeded() {
        guard bounds.width > 1 else { return }
        let segments = findSegmentViews()
        guard segments.count == contentViews.count,
              segments.count == accentViews.count,
              segments.allSatisfy({ $0.frame.width > 1 }),
              let firstSeg = segments.first,
              let lastSeg = segments.last,
              firstSeg.frame.origin.x < lastSeg.frame.origin.x else { return }

        for (index, segment) in segments.enumerated() {
            let tab = AppTab.allCases[index]
            segment.accessibilityIdentifier = tab.accessibilityID
            segment.accessibilityLabel = tab.title(for: currentLanguage)

            if segment.viewWithTag(Self.baseTag) == nil {
                let view = contentViews[index]
                view.tag = Self.baseTag
                view.translatesAutoresizingMaskIntoConstraints = false
                segment.addSubview(view)
                NSLayoutConstraint.activate([
                    view.centerXAnchor.constraint(equalTo: segment.centerXAnchor),
                    view.centerYAnchor.constraint(equalTo: segment.centerYAnchor),
                    view.widthAnchor.constraint(equalToConstant: view.intrinsicContentSize.width),
                    view.heightAnchor.constraint(equalToConstant: view.intrinsicContentSize.height),
                ])
            }
            if segment.viewWithTag(Self.accentTag) == nil {
                let view = accentViews[index]
                view.tag = Self.accentTag
                view.translatesAutoresizingMaskIntoConstraints = false
                segment.addSubview(view)
                NSLayoutConstraint.activate([
                    view.centerXAnchor.constraint(equalTo: segment.centerXAnchor),
                    view.centerYAnchor.constraint(equalTo: segment.centerYAnchor),
                    view.widthAnchor.constraint(equalToConstant: view.intrinsicContentSize.width),
                    view.heightAnchor.constraint(equalToConstant: view.intrinsicContentSize.height),
                ])
                let mask = CAShapeLayer()
                mask.path = UIBezierPath(rect: .zero).cgPath
                view.layer.mask = mask
            }
        }
    }

    private func applyColors() {
        for v in contentViews { v.tintColor = inactiveTintColor }
        for v in accentViews { v.tintColor = activeTintColor }
    }

    private func findSegmentViews() -> [UIView] {
        var found: [UIView] = []
        func walk(_ view: UIView) {
            for sub in view.subviews {
                if String(describing: type(of: sub)) == "UISegment" {
                    found.append(sub)
                } else {
                    walk(sub)
                }
            }
        }
        walk(self)
        return found.sorted { $0.frame.origin.x < $1.frame.origin.x }
    }

    private func hideLabels(in view: UIView) {
        if let label = view as? UILabel,
           label.superview?.tag != Self.baseTag,
           label.superview?.tag != Self.accentTag {
            label.isHidden = true
        }
        for sub in view.subviews { hideLabels(in: sub) }
    }

    private func startDisplayLink() {
        guard displayLink == nil else { return }
        let proxy = GlassDisplayLinkProxy(control: self)
        displayLinkProxy = proxy
        displayLink = CADisplayLink(target: proxy, selector: #selector(GlassDisplayLinkProxy.tick))
        displayLink?.add(to: .main, forMode: .common)
    }

    private func stopDisplayLink() {
        displayLink?.invalidate()
        displayLink = nil
        displayLinkProxy = nil
    }

    private func wakeDisplayLink() {
        displayLink?.isPaused = false
        stableFrames = 0
    }

    private func findIndicatorView() -> UIView? {
        func search(_ view: UIView, named name: String) -> UIView? {
            for sub in view.subviews {
                if String(describing: type(of: sub)) == name { return sub }
                if let hit = search(sub, named: name) { return hit }
            }
            return nil
        }
        if let lens = search(self, named: "_UILiquidLensView") { return lens }
        let segments = findSegmentViews()
        guard let container = segments.first?.superview, let wrapper = container.superview else { return nil }
        return wrapper.subviews.first { $0 !== container && !$0.subviews.isEmpty }
    }

    private func currentIndicatorRect() -> CGRect {
        if cachedIndicator == nil { cachedIndicator = findIndicatorView() }
        if let indicator = cachedIndicator {
            let pres = indicator.layer.presentation() ?? indicator.layer
            let selfPres = layer.presentation() ?? layer
            return selfPres.convert(pres.bounds, from: pres)
        }
        let segments = findSegmentViews()
        if selectedSegmentIndex >= 0, selectedSegmentIndex < segments.count {
            return segments[selectedSegmentIndex].frame
        }
        return .zero
    }

    fileprivate func updateAccentMasks() {
        let rect = currentIndicatorRect()
        if rect == lastIndicatorRect {
            stableFrames += 1
            if stableFrames >= 4 {
                displayLink?.isPaused = true
                return
            }
        } else {
            stableFrames = 0
            lastIndicatorRect = rect
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        let selfPres = layer.presentation() ?? layer
        for (idx, accentView) in accentViews.enumerated() where idx < contentViews.count {
            let baseView = contentViews[idx]
            let accPres = accentView.layer.presentation() ?? accentView.layer
            let localBounds = selfPres.convert(accPres.bounds, from: accPres)
            let localIndicator = CGRect(
                x: rect.origin.x - localBounds.origin.x,
                y: rect.origin.y - localBounds.origin.y,
                width: rect.width,
                height: rect.height
            )
            let capsule = UIBezierPath(roundedRect: localIndicator, cornerRadius: max(rect.height / 2, 1))
            let accentMask = (accentView.layer.mask as? CAShapeLayer) ?? {
                let m = CAShapeLayer()
                accentView.layer.mask = m
                return m
            }()
            accentMask.path = capsule.cgPath

            if rect.intersects(localBounds) {
                let baseMask = (baseView.layer.mask as? CAShapeLayer) ?? {
                    let m = CAShapeLayer()
                    baseView.layer.mask = m
                    return m
                }()
                let cutout = UIBezierPath(rect: baseView.bounds)
                cutout.append(capsule)
                baseMask.fillRule = .evenOdd
                baseMask.path = cutout.cgPath
            } else {
                baseView.layer.mask = nil
            }
        }
        CATransaction.commit()
    }

    private func segmentIndex(at point: CGPoint) -> Int {
        guard numberOfSegments > 0 else { return 0 }
        let w = bounds.width / CGFloat(numberOfSegments)
        return min(max(Int(point.x / max(w, 1)), 0), numberOfSegments - 1)
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let touch = touches.first else { super.touchesBegan(touches, with: event); return }
        isTrackingTouch = true
        wakeDisplayLink()
        let idx = segmentIndex(at: touch.location(in: self))
        if !traitCollection.preferredContentSizeCategory.isAccessibilityCategory {
            originalIndex = selectedSegmentIndex
            selectedSegmentIndex = idx
        }
        super.touchesBegan(touches, with: event)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        guard let touch = touches.first else { super.touchesMoved(touches, with: event); return }
        wakeDisplayLink()
        let idx = segmentIndex(at: touch.location(in: self))
        if !traitCollection.preferredContentSizeCategory.isAccessibilityCategory && selectedSegmentIndex != idx {
            selectedSegmentIndex = idx
            TactileHaptics.selection()
        }
        super.touchesMoved(touches, with: event)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        isTrackingTouch = false
        wakeDisplayLink()
        if !traitCollection.preferredContentSizeCategory.isAccessibilityCategory, let orig = originalIndex {
            if selectedSegmentIndex != orig {
                sendActions(for: .valueChanged)
            }
        }
        originalIndex = nil
        super.touchesEnded(touches, with: event)
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        isTrackingTouch = false
        wakeDisplayLink()
        if !traitCollection.preferredContentSizeCategory.isAccessibilityCategory, let orig = originalIndex {
            selectedSegmentIndex = orig
        }
        originalIndex = nil
        super.touchesCancelled(touches, with: event)
    }
}

@available(iOS 26.0, *)
@MainActor
private final class GlassDisplayLinkProxy: NSObject {
    weak var control: NodeWeareTabSegmentedControl?
    init(control: NodeWeareTabSegmentedControl) { self.control = control }
    @objc func tick(_ link: CADisplayLink) {
        guard let control else { link.invalidate(); return }
        control.updateAccentMasks()
    }
}

@available(iOS 26.0, *)
@objc(NodeWeareTabItemContentView)
private final class NativeTabItemContentView: UIView {
    private let title: String
    private let symbolName: String
    private let badgeCount: Int
    private let badgeColor: UIColor

    private let font = UIFont.systemFont(ofSize: 10, weight: .semibold)
    private let iconBoxHeight: CGFloat = 26

    init(title: String, symbolName: String, badgeCount: Int, badgeColor: UIColor) {
        self.title = title
        self.symbolName = symbolName
        self.badgeCount = badgeCount
        self.badgeColor = badgeColor
        super.init(frame: .zero)
        isOpaque = false
        isUserInteractionEnabled = false
        contentMode = .redraw
    }

    required init?(coder: NSCoder) {
        self.title = coder.decodeObject(forKey: "title") as? String ?? ""
        self.symbolName = coder.decodeObject(forKey: "symbolName") as? String ?? ""
        self.badgeCount = 0
        self.badgeColor = .systemRed
        super.init(coder: coder)
        isHidden = true
    }

    override func encode(with coder: NSCoder) {
        super.encode(with: coder)
        coder.encode(title, forKey: "title")
        coder.encode(symbolName, forKey: "symbolName")
    }

    override func tintColorDidChange() {
        super.tintColorDidChange()
        setNeedsDisplay()
    }

    override var intrinsicContentSize: CGSize {
        let textSize = (title as NSString).size(withAttributes: [.font: font])
        let icon = loadIcon()
        return CGSize(width: max(icon?.size.width ?? 0, textSize.width) + 12, height: iconBoxHeight + textSize.height + 2)
    }

    override func draw(_ rect: CGRect) {
        let color = tintColor ?? .label
        let icon = loadIcon()
        let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
        let textSize = (title as NSString).size(withAttributes: attrs)

        if let icon {
            let sz = icon.size
            let x = (bounds.width - sz.width) / 2
            let y = (iconBoxHeight - sz.height) / 2 - 1
            color.setFill()
            icon.withRenderingMode(.alwaysTemplate).draw(in: CGRect(x: x, y: y, width: sz.width, height: sz.height))

            if badgeCount > 0 {
                let dotRect = CGRect(x: x + sz.width - 2, y: max(0, y - 1), width: 7, height: 7)
                badgeColor.setFill()
                UIBezierPath(ovalIn: dotRect).fill()
            }
        }

        let tx = (bounds.width - textSize.width) / 2
        let ty = iconBoxHeight
        (title as NSString).draw(at: CGPoint(x: tx, y: ty), withAttributes: attrs)
    }

    private func loadIcon() -> UIImage? {
        let config = UIImage.SymbolConfiguration(pointSize: 17, weight: .medium, scale: .large)
        return UIImage(systemName: symbolName, withConfiguration: config)
    }
}
#endif

// MARK: - iOS 17-18 Fallback Tab Bar with Real Metal Shader Optical Lens Refraction

private struct FallbackMetalGlassTabBar: View {
    let selectedTab: AppTab
    let pageProgress: CGFloat
    let pendingApprovals: Int
    let onSelect: (AppTab) -> Void
    let onLiveScrub: (CGFloat?) -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.appLanguage) private var lang
    @State private var scrubProgress: CGFloat? = nil
    @State private var isScrubbing = false
    @State private var lastHapticIndex = 0

    private let tabs = AppTab.allCases

    private var activeProgress: CGFloat {
        scrubProgress ?? pageProgress
    }

    private var isLiquidExpanded: Bool {
        if isScrubbing { return true }
        return abs(pageProgress - round(pageProgress)) > 0.04
    }

    var body: some View {
        let palette = AppPalette(scheme: scheme)
        let count = CGFloat(tabs.count)
        let barInset: CGFloat = 5

        GeometryReader { geo in
            let innerWidth = max(geo.size.width - barInset * 2, 1)
            let slotWidth = innerWidth / count
            let clamped = min(max(activeProgress, 0), count - 1)
            let centerX = barInset + (clamped + 0.5) * slotWidth
            let pillWidth = slotWidth + (isLiquidExpanded ? 14 : 4)
            let pillHeight = AppMetrics.tabBarHeight - barInset * 2 + (isLiquidExpanded ? 10 : 0)

            ZStack {
                Capsule()
                    .fill(.ultraThinMaterial)
                    .overlay(
                        Capsule()
                            .strokeBorder(palette.hairline, lineWidth: 0.9)
                    )
                    .shadow(color: palette.glassShadow, radius: 20, y: 10)

                HStack(spacing: 0) {
                    ForEach(tabs) { tab in
                        let distance = abs(clamped - CGFloat(tab.rawValue))
                        let focus = max(0, 1 - distance)
                        Button {
                            TactileHaptics.impact(.light, intensity: 0.65)
                            onSelect(tab)
                        } label: {
                            VStack(spacing: 3) {
                                ZStack(alignment: .topTrailing) {
                                    Image(systemName: focus > 0.5 ? tab.activeSymbol : tab.symbol)
                                        .font(.system(size: 19, weight: focus > 0.5 ? .semibold : .medium))
                                        .scaleEffect(1.0 + focus * (isLiquidExpanded ? 0.14 : 0.05))
                                    if tab == .activity && pendingApprovals > 0 {
                                        Circle()
                                            .fill(palette.redline)
                                            .frame(width: 7, height: 7)
                                            .offset(x: 6, y: -3)
                                    }
                                }
                                Text(tab.title(for: lang))
                                    .font(.system(size: 10, weight: focus > 0.5 ? .semibold : .medium))
                            }
                            .foregroundStyle(focus > 0.45 ? palette.accent : palette.inkSecondary)
                            .frame(width: slotWidth, height: AppMetrics.tabBarHeight)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(SpringPressButtonStyle(scale: 0.92, haptic: false))
                        .accessibilityIdentifier(tab.accessibilityID)
                        .accessibilityLabel(tab.title)
                    }
                }
                .padding(.horizontal, barInset)
                .layerEffect(
                    ShaderLibrary.liquidGlassLens(
                        .float2(Float(centerX), Float(geo.size.height * 0.5)),
                        .float2(Float(pillWidth * 0.5), Float(pillHeight * 0.5)),
                        .float(Float(pillHeight * 0.5)),
                        .float(isLiquidExpanded ? 1.0 : 0.45),
                        .float(palette.isDark ? 1.0 : 0.0)
                    ),
                    maxSampleOffset: CGSize(width: 24, height: 24)
                )
            }
            .simultaneousGesture(
                DragGesture(minimumDistance: 8, coordinateSpace: .local)
                    .onChanged { value in
                        guard abs(value.translation.width) >= abs(value.translation.height) * 0.6 else { return }
                        if !isScrubbing {
                            isScrubbing = true
                            lastHapticIndex = selectedTab.rawValue
                        }
                        let raw = (value.location.x - barInset - slotWidth * 0.5) / max(slotWidth, 1)
                        let clampedRaw = min(max(raw, -0.15), count - 0.85)
                        scrubProgress = clampedRaw
                        onLiveScrub(clampedRaw)
                        let nearest = min(max(Int(round(clampedRaw)), 0), tabs.count - 1)
                        if nearest != lastHapticIndex {
                            lastHapticIndex = nearest
                            TactileHaptics.selection()
                        }
                    }
                    .onEnded { value in
                        guard isScrubbing else { return }
                        let raw = (value.location.x - barInset - slotWidth * 0.5) / max(slotWidth, 1)
                        let idx = min(max(Int(round(raw)), 0), tabs.count - 1)
                        withAnimation(AppMetrics.pillSpring) {
                            isScrubbing = false
                            scrubProgress = nil
                        }
                        onLiveScrub(nil)
                        onSelect(tabs[idx])
                    }
            )
        }
        .frame(height: AppMetrics.tabBarHeight)
        .padding(.horizontal, 14)
        .padding(.bottom, 6)
    }
}
