import SwiftUI

/// Why today's session was picked: each input is joined to the session, and a thick line means that input changed it.
/// Which lines are thick comes from the planning rules, never from here.
struct ConnectionLines: View {
    let links: [Connection], day: Day, check: Check
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.accessibilityReduceMotion) private var still
    private var some: Bool { links.contains(where: \.turned) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Heading("Why today is \(word.lowercased())")
            if size.isAccessibilitySize { list } else { drawing }
            Text(sentence).font(.small).foregroundStyle(Color.mute)
        }
    }

    private var word: String { day.min == 0 ? "Rest" : day.hard ? "Hard" : day.kind == "long" ? "Long" : "Easier" }
    private var sentence: String {
        let turned = links.filter(\.turned).map { $0.id == "hrv" ? $0.name : $0.name.lowercased() }
        if !turned.isEmpty { return "The thick \(turned.count == 1 ? "line shows" : "lines show") what changed today: \(turned.formatted(.list(type: .and).locale(Locale(identifier: "en_GB"))))." }
        return day.hard ? "Nothing here stands in the way of a hard session." : "None of these changed today. This is how the week fits together best."
    }
    private func text(_ link: Connection) -> String {
        let from = link.id == "sleep" ? check.from.sleep : link.id == "hrv" ? check.from.hrv : nil
        return link.text + (from.map { " from \($0)" } ?? "")
    }

    /// With very large text there is no room for a drawing, so the words do the work.
    private var list: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(links) { link in VStack(alignment: .leading) { Text(link.name).font(.strong); Text(text(link) + (link.turned ? ". This changed today." : "")).foregroundStyle(Color.mute) }.accessibilityElement(children: .combine) }
            if let score = check.score { Text("Recovery \(score) out of 100").font(.strong) }
        }
    }

    private var drawing: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(links) { link in
                    VStack(alignment: .leading, spacing: 1) { Text(link.name).font(.strong); Text(text(link)).font(.small).foregroundStyle(Color.mute) }
                        .fixedSize(horizontal: false, vertical: true)
                        .opacity(some && !link.turned ? 0.8 : 1)
                        .anchorPreference(key: Spots.self, value: .bounds) { [link.id: $0] }
                        .accessibilityElement(children: .combine)
                        .accessibilityHint(link.turned ? "This changed today" : "")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Color.clear.frame(width: 96, height: 1).anchorPreference(key: Spots.self, value: .bounds) { ["gap": $0] }
            VStack(alignment: .leading, spacing: 2) {
                Text(word).font(.heading)
                if let score = check.score { Text("Recovery \(score)").font(.small).foregroundStyle(Color.mute) }
            }
            .fixedSize().padding(.leading, 10)
            .accessibilityElement(children: .combine)
        }
        .backgroundPreferenceValue(Spots.self) { spots in
            GeometryReader { box in
                if let gap = spots["gap"].map({ box[$0] }) {
                    // The thick lines go on top.
                    ForEach(links.sorted { !$0.turned && $1.turned }) { link in
                        if let row = spots[link.id].map({ box[$0] }) {
                            let color = some && !link.turned ? Color.faint : .ink
                            Curve(from: CGPoint(x: gap.minX, y: row.midY), to: CGPoint(x: gap.maxX, y: gap.midY)).stroke(color, style: StrokeStyle(lineWidth: link.turned ? 4 : 1.75, lineCap: .round))
                            Circle().fill(color).frame(width: 10, height: 10).position(x: gap.minX, y: row.midY)
                        }
                    }
                }
            }
            .animation(still ? nil : .easeInOut(duration: 0.4), value: links)
            .accessibilityHidden(true)
        }
    }
}

private struct Spots: PreferenceKey {
    static let defaultValue: [String: Anchor<CGRect>] = [:]
    static func reduce(value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]) { value.merge(nextValue()) { $1 } }
}
private struct Curve: Shape {
    let from: CGPoint, to: CGPoint
    func path(in rect: CGRect) -> Path {
        Path { p in
            let w = to.x - from.x
            p.move(to: from)
            p.addCurve(to: to, control1: CGPoint(x: from.x + w * 0.55, y: from.y), control2: CGPoint(x: from.x + w * 0.45, y: to.y))
        }
    }
}
