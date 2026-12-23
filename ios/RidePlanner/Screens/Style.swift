import SwiftUI

extension Color {
    private static func pair(_ light: UInt, _ dark: UInt) -> Color {
        func make(_ v: UInt) -> UIColor { UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1) }
        return Color(UIColor { $0.userInterfaceStyle == .dark ? make(dark) : make(light) })
    }
    // The same colours as the computer version.
    static let band = pair(0xF8A8C6, 0x58193B)
    static let pale = pair(0xFDEAF2, 0x2A1A25)
    static let ink = pair(0x22101C, 0xFBEAF2)
    static let hard = pair(0xC4102F, 0xFF6078)
    static let busy = pair(0xDDD2DA, 0x4B3A46)
    static let fitness = pair(0x3F5BD6, 0x6F86F0)
    static let fatigue = pair(0xD1334A, 0xE4576B)
}

extension Font {
    /// Big session names: heavy and narrow, so long ones still fit.
    static let session = Font.system(.largeTitle, weight: .heavy).width(.condensed)
    static let heading = Font.system(.title2, weight: .heavy).width(.condensed)
}

/// The shape of a session: one bar for each part, taller for harder, red for the hard parts.
struct EffortProfile: View {
    let segments: [[Int]]
    var description: String

    var body: some View {
        GeometryReader { box in
            let total = CGFloat(max(segments.reduce(0) { $0 + $1[0] }, 1)), room = box.size.width - CGFloat(segments.count - 1) * 2
            HStack(alignment: .bottom, spacing: 2) {
                ForEach(Array(segments.enumerated()), id: \.offset) { _, part in
                    UnevenRoundedRectangle(topLeadingRadius: 3, topTrailingRadius: 3)
                        .fill(part[1] > 80 ? Color.hard : Color.ink.opacity(0.38))
                        .frame(width: max(room * CGFloat(part[0]) / total, 1), height: box.size.height * min(CGFloat(part[1]) / 118, 1))
                }
            }
            .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .overlay(alignment: .bottom) { Rectangle().fill(Color.ink).frame(height: 2).offset(y: 2) }
        .accessibilityElement()
        .accessibilityLabel("Effort over the ride. \(description)")
    }
}

/// One day from 06:00 to 22:00, with commitments in grey and riding on top.
struct DayTrack: View {
    let day: Day

    var body: some View {
        GeometryReader { box in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.busy.opacity(0.35))
                ForEach(day.events.filter { $0.allDay != true }) { block($0.start, $0.end, .busy, box.size) }
                ForEach(day.rides) { ride in if let start = ride.start { block(start, start + ride.min, ride.hard ? .hard : .ink, box.size) } }
                if let start = day.start { block(start, start + day.min, day.hard ? .hard : .ink, box.size) }
                if let slot = day.strength { block(slot.start, slot.start + slot.min, .fitness, box.size) }
            }
        }
        .frame(height: 10)
        .accessibilityHidden(true)
    }

    @ViewBuilder private func block(_ from: Int, _ to: Int, _ color: Color, _ size: CGSize) -> some View {
        let a = min(max(CGFloat(from - 360) / 960, 0), 1), b = min(max(CGFloat(to - 360) / 960, 0), 1)
        if b > a { Capsule().fill(color).frame(width: max((b - a) * size.width, 5)).offset(x: a * size.width) }
    }
}

struct Card<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 12) { content }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 20))
    }
}
