import { expect, test } from "@playwright/test";
import { coverageMatrix, priorTrainingWeeks } from "../src/modules/periodization/periodization-coverage.mjs";
import { createPeriodizationRenderer } from "../src/modules/periodization/periodization-renderer.mjs";
import { periodizationTeamPrinciplesBySubPhase as team } from "../src/modules/periodization/periodization-state.mjs";

const training = { daySchedule: "Training", sessionType: "Training", physicalLoad: "Moderate", matchDay: "Match Day -2" };
const tagged = { ...training, subPhases: ["Build Up", "High Press", "Build Up"], matchPhases: "In Possession|Out of Possession" };

test("Coverage: full ISO weeks across a year, a leap day and both clock changes", () => {
  for (const [start, first, last, numbers] of [
    ["2027-01-18", "2026-12-21", "2027-01-17", [52, 53, 1, 2]],
    ["2028-03-20", "2028-02-21", "2028-03-19", [8, 9, 10, 11]],
    ["2026-11-16", "2026-10-19", "2026-11-15", [43, 44, 45, 46]],
  ]) {
    const seen = new Set();
    const history = priorTrainingWeeks(start, { getDay(date) { seen.add(date); return tagged; }, getEvents: () => [] });
    expect(seen.size).toBe(56);
    expect(seen.has(start)).toBe(false);
    const { weeks, rows, total } = coverageMatrix(history);
    expect(weeks.map(w => w.number)).toEqual(numbers);
    expect([weeks[0].start, weeks.at(-1).end, total]).toEqual([first, last, 28]);
    expect(rows.find(row => row.label === "Build Up").counts).toEqual([7, 7, 7, 7]);
  }
});

test("Coverage: one day per tag, training only, explicit missing tags at each level", () => {
  const days = {
    "2027-01-04": tagged, "2027-01-22": { ...tagged, subPhases: ["Box Defending"] },
    "2027-02-01": tagged, "2027-02-03": { ...training, matchPhases: ["In Possession"] },
    "2027-02-04": { ...tagged, daySchedule: "Training + Travel", subPhases: "Build Up|Other" },
    "2027-02-05": { ...tagged, sessionType: "Recovery" },
    "2027-02-06": { ...tagged, daySchedule: "Off" },
    "2027-02-07": { ...tagged, daySchedule: "Travel Day" },
    "2027-02-08": tagged, "2027-02-09": tagged, "2027-02-10": tagged,
    "2027-02-11": { ...tagged, matchDay: "Match Day" },
    "2027-02-28": { ...training, subPhases: ["Build Up"] },
    "2027-03-01": tagged,
  };
  const scheduled = { "2027-02-01": ["Training", "Training"], "2027-02-08": ["Lift"], "2027-02-09": ["IDP"], "2027-02-10": ["Match"] };
  const history = priorTrainingWeeks("2027-03-01", {
    getDay: date => days[date],
    getEvents: date => (scheduled[date] || []).map(title => ({ date, title, type: title === "Match" ? "match" : "training" })),
  });
  const model = coverageMatrix(history);
  expect(model.total).toBe(4);
  expect(model.missing.map(day => day.date)).toEqual(["2027-02-03"]);
  expect(model.rows.find(r => r.label === "Build Up").counts).toEqual([2, 0, 0, 1]);
  expect(model.rows.find(r => r.label === "Other").days[0].md).toBe("MD-2");
  expect(model.rows.find(r => r.label === "Box Defending").previous.date).toBe("2027-01-22");
  expect(model.rows.find(r => r.label === "Finishing Phase").days).toEqual([]);
  const phases = coverageMatrix(history, 4, "matchPhases");
  expect(phases.missing.map(day => day.date)).toEqual(["2027-02-28"]);
  expect(phases.rows.find(r => r.label === "In Possession").counts).toEqual([3, 0, 0, 0]);
  expect(coverageMatrix(history, 6).total).toBe(5);
  expect(coverageMatrix(history, 8).total).toBe(6);
});

test("Principles use the active sub phase catalog without relabelling past days", () => {
  const item = { kind: "team-principle", subPhaseId: "high-press", title: "Press together" };
  const items = [item, { ...item, title: "Old title", archived: true },
    { ...item, title: "Build", subPhaseId: "build-up" }, { ...item, title: "Cover" }];
  const renderer = createPeriodizationRenderer({ getGameModelCatalog: () => ({ items }) });
  const scope = phase => ({ phase, labels: renderer.getPrincipleOptions({ subPhases: [phase] }, team, { requirePhase: true }) });
  const combined = "High Press vs GK & High Press";
  const days = {
    "2027-01-04": { ...tagged, teamPrinciples: ["Cover"] },
    "2027-01-05": { ...tagged, subPhases: ["Build Up"], teamPrinciples: ["Cover"] },
    "2027-02-01": { ...tagged, teamPrinciples: "Build|Press together|Press together" },
    "2027-02-02": { ...tagged, teamPrinciples: ["Old title", "Build"] },
    "2027-02-03": { ...tagged, subPhases: [combined], teamPrinciples: ["Cover"] },
  };
  const history = priorTrainingWeeks("2027-03-01", { getDay: date => days[date], getEvents: () => [] });
  const matrix = phase => coverageMatrix(history, 4, "teamPrinciples", scope(phase));
  const { rows, missing, total } = matrix("High Press");
  expect(total).toBe(2);
  expect(rows.map(row => row.label)).toEqual(["Cover", "Press together"]);
  expect(rows[0].previous.date).toBe("2027-01-04");
  expect(rows[1].counts).toEqual([1, 0, 0, 0]);
  expect(missing.map(day => day.date)).toEqual(["2027-02-02"]);
  expect(matrix(combined).rows.find(r => r.label === "Cover").days[0].date).toBe("2027-02-03");
  expect(matrix("Build Up").rows[0].days).toHaveLength(2);
  expect(matrix("Unknown").rows).toEqual([]);
  items.length = 0;
  expect(matrix("High Press")).toMatchObject({ rows: [], missing: [], total: 2 });
  expect(days["2027-02-02"].teamPrinciples).toEqual(["Old title", "Build"]);
});
