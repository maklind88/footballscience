import { expect, test } from "@playwright/test";
import { buildClipMatrix, buildCohortMetrics, buildMatrixDrilldown } from "../src/modules/video-analysis/services/clipAnalyticsService.js";
import { buildClipLibraryStats } from "../src/modules/video-analysis/services/clipLibraryService.js";
import { renderAnalysisReportSummary } from "../src/modules/video-analysis/components/AnalysisReportSummary.js";

const phase = { id: "phase", videoId: "video1", matchId: "game", period: "1",
  phase: "Offensive Transition", subPhase: "Offensive Transition", startMs: 0, endMs: 15000,
  metadata: { clipKind: "phase", momentKey: "video1:coach1:0", ownerId: "coach1" } };
const action = { ...phase, id: "action", outcome: "Positive",
  metadata: { ...phase.metadata, clipKind: "subPhase" } };
const other = { ...action, id: "other", startMs: 10000, endMs: 25000, outcome: "Development", metadata: {} };

test("phase and sub-phase count once and retain both originals", () => {
  const clips = [phase, action, other];
  const expected = { situationCount: 1, tagCount: 2, durationMs: 15000, positiveRate: 1 };
  const matrix = { selectedRow: phase.phase, selectedColumn: "Positive" };
  expect(buildMatrixDrilldown(clips, matrix)).toMatchObject({ ...expected, clipIds: ["phase", "action"] });
  expect(buildClipMatrix(clips).columns).not.toContain("Neutral");
  expect(buildCohortMetrics([phase, action])).toMatchObject(expected);
});

test("previously saved presentations still display situation and legacy clip summaries", () => {
  const saved = renderAnalysisReportSummary({ metadata: { analysisReport: {
    schema: "football-science-analysis-report-v1", summary: { situationCount: 1, tagCount: 2, durationMs: 15000, positiveRate: 1 },
  } } });
  expect(saved).toContain("Situations");
  expect(saved).toContain("Tags");
  expect(saved).toContain("100%");
  expect(saved).toContain("Print / PDF");
  const legacy = renderAnalysisReportSummary({ metadata: { analysisReport: {
    schema: "football-science-analysis-report-v1", summary: { clipCount: 2, durationMs: 30000 },
  } } });
  expect(legacy).toContain("Clips");
  expect(legacy).not.toContain("Situations");
});

test("different situations can overlap without counting video twice", () => {
  const clips = [other, action, phase, action];
  const expected = { situationCount: 2, tagCount: 3, durationMs: 25000, averageDurationMs: 15000 };
  expect(buildCohortMetrics(clips)).toMatchObject({ ...expected, positiveRate: 0.5 });
  expect(buildClipLibraryStats(clips)).toMatchObject(expected);
  const config = { rowAxis: "phase", columnAxis: "period" };
  for (const [metric, value] of [["count", 2], ["duration", 25000], ["averageDuration", 15000], ["positiveRate", 0.5]]) {
    expect(buildClipMatrix(clips, { ...config, metric }).rows[0].cells.get("1").value).toBe(value);
  }
});

test("same coach bucket across staff, conflicting outcomes and non-contiguous coverage", () => {
  const second = { ...other, startMs: 20000, metadata: { owner_id: "coach2", moment_key: "video1:coach2:0" } };
  const clips = [second, action, phase];
  expect(buildCohortMetrics(clips)).toMatchObject({ situationCount: 1, durationMs: 20000, mixedRate: 1,
    outcomes: { Mixed: 1, Neutral: 0, Positive: 0, Development: 0 } });
  expect(buildClipMatrix(clips).columns).toEqual(["Mixed"]);
});

