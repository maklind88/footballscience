import Foundation
let iso = ISO8601DateFormatter()
func date(_ s: String) -> Date { iso.date(from: s)! }
let now = date("2026-03-08T15:00:00Z")
let zone = TimeZone(identifier: "America/New_York")!
let night = Night(day: "2026-03-08", now: now, zone: zone)!
precondition(Night(day: "2026-03-07", now: now, zone: zone) == nil)
precondition(night.start == date("2026-03-07T17:00:00Z"))
func span(_ a: Int, _ b: Int) -> DateInterval {
    DateInterval(start: night.midnight.addingTimeInterval(Double(a * 60)), duration: Double((b-a)*60))
}
precondition(night.minutes([]) == nil)
precondition(night.minutes([span(0,60)]) == nil)
precondition(night.minutes([span(-300,-120)]) == nil)
precondition(night.minutes([span(-120,120), span(260,400)]) == nil)
precondition(night.minutes([span(-120,700)]) == nil)
precondition(night.minutes([span(0,200), span(-120,100), span(210,300), span(0,200)]) == 410)
print("Night window, DST, duplicate, awake gap, missing and ambiguous samples passed")
