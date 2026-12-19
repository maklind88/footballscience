import { expect, test } from "@playwright/test";
import { createMedicalReportsRenderer } from "../src/modules/medical/medical-reports-renderer.mjs";

const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const season = { plans: [{ id: "one" }], activeCount: 1, returnedCount: 0, managedDays: 20, unavailableDays: 20, major: 1, moderate: 0, minor: 0, light: 0, topPlayerDays: [{player: {id: 'p"1', name: '<script>Player</script>', position: "Defender"}, days: 20}] };

test("Reports preserves source values and distinguishes selected date from clinical periods", () => {
  const calls = [];
  const render = createMedicalReportsRenderer({
    escapeHtml, formatMedicalDateLabel: value => value,
    getMedicalDailyStats: date => { calls.push(date); return {fullCount: 15, modifiedCount: 1, unavailableCount: 10, unloggedCount: 5}; },
    getMedicalMonthAverageStats: () => ({averageParticipation: 10, loggedCount: 45}),
    getMedicalWindowAverage: () => 82,
    renderReportMetric: (label, value, meta = "") => `${label}:${value}:${meta}`,
  });
  const summary = {season, clinicalDate: "2026-12-02"};
  const original = JSON.stringify(summary);
  const markup = render(summary, "2026-09-05");
  expect(calls).toEqual(["2026-09-05"]);
  expect(markup).toContain("26 of 31 players");
  expect(markup).toContain("Review missing recommendations (5)");
  expect(markup).toContain(`--full:${100 * 15 / 31}%;--modified:${100 * 16 / 31}%;--recorded:${100 * 26 / 31}%`);
  expect(markup).toContain('style="width:10%"');
  expect(markup).toContain('style="width:82%"');
  expect(markup).toContain("Month average:10%:");
  expect(markup).toContain("5-session average:82%:planned sessions");
  expect(markup).toContain("December 2026");
  expect(markup).toContain("Through 2026-09-05");
  expect(markup).toContain("45 player-session entries");
  expect(markup).toContain("Not set is not an absence");
  expect(markup).toContain("Plan window ended");
  expect(markup).not.toContain("Returned");
  expect(markup).toContain("&lt;script>Player&lt;/script>");
  expect(markup).toContain('data-medical-select-player="p&quot;1"');
  expect(JSON.stringify(summary)).toBe(original);
});

test("Reports distinguishes missing participation from recorded zero", () => {
  const render = createMedicalReportsRenderer({
    escapeHtml, formatMedicalDateLabel: value => value,
    getMedicalDailyStats: () => ({fullCount: 0, modifiedCount: 0, unavailableCount: 0, unloggedCount: 0}),
    getMedicalMonthAverageStats: () => ({averageParticipation: null, loggedCount: 0}),
    getMedicalWindowAverage: () => 0,
    renderReportMetric: (label, value) => `${label}:${value}`,
  });
  const markup = render({season: {...season, plans: [], topPlayerDays: []}, clinicalDate: "2026-12-02"});
  expect(markup).toContain("0 of 0 players");
  expect(markup).not.toContain("data-medical-remaining");
  expect(markup).toContain("--full:0%;--modified:0%;--recorded:0%");
  expect(markup.match(/No recorded participation/g)).toHaveLength(1);
  expect(markup.match(/style="width:0%"/g)).toHaveLength(1);
  expect(markup).toContain("Month average:-");
  expect(markup).toContain("5-session average:0%");
  expect(markup).toContain("No medical plans in this period.");
  expect(markup).not.toMatch(/NaN|Infinity/);
});
