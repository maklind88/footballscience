import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  return Object.fromEntries(argv.map((argument) => {
    const [key, ...parts] = argument.replace(/^--/, "").split("=");
    return [key, parts.length ? parts.join("=") : true];
  }));
}

function projectRefFromUrl(value = "") {
  try {
    return new URL(value).hostname.split(".")[0] || "";
  } catch {
    return "";
  }
}

const args = parseArgs(process.argv.slice(2));
const expectedProjectRef = String(args["expected-project-ref"] || "").trim();
const actualProjectRef = String(process.env.SUPABASE_PROJECT_REF || projectRefFromUrl(process.env.SUPABASE_URL)).trim();
if (!expectedProjectRef || expectedProjectRef !== actualProjectRef) {
  throw new Error("Scouting server verification requires an exact --expected-project-ref match.");
}

process.env.SCOUTING_STORAGE_MODE = "database";
const { handleScoutingDatabaseRequest } = require("../api/_lib/scouting-database.js");
const actor = { id: "00000000-0000-4000-8000-000000000001", role: "admin" };

async function get(url) {
  const startedAt = performance.now();
  let statusCode = 200;
  let body = "";
  const response = {
    setHeader() {},
    end(value = "") {
      body = String(value || "");
    },
    get statusCode() {
      return statusCode;
    },
    set statusCode(value) {
      statusCode = value;
    },
  };
  await handleScoutingDatabaseRequest({ method: "GET", url }, response, actor);
  const payload = body ? JSON.parse(body) : null;
  assert.equal(statusCode, 200, payload?.reason || `Scouting request failed with ${statusCode}.`);
  return { payload, durationMs: Math.round((performance.now() - startedAt) * 10) / 10 };
}

const status = await get("/api/scouting?action=status");
assert.equal(status.payload?.dataset?.readMode, "versioned");
assert.equal(status.payload?.dataset?.rowCount, 24_351);
assert.equal(status.payload?.dataset?.metricCount, 100);
assert.equal(status.payload?.dataset?.benchmarksReady, true);

const page = await get("/api/scouting?action=database&league=NWSL&season=2026&limit=20&includeMetrics=1&includeTotal=1&includeBenchmarks=0");
assert.equal(page.payload?.source, "api");
assert.equal(page.payload?.records?.length, 20);
assert.equal(page.payload?.page?.total, 356);
assert.equal(page.payload?.metrics?.length, 100);

const search = await get("/api/scouting?action=search&query=Sheridan&season=2026&limit=20&includeTotal=1");
assert.ok(search.payload?.records?.some((record) => String(record?.[1] || "").includes("Sheridan")));

const metricFilter = await get("/api/scouting?action=database&league=NWSL&season=2026&metricIds=xg&metricMin=75&limit=20&includeTotal=1&includeBenchmarks=0");
assert.equal(metricFilter.payload?.records?.length, 20);
assert.ok(metricFilter.payload?.page?.total > 20);

const recordId = search.payload.records[0][0];
const profile = await get(`/api/scouting?action=profile&recordId=${encodeURIComponent(recordId)}`);
assert.equal(profile.payload?.ok, true);
assert.ok(profile.payload?.seasons?.length >= 1);
const benchmarks = profile.payload.record?.[20]?.versionedBenchmarks;
assert.ok(Object.keys(benchmarks || {}).length > 0);
assert.deepEqual(benchmarks, search.payload.records[0]?.[20]?.versionedBenchmarks);
const averageMinutes = profile.payload.record?.[20]?.versionedAverageBenchmarks?.minutes;
assert.ok(averageMinutes?.p?.[0] > 0);
assert.equal(averageMinutes.ls, undefined);

const secondPage = await get("/api/scouting?action=database&league=NWSL&season=2026&limit=20&offset=20&includeTotal=0&includeBenchmarks=0");
assert.equal(secondPage.payload.page.nextOffset, 40);
assert.equal(secondPage.payload.page.hasMore, true);

console.log(JSON.stringify({
  ok: true,
  projectRef: actualProjectRef,
  readMode: status.payload.dataset.readMode,
  rowCount: status.payload.dataset.rowCount,
  metricCount: status.payload.dataset.metricCount,
  nwsl2026Total: page.payload.page.total,
  metricFilterTotal: metricFilter.payload.page.total,
  timingsMs: {
    status: status.durationMs,
    page: page.durationMs,
    search: search.durationMs,
    metricFilter: metricFilter.durationMs,
    profile: profile.durationMs,
  },
  responseBytes: {
    page: Buffer.byteLength(JSON.stringify(page.payload)),
    search: Buffer.byteLength(JSON.stringify(search.payload)),
    metricFilter: Buffer.byteLength(JSON.stringify(metricFilter.payload)),
    profile: Buffer.byteLength(JSON.stringify(profile.payload)),
  },
}, null, 2));
