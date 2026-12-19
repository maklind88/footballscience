import { expect, test } from "@playwright/test";
import { homeClock, selectHomeDay } from "../src/modules/home/home-day.mjs";
import { renderActivity, renderHomeTimeline } from "../src/modules/home/home-day-renderer.mjs";

const date = "2027-01-15";
const tomorrow = "2027-01-16";
const zone = "America/New_York";
const training = { date, title: "Training", type: "training", time: "10:00" };
const slot = { title: "Training", start: "10:00", end: "11:15", audience: "TEAM" };

function select({ events = [], entries = [], visibleEventTypes, sessionMinutes, clock, agendaDate = date } = {}) {
  return selectHomeDay({
    date,
    state: { events, visibleEventTypes },
    agenda: { date: agendaDate, entries, timeZone: zone },
    sessionMinutes,
    clock: clock || { date, time: "10:30" },
  });
}

test("Home uses the team's calendar day at midnight, including a 24:00 agenda end", () => {
  const before = new Date("2027-01-16T04:59:59Z");
  const midnight = new Date("2027-01-16T05:00:00Z");
  expect(homeClock(before, zone)).toEqual({ date, time: "23:59" });
  expect(homeClock(before, "Europe/Stockholm")).toEqual({ date: tomorrow, time: "05:59" });
  expect(homeClock(midnight, zone)).toEqual({ date: tomorrow, time: "00:00" });
  const entries = [
    { ...slot, title: "Arrival", start: "23:30", end: "24:00" },
    { ...slot, title: "Club day", start: null, end: null },
  ];
  const evening = select({ entries, clock: homeClock(before, zone) });
  expect(evening.rows[0]).toMatchObject({ range: "All day", ended: false, ongoing: false });
  expect(evening.focus).toMatchObject({ range: "23:30–24:00", duration: 30, ongoing: true, ended: false });
  const past = select({ entries, clock: homeClock(midnight, zone) });
  expect(past.rows.map(row => row.ended)).toEqual([false, true]);
  expect(past.focus).toBeFalsy();
});

test("A start time alone never triggers the ended check, even on past days", () => {
  const events = [training, { ...training, type: "other", title: "Arrival", time: "" }];
  for (const clock of [{ date, time: "23:59" }, { date: tomorrow, time: "00:01" }]) {
    const day = select({ events, clock });
    expect(day.rows[0]).toMatchObject({ range: "10:00", duration: 0, ended: false, ongoing: false });
    expect(day.rows[1]).toMatchObject({ range: "Time TBD", ended: false });
    expect(renderHomeTimeline(day, true, null, clock.date)).not.toContain('aria-label="Ended"');
  }
});

test("Home applies session minutes only to one unambiguous timed training", () => {
  const day = select({ events: [training], sessionMinutes: 75 });
  expect(day.main).toMatchObject({ range: "10:00–11:15", duration: 75, planned: true, ongoing: true });
  const double = select({ events: [training, { ...training, time: "16:00" }], sessionMinutes: 75 });
  expect(double.rows.map(row => row.duration)).toEqual([0, 0]);
  const late = select({ events: [{ ...training, time: "23:30" }], sessionMinutes: 75 });
  expect(late.main.duration).toBe(0);
});

test("Home respects Schedule visibility, the selected date, and chronological order", () => {
  const events = [
    { ...training, date: tomorrow },
    { date, type: "match", title: "Hidden match", time: "08:00" },
    training,
    { date, type: "meeting", title: "Staff Meeting", time: "9:00" },
  ];
  const day = select({ events, visibleEventTypes: ["training", "meeting"], entries: [slot], agendaDate: tomorrow });
  expect(day.rows.map(row => row.title)).toEqual(["Staff Meeting", "Training"]);
  expect(day.main).toMatchObject({ title: "Training", duration: 0 });
});

test("One agenda slot enriches a matching Schedule event without losing its note or later occurrences", () => {
  for (const time of ["10:00", ""]) {
    const event = Object.freeze({ ...training, time, note: "Pitch 1" });
    const entries = [{ ...slot, title: "  TRAINING " }, { ...slot, start: "15:00", end: "15:45" }];
    const day = select({ events: [event], entries, sessionMinutes: 60 });
    expect(day.rows).toHaveLength(2);
    expect(day.rows[0]).toMatchObject({ range: "10:00–11:15", note: "Pitch 1", duration: 75 });
    expect(day.rows[1]).toMatchObject({ range: "15:00–15:45", duration: 45 });
  }
});

