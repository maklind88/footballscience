import { expect, test } from "@playwright/test";
import { homeClock, selectHomeDay } from "../src/modules/home/home-day.mjs";
import { renderActivity, renderHomeFeature, renderHomeTimeline } from "../src/modules/home/home-day-renderer.mjs";

const teamZone = "America/New_York";
const pacific = "America/Los_Angeles";
const date = "2027-01-04";
const event = { title: "Building A walkthrough", start: "09:30", end: "10:00" };

function select(deviceZone, day = date, entry = event, now = new Date("2026-12-04T15:00Z")) {
  return selectHomeDay({ date: day, deviceZone, now, clock: homeClock(now, teamZone),
    agenda: { date: day, timeZone: teamZone, entries: [entry] } });
}

test("Home converts the date of the activity, including weeks with different daylight saving rules", () => {
  for (const [zone, day, local, original] of [
    [pacific, date, "06:30–07:00 PST", "09:30–10:00 EST"],
    [pacific, "2027-07-04", "06:30–07:00 PDT", "09:30–10:00 EDT"],
    ["America/Chicago", date, "08:30–09:00 CST", "09:30–10:00 EST"],
    ["America/Denver", date, "07:30–08:00 MST", "09:30–10:00 EST"],
    ["America/Phoenix", "2027-07-04", "06:30–07:00 MST", "09:30–10:00 EDT"],
    ["Europe/Stockholm", "2027-03-20", "14:30–15:00 UTC+1", "09:30–10:00 EDT"],
    ["Asia/Kathmandu", date, "20:15–20:45 UTC+5:45", "09:30–10:00 EST"],
  ]) {
    const row = select(zone, day).main;
    expect(row.timing.local.label).toBe(local);
    expect(row.timing.schedule.label).toBe(original);
    expect(row.duration).toBe(30);
  }
});

test("Home keeps the team navigation date but displays the local day across midnight", () => {
  const day = select(pacific, date, { ...event, start: "01:00", end: "02:00" });
  expect(day.main.timing.local.start.date).toBe("2027-01-03");
  const html = renderActivity(day, day.main, { schedule: true });
  expect(html).toContain("Sun 3 Jan 2027");
  expect(html).toContain("22:00–23:00");
  expect(html).toContain("Schedule · 4 Jan");
  expect(html).toContain('data-dashboard-open-schedule-date="2027-01-04"');
  expect(renderHomeFeature(day.overview)).toContain("Sun 3 Jan 2027");
  expect(renderHomeTimeline(day, false, null, date)).toContain("3 Jan");
  const late = select("Europe/Stockholm", date, { ...event, start: "23:30", end: "24:00" });
  expect(late.main.timing.local.start.date).toBe("2027-01-05");
  expect(late.main.timing.local.range).toBe("05:30–06:00");
  const crossing = select("Europe/Stockholm", date, { ...event, start: "17:30", end: "18:30" });
  expect(renderActivity(crossing, crossing.main, {})).toContain("Ends 5 Jan");
});

test("Actual elapsed minutes and the ended check survive clock changes", () => {
  const change = { ...event, start: "01:30", end: "03:30" };
  const spring = select(teamZone, "2027-03-14", change, new Date("2027-03-14T07:29Z"));
  expect(spring.main).toMatchObject({ duration: 60, ongoing: true, ended: false });
  expect(spring.main.timing.local.label).toBe("01:30 EST – 03:30 EDT");
  expect(select(pacific, "2027-03-14", change, new Date("2027-03-14T07:30Z")).main.ended).toBe(true);
  const fall = select(pacific, "2027-11-07", { ...event, start: "00:30", end: "02:30" });
  expect(fall.main.duration).toBe(180);
  expect(fall.main.timing.local.label).toBe("21:30–00:30 PDT");
});

test("Home never guesses a local instant for a repeated or nonexistent team time", () => {
  for (const [day, start] of [["2027-11-07", "01:30"], ["2027-03-14", "02:30"]]) {
    const selected = select(pacific, day, { ...event, start, end: "03:30" });
    const html = renderActivity(selected, selected.main, {});
    expect(html).toContain("Schedule time");
    expect(html).toContain("Eastern Time");
    expect(html).toContain("Clock change");
    expect(html).not.toMatch(/Your time|Pacific Time/);
  }
});

test("Local schedules need only one time, and all-day events never shift", () => {
  const home = select(teamZone);
  expect(home.main.timing.schedule).toBeNull();
  const allDay = select(pacific, date, { ...event, start: null, end: null });
  const html = renderActivity(allDay, allDay.main, {});
  expect(html).toContain("Mon 4 Jan 2027");
  expect(html).toContain("All day");
  expect(html).not.toMatch(/Your time|Schedule time|America\/|PST|EST/);
});
