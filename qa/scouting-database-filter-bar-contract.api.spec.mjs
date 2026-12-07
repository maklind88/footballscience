import { expect, test } from "@playwright/test";
import {
  getScoutingDatabaseActiveFilters,
  renderScoutingDatabaseFilterBar,
  resetAllScoutingDatabaseFilters,
  resetScoutingDatabaseFilterFields,
} from "../src/modules/scouting/index.mjs";

test("Scouting Database filter bar describes active search and scouting filters", () => {
  const filters = getScoutingDatabaseActiveFilters({
    query: "Sheridan",
    league: "NWSL",
    team: "North Carolina Courage",
    position: "GK",
    metricIds: ["save-rate", "cross-stops", "launches"],
    metricMin: 80,
    roleProfileId: "sweeper-keeper",
    roleFitMin: 75,
    sortMetricId: "save-rate",
  }, {
    getMetricLabel: (id) => ({ "save-rate": "Save rate", "cross-stops": "Cross stops", launches: "Launches" })[id],
    getRoleProfileLabel: () => "Sweeper keeper",
  });

  expect(filters.map((filter) => filter.field)).toEqual([
    "query",
    "league",
    "team",
    "position",
    "metricIds",
    "metricMin",
    "roleProfileId",
    "roleFitMin",
    "sortMetricId",
  ]);
  expect(filters.find((filter) => filter.field === "metricIds")).toMatchObject({
    value: "Save rate, Cross stops +1",
    resetFields: ["metricIds", "metricId", "metricMin"],
  });
});

test("Scouting Database filter bar renders removable accessible controls and escapes values", () => {
  const markup = renderScoutingDatabaseFilterBar({ query: '<script>alert("x")</script>', league: "NWSL" });

  expect(markup).toContain("data-scouting-active-filter-bar");
  expect(markup).toContain('data-scouting-clear-filter="query"');
  expect(markup).toContain("data-scouting-clear-all-filters");
  expect(markup).toContain("&lt;script&gt;");
  expect(markup).not.toContain("<script>");
});

test("Scouting Database filter resets preserve source identity and clear paging", () => {
  const filters = {
    query: "Sheridan",
    source: "fsdb",
    fsdbGenderSegment: "women",
    league: "NWSL",
    metricId: "save-rate",
    metricIds: ["save-rate"],
    metricMin: 80,
    offset: 100,
    fsdbCursor: "cursor-2",
    fsdbCursorStack: ["cursor-1"],
  };

  expect(resetScoutingDatabaseFilterFields(filters, ["metricIds", "metricId", "metricMin"])).toMatchObject({
    source: "fsdb",
    fsdbGenderSegment: "women",
    metricId: "all",
    metricIds: [],
    metricMin: "",
    offset: 0,
    fsdbCursor: "",
    fsdbCursorStack: [],
  });

  const resetAll = resetAllScoutingDatabaseFilters(filters);
  expect(resetAll).toMatchObject({
    query: "",
    league: "all",
    source: "fsdb",
    fsdbGenderSegment: "women",
    offset: 0,
  });
});
