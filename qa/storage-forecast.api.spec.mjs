import { expect, test } from "@playwright/test";
import { forecastStorage, nextSamples } from "../src/core/storage-forecast.mjs";

const day = 86400000;
const sample = (offset, usage, quota = 1000) =>
  ({ time: Date.UTC(2026, 11, 1) + offset * day, usage, quota });
const forecast = (...usage) => {
  const points = usage.map((value, i) => sample(i, value));
  return forecastStorage(points.slice(0, -1), points.at(-1));
};

test("daily samples are bounded, numeric only, immutable and order independent across tabs", () => {
  const history = Object.freeze(Array.from({ length: 45 }, (_, i) =>
    Object.freeze({ ...sample(i, i), user: "private", draft: "private" })));
  const current = sample(44.75, 123);
  const saved = nextSamples(history, { ...current, hidden: "private" });
  expect(saved).toEqual([...Array.from({ length: 30 }, (_, i) => sample(i + 14, i + 14)), current]);
  expect(nextSamples(saved, sample(44.5, 999))).toEqual(saved);
  expect(nextSamples([...saved].reverse(), current)).toEqual(saved);
  expect(nextSamples(saved, sample(75, 10))).toEqual([sample(75, 10)]);
  const low = sample(0, 100), high = sample(0, 120, 900);
  expect(nextSamples([low], high)).toEqual([high]);
  expect(nextSamples([high], low)).toEqual([high]);
});

test("a missing estimate never displays an old forecast or a safe level", () => {
  const invalid = [null, undefined, {}, sample(0, NaN), sample(0, -1), sample(0, 1, 0),
    sample(0, 0, Infinity), sample(0, "5"), sample(NaN, 10), sample(0, 100, null)];
  const valid = [sample(0, 50), sample(1, 100)];
  for (const bad of invalid) {
    expect(forecastStorage(valid, bad)).toEqual({ level: "unknown", remaining: null, ratio: null,
      bytesPerDay: null, daysLeft: null, count: 0, spanDays: 0 });
  }
  expect(nextSamples(invalid, sample(0, 0))).toEqual([sample(0, 0)]);
  expect(forecastStorage(null, sample(0, 0))).toMatchObject({ level: "ok", count: 1, remaining: 1000 });
});

test("the current usage alone can raise or clear a warning even without a trend", () => {
  for (const [usage, level] of [[799, "ok"], [800, "warning"], [949, "warning"], [950, "critical"]]) {
    expect(forecast(usage)).toMatchObject({ level, daysLeft: null, bytesPerDay: null, remaining: 1000 - usage });
  }
  expect(forecast(1300)).toMatchObject({ level: "critical", ratio: 1, remaining: 0 });
  expect(forecast(950, 310)).toMatchObject({ level: "ok", daysLeft: null });
});

test("three UTC days and 48 hours are both necessary, excluding stale and future readings", () => {
  const samples = [sample(-31, 0), sample(0.25, 5), sample(1, 10), sample(1.5, 20), sample(3, 90)];
  expect(forecastStorage(samples, sample(2, 30))).toMatchObject({ count: 3, spanDays: 1.75, daysLeft: null });
  expect(forecastStorage([sample(0, 1), sample(0.5, 2)], sample(4, 10))).toMatchObject({
    count: 2, spanDays: 3.5, bytesPerDay: null, daysLeft: null,
  });
  expect(forecast(10, 20, 30)).toMatchObject({ count: 3, spanDays: 2, bytesPerDay: 10, daysLeft: 97 });
});

test("time-based pressure uses real elapsed intervals and current quota, not the change in quota", () => {
  const history = [sample(0, 100, 500), sample(2, 150, 800)];
  const today = sample(6, 250, 1000);
  expect(forecastStorage(history, today)).toEqual({ level: "warning", ratio: 0.25, remaining: 750,
    bytesPerDay: 25, daysLeft: 30, count: 3, spanDays: 6 });
  expect(forecastStorage(history, { ...today, quota: 1001 })).toMatchObject({ level: "ok", daysLeft: 30.04 });
  expect(forecastStorage(history, { ...today, quota: 425 })).toMatchObject({ level: "critical", daysLeft: 7 });
  expect(forecastStorage(history, { ...today, quota: 426 })).toMatchObject({ level: "warning", daysLeft: 7.04 });
});

test("one jump cannot predict exhaustion, while measured pressure still warns immediately", () => {
  expect(forecast(5, 5, 400)).toMatchObject({ level: "ok", daysLeft: null });
  expect(forecast(5, 5, 400, 400)).toMatchObject({ level: "ok", daysLeft: null });
  expect(forecast(5, 6, 7, 650)).toMatchObject({ level: "ok", bytesPerDay: 1 });
  expect(forecast(5, 5, 950)).toMatchObject({ level: "critical", daysLeft: null });
  expect(forecast(100, 200, 300)).toMatchObject({ level: "critical", daysLeft: 7 });
});

test("archiving resets rapid growth and a steady or declining trend has no deadline", () => {
  expect(forecast(100, 200, 300, 400, 120)).toMatchObject({
    level: "ok", count: 1, daysLeft: null, bytesPerDay: null,
  });
  expect(forecast(100, 200, 300, 400, 120, 121, 122)).toMatchObject({ count: 3, bytesPerDay: 1, daysLeft: 878 });
  expect(forecast(300, 300, 300)).toMatchObject({ bytesPerDay: 0, daysLeft: null });
  expect(forecast(310, 305, 300)).toMatchObject({ bytesPerDay: -5, daysLeft: null });
  expect(forecast(...Array.from({ length: 11 }, (_, i) => i))).toMatchObject({ count: 8, spanDays: 7 });
});
