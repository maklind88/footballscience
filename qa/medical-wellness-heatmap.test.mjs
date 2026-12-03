import assert from "node:assert/strict";
import { test } from "node:test";
import {
  projectMedicalWellnessHeatmap, summarizeMedicalWellnessPlayerAreas,
} from "../src/modules/medical/medical-wellness-heatmap.mjs";
import { bodyMarkerPoint, preferredBodyView, regionNames } from "../src/modules/wellness/body-map-regions.mjs";

const response = (regions) => ({ ok: true, from: "2026-11-04", through: "2026-12-03", regions });

test("projects regional counts only, with left and right preserved independently", () => {
  const projected = projectMedicalWellnessHeatmap(response([
    { region: "left-hamstring", players: 3, reports: 5, playerIds: ["fictional-id"] },
    { region: "right-hamstring", players: 1, reports: 2, note: "Unrecognized field" },
  ]));
  assert.deepEqual(projected, {
    from: "2026-11-04", through: "2026-12-03", reported: new Map([
      ["left-hamstring", { players: 3, reports: 5 }],
      ["right-hamstring", { players: 1, reports: 2 }],
    ]),
  });
  assert.equal(projectMedicalWellnessHeatmap(response([])).reported.size, 0);
});

test("rejects visits outside the reporting window, unknown areas and repeated regions", () => {
  const valid = { region: "left-knee", players: 1, reports: 1 };
  assert.equal(projectMedicalWellnessHeatmap({ ...response([]), from: "2026-11-31" }), null);
  for (const rows of [
    [valid, valid],
    [{ ...valid, region: ["left-knee"] }],
    [{ ...valid, region: "unknown-area" }],
    [{ ...valid, players: 3 }],
    [{ ...valid, reports: 31 }],
  ]) assert.equal(projectMedicalWellnessHeatmap(response(rows)), null);
});

test("every supported region has a view and anatomical orientation follows the shared artwork", () => {
  for (const region of Object.keys(regionNames)) {
    const point = bodyMarkerPoint(preferredBodyView(region), region);
    assert.ok(point?.x > 0 && point.x < 1 && point.y > 0 && point.y < 1, region);
  }
  assert.ok(bodyMarkerPoint("front", "left-knee").x > .5);
  assert.ok(bodyMarkerPoint("back", "left-hamstring").x < .5);
  assert.equal(bodyMarkerPoint("right", "left-hamstring"), undefined);
});

test("summarizes a player's authorized reports by area and keeps the latest reported orientation", () => {
  const older = { date: "2026-12-01", sensations: [{ region: "left-calf", view: "back", intensity: 1 }] };
  const latest = { date: "2026-12-03", sensations: [
    { region: "left-calf", view: "left", note: "Unprojected by map" },
    { region: "left-calf", view: "back" },
    { region: "right-calf", view: "right" },
  ] };
  const quiet = { date: "2026-12-02", sensations: [] };

  assert.deepEqual(summarizeMedicalWellnessPlayerAreas([latest, quiet, older]), new Map([
    ["left-calf", { reports: 2, lastDate: "2026-12-03", lastView: "left" }],
    ["right-calf", { reports: 1, lastDate: "2026-12-03", lastView: "right" }],
  ]));
  assert.equal(summarizeMedicalWellnessPlayerAreas([quiet]).size, 0);
});
