import { expect, test } from "@playwright/test";
import { academyHours, academyYearHours, yearHoursCsv } from "../src/modules/academy/academy-hours.mjs";

const booked = { status: "scheduled", reason: "" };
const metrics = ["minutes", "plannedMinutes", "visits", "missing", "absent"];

function fixture() {
  const days = {
    "2027-12-31": booked,
    "2028-01-01": { ...booked, hours: { start: "08:00", end: "12:31" } },
    "2028-01-02": { status: "available", reason: "" },
    "2028-02-29": booked,
    "2028-04-03": booked,
    "2028-04-04": { ...booked, hours: { absent: true } },
    "2028-07-01": booked,
    "2028-12-31": booked,
    "2029-01-01": booked,
  };
  const events = Object.keys(days).filter(date => date !== "2028-07-01")
    .map(date => ({ date, type: "training", title: "Training", time: "11:00" }));
  const windows = Object.fromEntries(Object.keys(days).map(date => [date, { start: "08:30", end: "13:30" }]));
  windows["2028-02-29"] = { start: "09:00", end: "11:01" };
  delete windows["2028-04-03"];
  const state = {
    players: [{ id: "one", name: "First Guest", countsInSquad: false, rosterType: "academy" }],
    academy: { members: [{ playerId: "one", from: "2027-12-31", days }] },
    academyMeals: { rule: "training-offsets", timeZone: "America/New_York", windows },
  };
  return { state, events, year: "2028", now: new Date("2028-12-31T18:29:59Z") };
}

test("Year groups the same visits and exact minutes as Month, including leap day and archived guests", () => {
  const input = fixture();
  input.state.archivedPlayers = [{ id: "old", name: "Former Guest", archivedAt: "2028-03-01" }];
  input.state.academy.members.push({ playerId: "old", from: "2028-02-29", days: { "2028-02-29": booked } });
  const { rows, total } = academyYearHours(input);
  expect(rows).toHaveLength(2);
  const first = rows.find(row => row.id === "one");
  expect(first).toMatchObject({ minutes: 392, visits: 2, plannedMinutes: 300, missing: 1, absent: 1 });
  expect(first.months.map(month => month.minutes)).toEqual([271, 121, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(first.months[3]).toMatchObject({ missing: 1, absent: 1 });
  expect(first.months[11].plannedMinutes).toBe(300);
  expect(rows.find(row => row.id === "old")).toMatchObject({ minutes: 121, visits: 1 });
  expect(total).toMatchObject({ minutes: 513, visits: 3, plannedMinutes: 300, missing: 1, absent: 1 });
  expect(total.months).toHaveLength(12);
  for (const [index, totals] of total.months.entries()) {
    const month = "2028-" + String(index + 1).padStart(2, "0");
    const monthly = academyHours({ ...input, month });
    for (const key of metrics) {
      expect(totals[key], month + " " + key).toBe(monthly.total[key]);
      expect(first.months[index][key]).toBe(monthly.rows.find(row => row.id === "one")[key]);
    }
  }
});

test("December counts at team-local departure and year changes isolate adjacent dates", () => {
  const input = fixture();
  expect(academyYearHours({ ...input, year: "2027" }).total.minutes).toBe(300);
  expect(academyYearHours({ ...input, year: "2029" }).total).toMatchObject({ minutes: 0, plannedMinutes: 300 });
  input.now = new Date("2028-12-31T18:30:00Z");
  const report = academyYearHours(input);
  expect(report.total).toMatchObject({ minutes: 692, visits: 3, plannedMinutes: 0 });
  expect(report.total.months[11].minutes).toBe(300);
  input.state.academyRestricted = true;
  const restricted = academyYearHours(input);
  expect(restricted.rows).toEqual([]);
  expect(restricted.total).toMatchObject({ minutes: 0, visits: 0, plannedMinutes: 0, missing: 0, absent: 0 });
  expect(yearHoursCsv(restricted)).not.toContain("First Guest");
});

test("Year CSV protects names and rounds annual hours only after summing exact minutes", () => {
  const input = fixture();
  input.state.players[0].name = '=SUM("test")';
  const csv = yearHoursCsv(academyYearHours(input));
  const row = csv.split(/\r?\n/).find(line => line.includes("SUM"));
  expect(row).toContain('"\u0027=SUM(""test"")"');
  // Jan and Feb round to 4.52 + 2.02, but 392 minutes is 6.53 hours.
  expect(row).toContain('"4.52"');
  expect(row).toContain('"2.02"');
  expect(row).toContain('"6.53"');
});
