import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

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
