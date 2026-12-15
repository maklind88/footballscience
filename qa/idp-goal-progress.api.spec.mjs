import { expect, test } from "@playwright/test";
import {
  formatGoalValue,
  goalProgress,
  recentCoachCheckins,
  renderCoachCheckins,
  renderGoalProgress,
} from "../src/modules/idp/idp-goal-progress.mjs";

test("IDP measures distance travelled from baseline in either direction, including zero", () => {
  const progress = (baselineValue, currentValue, targetValue) => goalProgress({ baselineValue, currentValue, targetValue });
  expect(progress(6, 4, 2)).toBe(50);
  expect(progress(3, 5, 8)).toBe(40);
  expect(progress(6, 3, 0)).toBe(50);
  expect(progress(6, 0, 0)).toBe(100);
  expect(progress("0", "0", "5")).toBe(0);
  expect(progress(6, 9, 2)).toBe(0);
  expect(progress(6, 1, 2)).toBe(100);
  expect(progress(-2, 0, 2)).toBe(50);
  expect(progress(0, 99.99, 100)).toBe(99);
  expect(progress(2, 2, 2)).toBe(100);
  expect(progress(2, 4, 2)).toBeNull();
  expect(formatGoalValue(1.25, "%")).toBe("1.25%");
  expect(formatGoalValue(0, "reps")).toBe("0 reps");
});

test("IDP distinguishes the share of a target, a completed goal and missing measurements", () => {
  const goal = { baselineValue: "", currentValue: 3, targetValue: 10 };
  expect(goalProgress(goal)).toBe(30);
  expect(renderGoalProgress(goal, "Touches")).toContain("30% of target");
  expect(goalProgress({ ...goal, targetValue: 0 })).toBeNull();
  for (const missing of ["", " ", null, undefined, "NaN", Infinity]) {
    expect(goalProgress({ ...goal, targetValue: missing })).toBeNull();
    expect(goalProgress({ ...goal, currentValue: missing })).toBeNull();
  }
  expect(goalProgress({ status: "achieved" })).toBe(100);
  const qualitative = renderGoalProgress({ metricType: "observation" }, "Coach notes");
  expect(qualitative).not.toContain('role="meter"');
  expect(qualitative).not.toContain("Baseline");
});

test("recent coach check-ins isolate goals, ignore player attempts and order same-day entries without mutation", () => {
  const entry = { goalId: "one", checkinOn: "2026-12-15" };
  const detail = { goalCheckins: [
    { ...entry, value: 4, createdAt: "2026-12-15T13:00:00Z" },
    { ...entry, entrySource: "player_attempts", value: 30, createdAt: "2026-12-15T15:00:00Z" },
    { ...entry, goalId: "two", value: 40, createdAt: "2026-12-15T15:00:00Z" },
    { ...entry, value: 0, createdAt: "2026-12-15T14:00:00Z", note: "<strong>Coach</strong>" },
    ...[14, 13, 12, 11].map((day) => ({ ...entry, value: day, checkinOn: `2026-12-${day}` })),
  ] };
  expect(recentCoachCheckins(detail, "one").map((item) => item.value)).toEqual([0, 4, 14, 13, 12]);
  expect(detail.goalCheckins[0].value).toBe(4);
  const rendered = renderCoachCheckins({ id: "one" }, detail);
  expect(rendered).toContain("4 → 0");
  expect(rendered).toContain("&lt;strong&gt;Coach&lt;/strong&gt;");
  expect(rendered).not.toContain("<strong>Coach</strong>");
});
