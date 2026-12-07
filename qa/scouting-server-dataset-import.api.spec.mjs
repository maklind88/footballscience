import { expect, test } from "@playwright/test";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  buildServerScoutingDatabase,
  importScoutingDataset,
  loadBundledScoutingDatabase,
  validateBundledScoutingDatabase,
} from "../scripts/lib/scouting-dataset-import.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const scoutingDatabase = require("../api/_lib/scouting-database.js")._private;

test("generated Scouting data is complete and decodes metrics for server storage", async () => {
  const bundled = await loadBundledScoutingDatabase(path.join(projectRoot, "scouting-import-data.js"));
  expect(validateBundledScoutingDatabase(bundled)).toMatchObject({
    ok: true,
    rowCount: 24_351,
    metricCount: 100,
    version: "scouting-player-database-v1-24351-100",
  });
  const database = buildServerScoutingDatabase(bundled, {
    sourceFileName: "Womens Football (Stats).xlsx",
    sourceChecksumSha256: "a".repeat(64),
  });
  expect(database.records).toHaveLength(24_351);
  expect(database.records[0]).toMatchObject({
    sourceSystem: "scouting-excel",
    sourceRecordId: bundled.records[0][0],
  });
  expect(Object.keys(database.records[0].metrics)).toHaveLength(95);
  expect(database.records[0].metrics[database.metrics[0].id]).toBe(26);
  const metricKeyPattern = /^[a-z0-9][a-z0-9_:-]*[a-z0-9]$/;
  const normalizedMetrics = database.metrics.map(scoutingDatabase.normalizeImportMetric);
  expect(normalizedMetrics.map((metric) => metric.metric_key)).toEqual(expect.arrayContaining(["xg", "xa"]));
  expect(normalizedMetrics.every((metric) => metric.metric_key.length >= 2 && metric.metric_key.length <= 120 && metricKeyPattern.test(metric.metric_key))).toBe(true);
  const normalizedRows = database.records.map((record) => ({
    player: scoutingDatabase.normalizeImportPlayer(record),
    season: scoutingDatabase.normalizeImportSeasonRecord(
      record,
      "00000000-0000-4000-8000-000000000000",
      "00000000-0000-4000-8000-000000000001"
    ),
  }));
  expect(normalizedRows.every(({ player, season }) => player && season)).toBe(true);
});

test("server importer stages bounded chunks and never publishes without explicit opt-in", async () => {
  const calls = [];
  const service = {
    createSourceArtifact: async () => ({
      ok: true,
      uploadRequired: false,
      artifact: { id: "artifact-1", storage_bucket: "imports", storage_path: "source.xlsx" },
    }),
    verifySourceArtifact: async () => ({ ok: true }),
    startDatasetImport: async () => ({
      ok: true,
      datasetVersion: { id: "version-1", status: "staged" },
    }),
    stageDatasetChunk: async (body) => {
      calls.push({ action: "stage", body });
      return { ok: true };
    },
    validateDatasetImport: async () => ({
      ok: true,
      validation: { status: "validated", rowCount: 3, metricCount: 1 },
      checks: [],
    }),
    publishDatasetImport: async (body) => {
      calls.push({ action: "publish", body });
      return { ok: true, status: "active" };
    },
  };
  const options = {
    actor: { id: "11111111-1111-4111-8111-111111111111", role: "admin" },
    database: {
      version: "test-v1",
      sheets: ["Players"],
      metrics: [{ id: "minutes", label: "Minutes" }],
      records: [{ id: "1" }, { id: "2" }, { id: "3" }],
    },
    sourceFile: "players.xlsx",
    sourceBytes: Buffer.from("source"),
    sourceChecksumSha256: "b".repeat(64),
    service,
    storageConfig: {},
    chunkSize: 2,
  };

  await expect(importScoutingDataset(options)).resolves.toMatchObject({
    ok: true,
    published: false,
    status: "validated",
  });
  expect(calls.filter((call) => call.action === "stage").map((call) => call.body.records.length)).toEqual([2, 1]);
  expect(calls.some((call) => call.action === "publish")).toBe(false);

  calls.length = 0;
  await expect(importScoutingDataset({ ...options, publish: true })).resolves.toMatchObject({
    ok: true,
    published: true,
    status: "active",
  });
  expect(calls.filter((call) => call.action === "publish")).toHaveLength(1);
});

test("server importer fails closed before publication when validation has blockers", async () => {
  let published = false;
  const service = {
    createSourceArtifact: async () => ({ ok: true, uploadRequired: false, artifact: { id: "artifact-1" } }),
    verifySourceArtifact: async () => ({ ok: true }),
    startDatasetImport: async () => ({ ok: true, datasetVersion: { id: "version-1", status: "staged" } }),
    stageDatasetChunk: async () => ({ ok: true }),
    validateDatasetImport: async () => ({
      ok: true,
      validation: { status: "blocked" },
      checks: [{ severity: "blocker", status: "failed", message: "Season coverage dropped." }],
    }),
    publishDatasetImport: async () => {
      published = true;
      return { ok: true, status: "active" };
    },
  };
  await expect(importScoutingDataset({
    actor: { id: "11111111-1111-4111-8111-111111111111", role: "admin" },
    database: { version: "test-v1", sheets: [], metrics: [{ id: "m" }], records: [{ id: "1" }] },
    sourceFile: "players.xlsx",
    sourceBytes: Buffer.from("source"),
    sourceChecksumSha256: "c".repeat(64),
    service,
    storageConfig: {},
    publish: true,
  })).rejects.toThrow("Season coverage dropped.");
  expect(published).toBe(false);
});

test("server importer reuses immutable validation evidence before publication", async () => {
  let validationCalls = 0;
  let publishCalls = 0;
  const service = {
    createSourceArtifact: async () => ({
      ok: true,
      artifact: { id: "artifact-1", storage_bucket: "imports", storage_path: "source.xlsx", status: "verified" },
      uploadRequired: false,
    }),
    verifySourceArtifact: async () => ({ ok: true }),
    startDatasetImport: async () => ({
      ok: true,
      datasetVersion: {
        id: "version-validated",
        status: "validated",
        validation_summary: { rowCount: 1, metricCount: 1, blockerCount: 0 },
      },
    }),
    validateDatasetImport: async () => {
      validationCalls += 1;
      return { ok: true, validation: { status: "validated" } };
    },
    publishDatasetImport: async () => {
      publishCalls += 1;
      return { ok: true, status: "active" };
    },
  };

  const result = await importScoutingDataset({
    actor: { id: "00000000-0000-4000-8000-000000000001", role: "admin" },
    database: { version: "v1", sheets: ["Data"], metrics: [{ id: "xg" }], records: [["record-1"]] },
    sourceFile: "source.xlsx",
    sourceBytes: Buffer.from("source"),
    sourceChecksumSha256: "a".repeat(64),
    service,
    storageConfig: {},
    publish: true,
  });

  expect(result).toMatchObject({ ok: true, published: true, status: "active" });
  expect(validationCalls).toBe(0);
  expect(publishCalls).toBe(1);
});

