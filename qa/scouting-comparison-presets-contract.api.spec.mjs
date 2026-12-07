import { expect, test } from "@playwright/test";
import { createScoutingComparisonMetricPresets } from "../src/modules/scouting/index.mjs";

test("Scouting comparison presets resolve available metrics without inventing ids", () => {
  const options = [
    { id: "minutes", label: "Minutes" },
    { id: "matches", label: "Matches" },
    { id: "goals-per-90", label: "Goals per 90" },
    { id: "xg-per-90", label: "xG per 90" },
    { id: "shots-per-90", label: "Shots per 90" },
    { id: "interceptions-per-90", label: "Interceptions per 90" },
    { id: "defensive-duels-won", label: "Defensive duels won" },
  ];

  const presets = createScoutingComparisonMetricPresets(options);

  expect(presets.find((preset) => preset.id === "availability")?.metricIds).toEqual(["minutes", "matches"]);
  expect(presets.find((preset) => preset.id === "goal-threat")?.metricIds).toEqual([
    "goals-per-90",
    "xg-per-90",
    "shots-per-90",
  ]);
  expect(presets.find((preset) => preset.id === "defending")?.metricIds).toEqual([
    "defensive-duels-won",
    "interceptions-per-90",
  ]);
  expect(new Set(presets.flatMap((preset) => preset.metricIds)).has("missing-metric")).toBe(false);
});
