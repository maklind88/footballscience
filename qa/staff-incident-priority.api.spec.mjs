import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { prioritizeIncidents, technicalSummary } from "../src/core/staff-incident-priority.mjs";
const { reserveAlert } = createRequire(import.meta.url)("../api/_lib/staff-incident-alerts.js");
const base = Date.UTC(2026, 1, 1);
function event(i, minutes, diagnosis = "busy", status = "attention", source = "schedule") {
  const createdAt = new Date(base + minutes * 60000).toISOString();
  return { id: String(i), createdAt, updatedAt: createdAt, diagnosis, source, status };
}

test("technical priorities use distinct open cases with the same source and cause, independent of display order", () => {
  const input = [
    event(1, 0), event(2, 31), event(3, 59), event(4, 90), event(5, 117), event(6, 180),
    event(7, 32, "busy", "closed"), event(8, 33, "busy", "recovered"),
    event(9, 34, "busy", "attention", "scouting"), event(10, 37, "conflict"),
    event(11, 47, "quota"), event(12, 55, "storage"), event(13, 61, "storage"), event(14, 68, "storage"),
    event(15, 75, "unverified", "attention", "backup"),
  ].reverse().map(Object.freeze);
  const ranked = prioritizeIncidents(input);
  expect(ranked.slice(0, 3).map(row => row.id)).toEqual(["14", "13", "12"]);
  expect(ranked.slice(0, 3).every(row => row.priority === "critical")).toBe(true);
  expect(ranked.filter(row => row.priority === "high").map(row => row.id)).toEqual(["5", "4", "15", "3", "11", "2", "1"]);
  expect(ranked.filter(row => row.priority === "low").map(row => row.id)).toEqual(["8", "7"]);
  expect(technicalSummary(input)).toEqual({ count: 4, critical: 1 });
  const spaced = [event(1, 0), event(2, 30), event(3, 60)];
  expect(prioritizeIncidents(spaced).every(row => row.occurrences === 2 && !row.technical)).toBe(true);
  expect(technicalSummary(Array.from({ length: 20 }, (_, i) => event(i, i, "offline"))).count).toBe(0);
});

test("each rolling peak matches an exhaustive count, including equal times, sparse runs and old closures", () => {
  const times = [0, 0, 4, 57, 59, 60, 61, 62, 63, 67, 91, 121, 127, 140, 185, 190, 240, 303];
  const rows = times.map((t, i) => event(i, t));
  for (const item of prioritizeIncidents(rows)) {
    const at = times[+item.id];
    const expected = Math.max(...times.filter(t => t <= at && at < t + 60)
      .map(start => times.filter(x => x >= start && x < start + 60).length));
    expect(item.occurrences).toBe(expected);
  }
  const old = [event(1, 0), event(2, 15), event(3, 30), event(4, 6000)];
  old[0].updatedAt = old[3].updatedAt;
  expect(prioritizeIncidents(old).find(row => row.id === "4").technical).toBe(false);
  expect(technicalSummary(old)).toEqual({ count: 1, critical: 0 });
  old[0].status = "recovered";
  expect(technicalSummary(old)).toEqual({ count: 0, critical: 0 });
});

test("push budget survives refreshes, limits bursts and reserves space for escalation", () => {
  let meta = { existing: "preserved" };
  const attempt = (source, priority, minutes) => {
    const result = reserveAlert(meta, { source, priority, id: source + minutes, technical: true,
      diagnosis: "busy" }, base + minutes * 60000);
    if (result) meta = result.metadata;
    return Boolean(result);
  };
  expect(attempt("schedule", "high", 0)).toBe(true);
  expect(attempt("schedule", "high", 1)).toBe(false);
  expect(attempt("admin", "high", 2)).toBe(true);
  expect(attempt("chat", "high", 3)).toBe(true);
  expect(attempt("idp", "high", 4)).toBe(false);
  expect(attempt("schedule", "critical", 5)).toBe(true);
  expect(attempt("admin", "critical", 6)).toBe(true);
  expect(attempt("chat", "critical", 7)).toBe(false);
  expect(attempt("chat", "critical", 15)).toBe(true);
  expect(attempt("schedule", "high", 64)).toBe(false);
  expect(attempt("schedule", "high", 65)).toBe(true);
  expect(meta.existing).toBe("preserved");
});