test("A single untimed training label inherits its own club's agenda slot only when unambiguous", () => {
  const event = { ...training, time: "", note: "Pitch 2" };
  const entry = { ...slot, title: "NCC Training" };
  const rows = (events, entries, clubInitials = "NCC") => selectHomeDay({
    date, state: { events }, clubInitials, agenda: { date, entries }, clock: { date, time: "11:15" },
  }).rows;
  expect(rows([event], [entry])).toMatchObject([
    { title: "NCC Training", note: "Pitch 2", range: "10:00–11:15", ended: true },
  ]);
  expect(rows([event], [entry], "ABC")).toHaveLength(2);
  expect(rows([event], [{ ...entry, title: "NCC Training U21" }])).toHaveLength(2);
  expect(rows([{ ...event, time: "08:00" }], [entry])).toHaveLength(2);
  expect(rows([event], [entry, { ...entry, start: "13:00", end: "14:15" }])).toHaveLength(3);
  expect(rows([event, { ...event, title: "Strength" }], [entry])).toHaveLength(3);
  expect(rows([event], [{ ...entry, start: null, end: null }])).toHaveLength(2);
});

test("The timeline replaces the time at the end minute, preserving the original interval in details", () => {
  const entries = [slot, { ...slot, title: "Lunch", start: "12:00", end: "12:45" }];
  const before = select({ entries, clock: { date, time: "11:14" } });
  expect(before.focus).toMatchObject({ title: "Training", ongoing: true, ended: false });
  const after = select({ entries, clock: { date, time: "11:15" } });
  expect(after.focus).toMatchObject({ title: "Lunch", ongoing: false, icon: "meal" });
  expect(after.rows[0]).toMatchObject({ ended: true, ongoing: false });
  const html = renderHomeTimeline(after, false, null, date);
  expect(html).toContain('aria-label="Ended"');
  expect(html).not.toContain('class="home-timing">10:00');
  expect(html).toContain("Now · 11:15");
  const remaining = renderHomeTimeline(after, true, null, date);
  expect(remaining).not.toContain("Training");
  expect(remaining).toContain("Lunch");
  const details = renderActivity(after, after.rows[0], { session: true });
  expect(details).toContain("10:00–11:15 · 75 min");
  expect(details).toContain("is-pitch");
  expect(details).toContain("is-meal");
  expect(details).toContain('data-dashboard-open-session-date="' + date + '"');
});

test("Home escapes titles, notes and neighboring activities in the timeline and details", () => {
  const events = [{ ...training, title: 'Pitch "><img src=x>', note: "<script>test</script>" }];
  const entries = [{ ...slot, title: "Lunch <b>outside</b>", start: "12:00", end: "12:45" }];
  const day = select({ events, entries });
  for (const html of [renderHomeTimeline(day, false, null, date), renderActivity(day, day.rows[0], {})]) {
    expect(html).not.toMatch(/<img|<script|<b>/);
    expect(html).toContain("Pitch &quot;&gt;&lt;img src=x&gt;");
    expect(html).toContain("&lt;script&gt;test&lt;/script&gt;");
    expect(html).toContain("Lunch &lt;b&gt;outside&lt;/b&gt;");
    expect(html).not.toContain("data-dashboard-open-session-date");
    expect(html).not.toContain("data-dashboard-open-schedule-date");
  }
});

test("An imported kick-off stays in the right column with its zone until Schedule provides a time", () => {
  const match = { date, type: "match", title: "NCC - Gotham (7:30PM ET)" };
  const day = select({ events: [match] });
  expect(day.main).toMatchObject({ title: "NCC - Gotham", time: "7:30PM ET", start: 1170, ended: false });
  expect(select({ events: [{ ...match, time: "18:00" }] }).main.time).toBe("18:00");
  expect(select({ entries: [{ ...slot, title: "Pre-training video" }] }).main.type).toBe("meeting");
  expect(select({ agendaDate: tomorrow }).zone).toBe("");
});
