import test from "node:test";
import assert from "node:assert/strict";
import { bookingDay, dayMarkup } from "../src/modules/sdp/booking-day.mjs";

const date = "2027-01-02";
const details = (entries = []) => ({
  date, time: "10:00", duration: 45, deviceZone: "America/New_York",
  agenda: { date, entries, timeZone: "America/New_York" },
});
const slot = (start, end, title = "Training") => ({ start, end, title });
const sdp = { date, status: "scheduled", time: "11:00", duration: 30, notes: "Private draft" };

test("The next time fits the full meeting across consecutive blocks and respects exact boundaries", () => {
  const input = {
    ...details([slot("12:15", "13:00", "Lunch"), slot("09:15", "10:45")]),
    meetings: [sdp, {...sdp, status:"cancelled", time:"11:30"}, {...sdp, date:"2027-01-03", time:"12:00"}],
  };
  const { rows, suggestion } = bookingDay(input);
  assert.deepEqual(rows.map(r => r.range), ["09:15–10:45", "10:00–10:45", "11:00–11:30", "12:15–13:00"]);
  assert.equal(suggestion, "11:30");
  assert.equal(bookingDay({ ...input, time: suggestion }).rows.some(row => row.overlap), false);
  assert.equal(bookingDay({ ...input, duration: 46 }).suggestion, "13:00");
  assert.equal(bookingDay({ ...input, earliest: 12 * 60 }).suggestion, "13:00");
  assert.equal(bookingDay({ ...input, earliest: 1440 }).suggestion, "");
  assert.doesNotMatch(dayMarkup(input), /Private draft/);
  assert.doesNotMatch(dayMarkup({ ...input, canUseTime: () => false }), /data-use-time/);
});

test("Start-only planner entries, all-day events and delayed calendars never imply a free slot", () => {
  const base = details([slot("10:15", "11:00")]);
  const planned = { date, type: "training", time: "10:15", title: "training", note: "Secret instructions" };
  const merged = bookingDay({ ...base, schedule: { events: [planned] } });
  assert.equal(merged.rows.length, 2);
  assert.equal(merged.suggestion, "11:00");
  for (const time of ["", "09:30"]) {
    const schedule = { events: [{ ...planned, time, title: "Travel" }] };
    assert.equal(bookingDay({ ...base, schedule }).suggestion, "");
    assert.doesNotMatch(dayMarkup({ ...base, schedule }), /Secret instructions/);
  }
  const full = bookingDay(details([...base.agenda.entries, slot(null, null, "Away day")]));
  assert.equal(full.rows[0].range, "All day");
  assert.equal(full.suggestion, "");
  const delayed = bookingDay({ ...base, agenda: { ...base.agenda, syncWarning:"Sync delayed" } });
  assert.equal(delayed.suggestion, "");
  assert.equal(delayed.warning, "Sync delayed");
  assert.doesNotMatch(dayMarkup({ ...base, agenda:null }), /Training|No other events/);
});

test("Show only the selected date, escape calendar fields, handle missing time and overnight bookings", () => {
  const input = details([{ ...slot("10:00", "11:00", "<Team>"), location: "Pitch & gym" }]);
  assert.match(dayMarkup(input), /&lt;Team&gt;[\s\S]*Pitch &amp; gym/);
  assert.doesNotMatch(dayMarkup({ ...input, date:"2027-01-04" }), /&lt;Team/);
  assert.doesNotMatch(dayMarkup({ ...input, time:"" }), /This meeting|Use /);
  assert.doesNotMatch(dayMarkup({ ...input, date:"" }), /This meeting|Training/);
  const late = bookingDay({ ...details([slot("23:20", "24:00")]), time:"23:30" });
  assert.equal(late.suggestion, "");
  assert.equal(late.rows.find(r => r.selected).range, "23:30–00:15 (+1)");
  assert.match(late.warning, /next day/);
  const morning = bookingDay({ ...details(), time: "00:15",
    meetings: [{ ...sdp, date: "2027-01-01", time: "23:45", duration: 45 }] });
  assert.equal(morning.rows[0].range, "00:00–00:30");
  assert.equal(morning.suggestion, "00:30");
});

test("Team and device clock differences are explicit and disable suggested local times", () => {
  const result = bookingDay({ ...details([slot("10:15","11:00")]), deviceZone:"Europe/Stockholm" });
  assert.match(result.warning, /America\/New_York/);
  assert.match(result.rows.find(r => r.shifted).detail, /16:15/);
  assert.equal(result.suggestion, "");
});
