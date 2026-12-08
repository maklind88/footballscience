import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { readScoutingVersionedBenchmark } from "../src/modules/scouting/scouting-versioned-benchmarks.mjs";

const require = createRequire(import.meta.url);
const { _private } = require("../api/_lib/scouting-database.js");
const databaseSource = readFileSync(new URL("../api/_lib/scouting-database.js", import.meta.url), "utf8");

test("active dataset versions select immutable paginated read views", () => {
  expect(_private.getScoutingReadTables({ id: "dataset-v2" })).toMatchObject({
    records: "scouting_active_dataset_records",
    metrics: "scouting_active_dataset_metrics",
    mode: "versioned",
    activeDatasetVersion: { id: "dataset-v2" },
  });
});

test("server reads retain the canonical fallback before activation", () => {
  expect(_private.getScoutingReadTables(null)).toEqual({
    records: "scouting_player_seasons",
    metrics: "scouting_metrics",
    mode: "legacy-server",
    activeDatasetVersion: null,
  });
});

test("versioned season rows produce complete player summaries without legacy copies", () => {
  const player = _private.stageSeasonRowToPlayer({
    canonical_name: "Kailen Sheridan",
    sort_name: "kailen sheridan",
    player_identity_key: "statsbomb:k-sheridan",
    source_system: "statsbomb",
    source_player_id: "k-sheridan",
    source_aliases: ["K. Sheridan"],
    birth_country: "Canada",
    passport_country: "Canada",
    height_cm: 175,
    player_metadata: { imageUrl: "https://example.test/kailen.jpg" },
  });

  expect(player).toMatchObject({
    id: "statsbomb:k-sheridan",
    canonical_name: "Kailen Sheridan",
    source_system: "statsbomb",
    source_aliases: ["K. Sheridan"],
    height_cm: 175,
    status: "active",
    metadata: { imageUrl: "https://example.test/kailen.jpg" },
  });
});

test("profile identity lookup uses a valid grouped PostgREST OR filter", () => {
  expect(databaseSource).toContain('or: `(record_key.eq.${recordKey},source_record_id.eq.${recordKey})`');
});

test("an uncounted full second page keeps Next enabled using the raw row offset", () => {
  expect(_private.buildScoutingDatabasePage({ limit: 20, offset: 20, rowCount: 20, returned: 18, total: null })).toEqual({
    limit: 20, offset: 20, returned: 18, total: null, nextOffset: 40, hasMore: true,
  });
  expect(_private.buildScoutingDatabasePage({ limit: 20, offset: 40, rowCount: 8, returned: 8, total: null })).toMatchObject({
    total: null, nextOffset: null, hasMore: false,
  });
});

test("Scout country membership uses array overlap before pagination and combines with other filters", () => {
  const params = new URLSearchParams({ limit: "20", offset: "20" });
  _private.addSeasonFilters(params, { countryTokens: ["mexico", "mx"], season: "2026", position: "CF" });
  expect(Object.fromEntries(params)).toMatchObject({
    country_tokens: 'ov.{"mexico","mx"}',
    season_label: "eq.2026",
    position_text: "ilike.*CF*",
    limit: "20",
    offset: "20",
  });
});

test("versioned ranks use each cohort's own sample and never reuse ranks for a synthetic average", () => {
  const trace = { versionedBenchmarks: { xg: { p: [3515, 97], ls: [40, 84], l: [480, 92] } } };
  expect(readScoutingVersionedBenchmark(trace, "xg", "position")).toEqual({ sample: 3515, rank: 97 });
  expect(readScoutingVersionedBenchmark(trace, "xg", "league-season-position")).toEqual({ sample: 40, rank: 84 });
  expect(readScoutingVersionedBenchmark(trace, "xa", "position")).toEqual({ sample: 0, rank: null });
  expect(readScoutingVersionedBenchmark({ ...trace, spiderSeasonMode: "all-seasons-average" }, "xg", "position")).toEqual({ sample: 0, rank: null });
  const average = { ...trace, spiderSeasonMode: "all-seasons-average", versionedAverageBenchmarks: { xg: { p: [3515, 90] } } };
  expect(readScoutingVersionedBenchmark(average, "xg", "position")).toEqual({ sample: 3515, rank: 90 });
  expect(readScoutingVersionedBenchmark(average, "xg", "league-season-position")).toEqual({ sample: 0, rank: null });
  expect(readScoutingVersionedBenchmark({}, "xg", "position")).toBeNull();
});
