import CoreText
import SwiftUI

// The look is set out in DESIGN.md, at the top of the repository.

/// The product name isn't settled. It is set once, as the display name in the Xcode project.
enum Product { static let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "the app" }

extension UIColor {
    static func pair(_ light: UInt, _ dark: UInt) -> UIColor {
        func make(_ v: UInt) -> UIColor { UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1) }
        return UIColor { $0.userInterfaceStyle == .dark ? make(dark) : make(light) }
    }
    static let ink = pair(0x17453B, 0xE3EEE9)
    static let mute = pair(0x50665F, 0xA3B8B0)
}

extension Color {
    private static func pair(_ light: UInt, _ dark: UInt) -> Color { Color(UIColor.pair(light, dark)) }
    static let page = pair(0xFBFCFB, 0x0E1614)
    static let ink = Color(UIColor.ink)
    static let mute = Color(UIColor.mute)
    static let hard = pair(0x17453B, 0x8CCDB2)
    static let easy = pair(0xCFE0D8, 0x2D5246)
    static let busy = pair(0xEDF1EF, 0x1D2926)
    static let pale = pair(0xF0F5F2, 0x131E1B)
    static let rule = pair(0xDCE4E0, 0x2C3A35)
    static let faint = pair(0xA9C4B8, 0x3F6357)
    static let second = pair(0xB8792A, 0xE0A95C)
}

/// Newsreader for names and headings, Figtree for the rest. Both grow with the reader's text size.
enum Fonts {
    static let serif = "PlannerSerif-Medium", sans = "PlannerSans-Regular", strong = "PlannerSans-SemiBold"

    @MainActor static func start() {
        for name in [serif, sans, strong] { if let url = Bundle.main.url(forResource: name, withExtension: "ttf") { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) } }
        func scaled(_ name: String, _ size: CGFloat, _ style: UIFont.TextStyle, _ most: CGFloat) -> UIFont { UIFontMetrics(forTextStyle: style).scaledFont(for: UIFont(name: name, size: size) ?? .systemFont(ofSize: size), maximumPointSize: most) }
        let bar = UINavigationBar.appearance()
        bar.titleTextAttributes = [.font: scaled(strong, 17, .headline, 22), .foregroundColor: UIColor.ink]
        bar.largeTitleTextAttributes = [.font: scaled(serif, 38, .largeTitle, 56), .foregroundColor: UIColor.ink]
        let segments = UISegmentedControl.appearance()
        segments.setTitleTextAttributes([.font: scaled(sans, 15, .subheadline, 20)], for: .normal)
        segments.setTitleTextAttributes([.font: scaled(strong, 15, .subheadline, 20)], for: .selected)
    }
}

extension Font {
    static let session = Font.custom(Fonts.serif, size: 48, relativeTo: .largeTitle)
    static let heading = Font.custom(Fonts.serif, size: 27, relativeTo: .title2)
    static let name = Font.custom(Fonts.serif, size: 21, relativeTo: .title3)
    static let lead = Font.custom(Fonts.sans, size: 19, relativeTo: .body)
    static let text = Font.custom(Fonts.sans, size: 17, relativeTo: .body)
    static let strong = Font.custom(Fonts.strong, size: 17, relativeTo: .body)
    static let small = Font.custom(Fonts.sans, size: 15, relativeTo: .subheadline)
    static let smallStrong = Font.custom(Fonts.strong, size: 15, relativeTo: .subheadline)
    static let note = Font.custom(Fonts.sans, size: 13, relativeTo: .footnote)
}

// MARK: - Buttons

/// The main action on a screen is filled. The rest are outlined.
struct PlannerButton: ButtonStyle {
    var filled = false, wide = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.strong).multilineTextAlignment(.leading)
            .foregroundStyle(filled ? Color.page : Color.ink)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: 48)
            .background { if filled { RoundedRectangle(cornerRadius: 8).fill(Color.ink) } else { RoundedRectangle(cornerRadius: 8).strokeBorder(Color.ink, lineWidth: 1.5) } }
            .contentShape(.rect)
            .opacity(!enabled ? 0.45 : configuration.isPressed ? 0.7 : 1)
    }
}
/// An action that is a row of its own.
struct RowButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.strong).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect).opacity(!enabled ? 0.45 : configuration.isPressed ? 0.6 : 1)
    }
}
extension ButtonStyle where Self == PlannerButton {
    static var filled: PlannerButton { PlannerButton(filled: true) }
    static var filledWide: PlannerButton { PlannerButton(filled: true, wide: true) }
    static var outlined: PlannerButton { PlannerButton() }
}

