import Foundation

struct Night {
    static let oura = "com.ouraring.oura"
    let midnight: Date
    let start: Date
    let end: Date

    // Never accept a date range from the web. The phone and FS check-in
    // must agree about the morning, including on days with a DST change.
    init?(day: String, now: Date = Date(), zone: TimeZone = .current) {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = zone
        let parts = cal.dateComponents([.year, .month, .day], from: now)
        guard day == String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!) else { return nil }
        midnight = cal.startOfDay(for: now)
        let noon = cal.date(bySettingHour: 12, minute: 0, second: 0, of: midnight)!
        start = cal.date(byAdding: .day, value: -1, to: noon)!
        end = min(noon, now)
    }

    // Merge duplicate and overlapping asleep samples. A long break splits
    // sessions. With multiple plausible nights, leave the choice to the player.
    func minutes(_ samples: [DateInterval]) -> Int? {
        var blocks: [(end: Date, seconds: TimeInterval)] = []
        for sample in samples.sorted(by: { $0.start < $1.start }) {
            guard sample.start >= start, sample.end <= end, sample.duration > 0 else { return nil }
            if let previous = blocks.last, sample.start.timeIntervalSince(previous.end) <= 5400 {
                let extra = max(0, sample.end.timeIntervalSince(max(previous.end, sample.start)))
                blocks[blocks.count - 1] = (max(previous.end, sample.end), previous.seconds + extra)
            } else {
                blocks.append((sample.end, sample.duration))
            }
        }
        let candidates = blocks.filter { $0.end > midnight && $0.seconds >= 7200 }
        guard candidates.count == 1 else { return nil }
        return Int((candidates[0].seconds / 60).rounded())
    }
}