test("parallel drills stay separate and 28 player tags share one exercise moment", () => {
  const players = Array.from({ length: 28 }, (_, i) => ({ ...phase, id: "p" + i, phase: "Player", subPhase: "Player",
    players: [{ player_id: "p" + i }], eventType: "training", metadata: { clipKind: "player",
      trainingExercise: { id: "exercise1", pitch: "A" }, momentKey: "m" } }));
  expect(buildCohortMetrics(players)).toMatchObject({ situationCount: 1, tagCount: 28, durationMs: 15000 });
  expect(buildClipMatrix(players, { rowAxis: "player" }).rows).toHaveLength(28);
  const parallel = { ...players[0], id: "other", metadata: { momentKey: "m", trainingExercise: { id: "exercise2", pitch: "B" } } };
  expect(buildCohortMetrics([...players, parallel])).toMatchObject({ situationCount: 2, durationMs: 15000 });
});

test("legacy evidence requires exact intervals and cannot bridge conflicting keys or sources", () => {
  const legacy = { ...phase, id: "legacy", metadata: {} };
  const different = { ...phase, id: "different", metadata: { momentKey: "other" } };
  expect(buildCohortMetrics([phase, legacy]).situationCount).toBe(1);
  expect(buildCohortMetrics([phase, legacy, different]).situationCount).toBe(3);
  for (const override of [{ period: "2" }, { videoId: "video2" }, { matchId: "game2" }, { team_id: "other" }]) {
    expect(buildCohortMetrics([phase, { ...action, ...override }])).toMatchObject({ situationCount: 2, durationMs: 30000 });
  }
  expect(buildCohortMetrics([phase, action].map(({ id }) => ({ id, startMs: 0, endMs: 2000 }))).situationCount).toBe(2);
});

test("observations follow their original and matrix cells preserve explicit player links", () => {
  const rows = ["A", "B"].map(id => ({ ...action, id, players: [{ player_id: id }],
    mini_game_principles: [{ id: "principle-" + id }] }));
  const observation = { ...other, phase: "Observation", metadata: { clipKind: "observation", observationOf: "A" } };
  const clips = [observation, ...rows];
  const matrix = { rowAxis: "player", columnAxis: "miniGamePrinciple" };
  const model = buildClipMatrix(clips, matrix);
  expect(model.rows[0].counts.get("principle-A")).toBe(1);
  expect(model.rows[0].counts.has("principle-B")).toBe(false);
  expect(buildMatrixDrilldown(clips, { ...matrix, selectedRow: "A", selectedColumn: "principle-B" }).clipIds).toEqual([]);
  expect(buildCohortMetrics(clips)).toMatchObject({ situationCount: 1, mixedRate: 1, tagCount: 3 });
});

test("matrix totals count unique linked situations, not the sum of player and principle cells", () => {
  const linked = { ...action, players: [{ player_id: "A" }, { player_id: "B" }],
    mini_game_principles: [{ id: "Drive" }, { id: "Turn" }] };
  const clips = [phase, linked, { ...other, players: [{ player_id: "C" }] },
    { ...other, id: "unlinked", mini_game_principles: [{ id: "Split" }] }];
  const config = { mode: "mg-principle-player", metric: "duration", selectedColumn: "B" };
  const model = buildClipMatrix(clips, config);
  expect(model).toMatchObject({ situationCount: 2, hasMissing: true, includeMissing: false,
    total: { count: 1, value: 15000 }, selection: { situationCount: 1, tagCount: 2, durationMs: 15000 } });
  expect(model.columns).toEqual(["A", "B"]);
  expect(model.rows.map(row => row.label)).toEqual(["Drive", "Turn"]);
  expect(model.rows[0].total).toMatchObject({ count: 1, value: 15000 });
  expect(model.columnTotals.get("B")).toMatchObject({ count: 1, value: 15000 });
  for (const selection of [{}, { selectedColumn: "B" }, { selectedRow: "Turn" }]) {
    expect(buildMatrixDrilldown(clips, { mode: config.mode, ...selection }).clipIds).toEqual(["phase", "action"]);
  }
  const all = buildClipMatrix(clips, { mode: config.mode, includeMissing: true });
  expect(all.total.count).toBe(2);
  expect(all.columns.at(-1)).toBe("No player");
  expect(all.rows.find(row => row.label === "Split").cells.has("C")).toBe(false);
  expect(all.rows.at(-1).cells.get("C").count).toBe(1);
});