// MARK: - Pages

/// A screen of rows on the plain ground, parted by thin rules instead of boxes.
struct Page<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        List { Group { content }.listRowBackground(Color.page).listRowSeparatorTint(.rule).foregroundStyle(Color.ink) }
            .listStyle(.grouped).scrollContentBackground(.hidden).background(Color.page)
            .environment(\.defaultMinListHeaderHeight, 1).contentMargins(.top, 0, for: .scrollContent).buttonStyle(RowButton()).font(.text)
    }
}
struct Heading: View {
    let text: String
    @Environment(\.defaultMinListHeaderHeight) private var inList // set only for headers of a Page
    private var top: CGFloat { inList == nil ? 0 : 12 }
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(.heading).foregroundStyle(Color.ink).textCase(nil).padding(.top, top).accessibilityAddTraits(.isHeader) }
}
struct Footnote: View {
    let text: LocalizedStringKey
    init(_ text: String) { self.text = LocalizedStringKey(text) }
    var body: some View { Text(text).font(.small).foregroundStyle(Color.mute) }
}
struct Rule: View { var body: some View { Rectangle().fill(Color.rule).frame(height: 1).accessibilityHidden(true) } }

/// One of the few real boxes: 14 points round, with a thin edge.
struct Panel<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 12) { content }
            .frame(maxWidth: .infinity, alignment: .leading).padding(16)
            .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Color.rule) }
    }
}

// MARK: - Drawings

/// The shape of a session: width is time, height is effort, strong green is hard.
struct EffortProfile: View {
    let segments: [[Int]]
    var description: String

    var body: some View {
        GeometryReader { box in
            let total = CGFloat(max(segments.reduce(0) { $0 + $1[0] }, 1)), room = box.size.width - CGFloat(segments.count - 1) * 3
            HStack(alignment: .bottom, spacing: 3) {
                ForEach(Array(segments.enumerated()), id: \.offset) { _, part in
                    UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4)
                        .fill(part[1] > 80 ? Color.hard : Color.easy)
                        .frame(width: max(room * CGFloat(part[0]) / total, 1), height: box.size.height * min(CGFloat(part[1]) / 118, 1))
                }
            }
            .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .accessibilityElement()
        .accessibilityLabel("Effort over the ride. \(description)")
    }
}

/// One day from 06:00 to 22:00, with commitments in grey and riding in green.
struct DayTrack: View {
    let day: Day

    var body: some View {
        GeometryReader { box in
            ZStack(alignment: .leading) {
                Rectangle().fill(Color.rule).frame(height: 1)
                ForEach(day.events.filter { $0.allDay != true }) { block($0.start, $0.end, .busy, box.size) }
                ForEach(day.rides) { ride in if let start = ride.start { block(start, start + ride.min, ride.hard ? .hard : .easy, box.size) } }
                if let start = day.start { block(start, start + day.min, day.hard ? .hard : .easy, box.size) }
                if let slot = day.strength { block(slot.start, slot.start + slot.min, .page, box.size, outline: true) }
            }
        }
        .frame(height: 16)
        .accessibilityHidden(true)
    }

    @ViewBuilder private func block(_ from: Int, _ to: Int, _ color: Color, _ size: CGSize, outline: Bool = false) -> some View {
        let a = min(max(CGFloat(from - 360) / 960, 0), 1), b = min(max(CGFloat(to - 360) / 960, 0), 1)
        if b > a { RoundedRectangle(cornerRadius: 4).fill(color).overlay { if outline { RoundedRectangle(cornerRadius: 4).strokeBorder(Color.ink, lineWidth: 1.5) } }.frame(width: max((b - a) * size.width, 8)).offset(x: a * size.width) }
    }
}
