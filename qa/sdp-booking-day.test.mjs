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
  assert.doesNotMatch(dayMarkup({ ...input, time:"" }), /This meeting/);
  assert.match(dayMarkup({ ...input, time:"" }), /data-use-time="11:00"/);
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

test("Offer every fitting quarter hour and both exact edges, without duplicates or overlap", () => {
  const input = {
    ...details([
      slot("12:31", "24:00", "Travel"), slot("00:00", "10:10"), slot("09:50", "10:05"),
      slot("10:40", "11:00", "Lunch"), slot("10:55", "11:08", "Debrief"),
    ]),
    time: "", duration: 30,
  };
  const times = ["10:10", "11:08", "11:15", "11:30", "11:45", "12:00", "12:01"];
  assert.deepEqual(bookingDay(input).starts, times);
  assert.deepEqual(bookingDay({ ...input, duration: 31 }).starts, times.slice(1, -1));
  assert.deepEqual(bookingDay({ ...input, earliest: 670 }).starts, times.slice(2));
  assert.deepEqual(bookingDay({ ...input, time: "11:28" }).starts, [...times.slice(0, 3), "11:28", ...times.slice(3)]);
  assert.deepEqual(bookingDay({ ...input, canUseTime: t => t !== "10:10" }).starts, times.slice(1));
  assert.match(dayMarkup({ ...input, duration: 84 }), /No available times for 84 min/);
});

test("Availability spans the chosen day only, including existing meetings and a midnight end", () => {
  const input = details();
  const starts = bookingDay(input).starts;
  assert.equal(starts.length, 94);
  assert.equal(starts[0], "00:00");
  assert.equal(starts.at(-1), "23:15");
  const booked = bookingDay({ ...input, meetings: [sdp, { ...sdp, time: "11:30", status: "cancelled" }] });
  assert.deepEqual(booked.starts.filter(t => t >= "10:00" && t <= "11:30"), ["10:00", "10:15", "11:30"]);
  assert.deepEqual(bookingDay({ ...input, earliest: 1395 }).starts, ["23:15"]);
  assert.deepEqual(bookingDay({ ...input, earliest: 1396 }).starts, []);
  for (const duration of [0, 4, 481, 7.5, NaN]) {
    assert.doesNotMatch(dayMarkup({ ...input, duration }), /data-use-time/);
  }
});

test("Unavailable, partial, stale, mismatched or all-day calendars do not advertise availability", () => {
  const input = details();
  for (const agenda of [
    undefined, null, { date, unavailable: true }, { date }, { ...input.agenda, date: "2027-01-03" },
    { ...input.agenda, syncWarning: "Delayed" }, details([slot(null, null)]).agenda,
  ]) assert.deepEqual(bookingDay({ ...input, agenda }).starts, []);
  assert.deepEqual(bookingDay({ ...input, deviceZone: "Europe/Stockholm" }).starts, []);
  assert.deepEqual(bookingDay({ ...input, schedule: { events: [{ date, title: "Training", time: "10:30" }] } }).starts, []);
  assert.equal(bookingDay({ ...input, agenda: { date, enabled: false } }).starts.length, 94);
});

test("Clock changes never shorten, lengthen or duplicate a suggested meeting", () => {
  const startsOn = date => bookingDay({ ...details(), date, agenda: { ...details().agenda, date } }).starts;
  const spring = startsOn("2027-03-14");
  assert.deepEqual(spring.filter(t => t >= "01:00" && t <= "03:00"), ["01:00", "03:00"]);
  const autumn = startsOn("2027-11-07");
  assert.deepEqual(autumn.filter(t => t >= "00:00" && t <= "02:00"), ["00:00", "02:00"]);
});
