import { expect, test } from "@playwright/test";
import { homeClock, selectHomeDay } from "../src/modules/home/home-day.mjs";
import { renderActivity, renderHomeFeature, renderHomeTimeline } from "../src/modules/home/home-day-renderer.mjs";

const date = "2027-01-15";
const tomorrow = "2027-01-16";
const zone = "America/New_York";
const training = { date, title: "Training", type: "training", time: "10:00" };
const slot = { title: "Training", start: "10:00", end: "11:15", audience: "TEAM" };

function select({ entries = [], clock, agendaDate = date } = {}) {
  return selectHomeDay({
    date,
    agenda: { date: agendaDate, entries, timeZone: zone },
    clock: clock || { date, time: "10:30" },
  });
}

function overview({ events, visibleEventTypes, sessionMinutes, clock = { date, time: "10:30" } }) {
  return selectHomeDay({ date, state: { events, visibleEventTypes }, sessionMinutes, clock, agenda: { date, enabled: false } });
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
    const day = overview({ events, clock });
    expect(day.rows[0]).toMatchObject({ range: "10:00", duration: 0, ended: false, ongoing: false });
    expect(day.rows[1]).toMatchObject({ range: "Time TBD", ended: false });
  }
});

test("Home applies session minutes only to one unambiguous timed training", () => {
  const day = overview({ events: [training], sessionMinutes: 75 });
  expect(day.main).toMatchObject({ range: "10:00–11:15", duration: 75, planned: true, ongoing: true });
  const double = overview({ events: [training, { ...training, time: "16:00" }], sessionMinutes: 75 });
  expect(double.rows.map(row => row.duration)).toEqual([0, 0]);
  const late = overview({ events: [{ ...training, time: "23:30" }], sessionMinutes: 75 });
  expect(late.main.duration).toBe(0);
});

test("Home respects Schedule visibility, the selected date, and chronological order", () => {
  const events = [
    { ...training, date: tomorrow },
    { date, type: "match", title: "Hidden match", time: "08:00" },
    training,
    { date, type: "meeting", title: "Staff Meeting", time: "9:00" },
  ];
  const day = overview({ events, visibleEventTypes: ["training", "meeting"] });
  expect(day.rows.map(row => row.title)).toEqual(["Staff Meeting", "Training"]);
  expect(day.main).toMatchObject({ title: "Training", duration: 0 });
});

test("Day Schedule keeps published slots and never borrows platform titles, notes or times", () => {
  const entries = [
    { ...slot, title: "Lift on field", start: "14:30", end: "15:30" },
    { ...slot, title: "IDP on field", start: "14:30", end: "15:00" },
    { ...slot, title: "Preseason Trip (IMG)", start: null, end: null },
    { ...slot, title: "NCC Training", start: "11:00", end: "12:30" },
  ];
  const events = ["IDP", "Lift", "Training"].map(title => ({ ...training, title, time: "" }));
  events.push({ ...training, title: "NCC Training", time: "11:00", note: "Platform pitch" });
  const day = selectHomeDay({
    date, clock: { date, time: "10:00" }, clubInitials: "NCC", agenda: { date, entries, timeZone: zone },
    state: { events }, sessionMinutes: 25,
  });
  expect(day.rows.map(row => [row.title, row.range])).toEqual([
    ["Preseason Trip (IMG)", "All day"], ["NCC Training", "11:00–12:30"],
    ["Lift on field", "14:30–15:30"], ["IDP on field", "14:30–15:00"],
  ]);
  expect(day.focus).toMatchObject({ title: "NCC Training", index: 1, duration: 90, source: "NCC Schedule" });
  const html = renderHomeTimeline(day, false, null, date);
  expect(html).not.toMatch(/Time TBD|Platform pitch|Planned/);
  expect(day.rows.map(row => row.icon)).toEqual(["cal", "pitch", "lift", "idp"]);
  const details = renderActivity(day, day.rows[1], {});
  expect(details).not.toContain("Platform pitch");
  expect(details).toContain("Lift on field");
  expect(renderActivity(day, day.rows[3], {})).not.toContain("Next activity");
});

test("Location remains visible during training and in details, with no guessed or fallback subtitle", () => {
  const day = select({ entries: [{ ...slot, location: "Pitch 1" },
    { ...slot, title: "Lift on field", location: " " }, { ...slot, title: "IDP", location: 'A & B <img>' }] });
  const html = renderHomeTimeline(day, false, null, date);
  expect(html).toContain("<small>Pitch 1</small>");
  expect(html).toContain("A &amp; B &lt;img&gt;");
  expect(html).not.toMatch(/<img>|Team agenda|NCC Schedule|<small>In progress/);
  expect(html).toMatch(/Lift on field<\/strong>\s*<\/span>/);
  expect(renderActivity(day, day.rows[0], {})).toContain("Pitch 1");
  expect(renderActivity(day, day.rows[1], {})).not.toContain("home-event-location");
});

test("Pending, unavailable, stale and empty agendas cannot fall back to platform activities", () => {
  for (const agenda of [undefined, null, { date, unavailable: true }, { date: tomorrow, entries: [slot] }, { date, entries: [] }]) {
    const day = selectHomeDay({ date, clock: { date, time: "09:00" }, agenda, state: { events: [training] } });
    expect(day.rows).toEqual([]);
    expect(day.focus).toBeFalsy();
    const html = renderHomeTimeline(day, false, null, date);
    expect(html).not.toContain("Training");
    expect(html).toContain(agenda === undefined ? "Loading day schedule" :
      agenda?.date === date && agenda.entries ? "No scheduled activities" : "Team agenda unavailable");
  }
});

test("The overview keeps match actions while only published slots appear in the timeline", () => {
  const match = { date, title: "NCC - Boston", type: "match", time: "19:00" };
  const day = selectHomeDay({ date, clock: { date, time: "09:00" }, state: { events: [match] },
    agenda: { date, entries: [{ ...slot, title: "Team lunch" }] } });
  const feature = renderHomeFeature(day.overview, { schedule: true, matchDate: date });
  expect(feature).toContain("NCC - Boston");
  expect(feature).toContain("Starting XI");
  expect(day.rows.map(row => row.title)).toEqual(["Team lunch"]);
  expect(renderActivity(day, day.rows[0], {})).not.toContain("NCC - Boston");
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
  expect(details).toContain("10:00–11:15");
  expect(details).toContain("Ended · 75 min");
  expect(details).toContain("is-pitch");
  expect(details).toContain("is-meal");
  expect(details).toContain('data-dashboard-open-session-date="' + date + '"');
});

test("Home escapes published titles and neighboring activities in the timeline and details", () => {
  const entries = [{ ...slot, title: 'Pitch "><img src=x>', note: "<script>test</script>" },
    { ...slot, title: "Lunch <b>outside</b>", start: "12:00", end: "12:45" }];
  const day = select({ entries });
  for (const html of [renderHomeTimeline(day, false, null, date), renderActivity(day, day.rows[0], {})]) {
    expect(html).not.toMatch(/<img|<script|<b>/);
    expect(html).toContain("Pitch &quot;&gt;&lt;img src=x&gt;");
    expect(html).not.toContain("&lt;script&gt;test&lt;/script&gt;");
    expect(html).toContain("Lunch &lt;b&gt;outside&lt;/b&gt;");
    expect(html).not.toContain("data-dashboard-open-session-date");
    expect(html).not.toContain("data-dashboard-open-schedule-date");
  }
});

test("An imported kick-off retains its zone in the overview until Schedule provides a time", () => {
  const match = { date, type: "match", title: "NCC - Gotham (7:30PM ET)" };
  const day = overview({ events: [match] });
  expect(day.main).toMatchObject({ title: "NCC - Gotham", time: "7:30PM ET", start: 1170, ended: false });
  expect(overview({ events: [{ ...match, time: "18:00" }] }).main.time).toBe("18:00");
  expect(select({ entries: [{ ...slot, title: "Pre-training video" }] }).main.type).toBe("meeting");
  expect(select({ agendaDate: tomorrow }).zone).toBe("");
});
