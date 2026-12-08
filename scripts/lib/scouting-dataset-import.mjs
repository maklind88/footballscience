import crypto from "node:crypto";
import fs from "node:fs/promises";
import vm from "node:vm";

const REQUIRED_RECORD_COLUMNS = Object.freeze([
  "id",
  "player",
  "team",
  "league",
  "season",
  "position",
  "minutes",
  "metrics",
]);

const DEFAULT_CHUNK_SIZE = 120;

function normalizeText(value = "", maxLength = 240) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function storageObjectPath(bucket, path) {
  return `${encodeURIComponent(bucket)}/${String(path || "")
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/")}`;
}

function serviceHeaders(serviceRoleKey) {
  const headers = { apikey: serviceRoleKey };
  if (!/^sb_(publishable|secret)_/i.test(serviceRoleKey)) {
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }
  return headers;
}

function recordObject(record, columns) {
  return Object.fromEntries(columns.map((column, index) => [column, record[index]]));
}

function metricObject(values, metrics) {
  return Object.fromEntries(
    metrics
      .map((metric, index) => [metric.id, values[index]])
      .filter(([, value]) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)))
  );
}

export async function sha256File(filePath) {
  const bytes = await fs.readFile(filePath);
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export async function loadBundledScoutingDatabase(filePath) {
  const source = await fs.readFile(filePath, "utf8");
  const windowRef = {};
  vm.runInNewContext(source, { window: windowRef }, { filename: filePath, timeout: 10_000 });
  const database = windowRef.__footballScienceBundledScoutingDatabase;
  if (!database || typeof database !== "object" || Array.isArray(database)) {
    throw new Error("The generated scouting database did not register a valid payload.");
  }
  return database;
}

export function validateBundledScoutingDatabase(database = {}) {
  const columns = Array.isArray(database.recordColumns) ? database.recordColumns : [];
  const metrics = Array.isArray(database.metrics) ? database.metrics : [];
  const records = Array.isArray(database.records) ? database.records : [];
  const missingColumns = REQUIRED_RECORD_COLUMNS.filter((column) => !columns.includes(column));
  if (missingColumns.length) {
    throw new Error(`Scouting dataset is missing required columns: ${missingColumns.join(", ")}.`);
  }
  if (!records.length || !metrics.length) {
    throw new Error("Scouting dataset must contain player rows and metrics.");
  }
  const invalidMetrics = metrics.filter((metric) => !normalizeText(metric?.id, 120) || !normalizeText(metric?.label, 160));
  if (invalidMetrics.length) {
    throw new Error("Scouting dataset contains metrics without stable ids or labels.");
  }

  const idIndex = columns.indexOf("id");
  const playerIndex = columns.indexOf("player");
  const leagueIndex = columns.indexOf("league");
  const seasonIndex = columns.indexOf("season");
  const metricsIndex = columns.indexOf("metrics");
  const ids = new Set();
  let duplicateIds = 0;
  let missingCore = 0;
  let metricLengthMismatches = 0;
  for (const record of records) {
    if (!Array.isArray(record)) {
      throw new Error("Scouting dataset contains a non-columnar player row.");
    }
    const id = normalizeText(record[idIndex], 180);
    if (!id || ids.has(id)) duplicateIds += 1;
    if (id) ids.add(id);
    if (!normalizeText(record[playerIndex], 180) || !normalizeText(record[leagueIndex], 180) || !normalizeText(record[seasonIndex], 80)) {
      missingCore += 1;
    }
    if (!Array.isArray(record[metricsIndex]) || record[metricsIndex].length !== metrics.length) {
      metricLengthMismatches += 1;
    }
  }
  if (duplicateIds || missingCore || metricLengthMismatches) {
    throw new Error(
      `Scouting dataset validation failed: ${duplicateIds} duplicate ids, ${missingCore} incomplete rows, ${metricLengthMismatches} metric-width mismatches.`
    );
  }
  return {
    ok: true,
    rowCount: records.length,
    metricCount: metrics.length,
    version: normalizeText(database.version, 160),
  };
}

export function buildServerScoutingDatabase(database = {}, metadata = {}) {
  const validation = validateBundledScoutingDatabase(database);
  const columns = database.recordColumns;
  const metrics = database.metrics.map((metric, index) => ({
    id: normalizeText(metric.id || metric.key || `metric-${index + 1}`, 120),
    label: normalizeText(metric.label || metric.id, 160),
    category: normalizeText(metric.group || metric.category, 80) || "performance",
    direction: normalizeText(metric.direction, 20).toLowerCase() === "lower" ? "lower" : "higher",
    sourceColumn: normalizeText(metric.sourceColumn || metric.label, 240) || null,
    displayOrder: index,
  }));
  const records = database.records.map((record) => {
    const decoded = recordObject(record, columns);
    return {
      ...decoded,
      metrics: metricObject(decoded.metrics, metrics),
      sourceSystem: "scouting-excel",
      sourceRecordId: normalizeText(decoded.id, 180),
      sourceTrace: {
        sourceSystem: "scouting-excel",
        sourceFileName: normalizeText(metadata.sourceFileName, 240),
        sourceArtifactChecksum: normalizeText(metadata.sourceChecksumSha256, 64),
        generatedDatasetVersion: validation.version,
      },
    };
  });
  return {
    source: "generated-scouting-dataset",
    fileName: normalizeText(metadata.sourceFileName, 240) || "scouting-dataset.xlsx",
    sheets: (Array.isArray(database.sheets) ? database.sheets : []).map((sheet) => normalizeText(sheet?.name || sheet, 160)).filter(Boolean),
    version: validation.version,
    metrics,
    records,
  };
}

export async function uploadScoutingSourceArtifact({ artifact, bytes, config, fetchImpl = fetch }) {
  const bucket = normalizeText(artifact?.storage_bucket || artifact?.storageBucket, 180);
  const path = normalizeText(artifact?.storage_path || artifact?.storagePath, 900);
  if (!bucket || !path || !config?.url || !config?.serviceRoleKey) {
    throw new Error("Scouting source storage configuration is incomplete.");
  }
  const response = await fetchImpl(`${config.url}/storage/v1/object/${storageObjectPath(bucket, path)}`, {
    method: "POST",
    headers: {
      ...serviceHeaders(config.serviceRoleKey),
      "Cache-Control": "private, no-store",
      "Content-Type": artifact.media_type || "application/octet-stream",
      "x-upsert": "false",
    },
    body: bytes,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.message || payload.error || `Scouting source upload failed (${response.status}).`);
  }
}

export async function importScoutingDataset(options = {}) {
  const {
    actor,
    database,
    sourceFile,
    sourceBytes,
    sourceChecksumSha256,
    service,
    storageConfig,
    publish = false,
    chunkSize = DEFAULT_CHUNK_SIZE,
    fetchImpl = fetch,
    onProgress = () => {},
  } = options;
  if (!actor?.id || actor.role !== "admin") throw new Error("A Platform Admin actor is required for Scouting imports.");
  if (!database?.records?.length || !database?.metrics?.length) throw new Error("A validated Scouting dataset is required.");
  if (!sourceFile || !sourceBytes?.length || !/^[a-f0-9]{64}$/.test(sourceChecksumSha256 || "")) {
    throw new Error("The immutable source file and checksum are required.");
  }
  const boundedChunkSize = Math.max(1, Math.min(160, Math.floor(Number(chunkSize) || DEFAULT_CHUNK_SIZE)));
  const artifactIntent = await service.createSourceArtifact({
    fileName: sourceFile,
    mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    byteSize: sourceBytes.length,
    checksumSha256: sourceChecksumSha256,
  }, actor);
  if (!artifactIntent?.ok) throw new Error(artifactIntent?.reason || "Scouting source artifact could not be created.");
  if (artifactIntent.uploadRequired !== false) {
    await uploadScoutingSourceArtifact({ artifact: artifactIntent.artifact, bytes: sourceBytes, config: storageConfig, fetchImpl });
  }
  const verified = await service.verifySourceArtifact({ artifactId: artifactIntent.artifact.id }, actor);
  if (!verified?.ok) throw new Error(verified?.reason || "Scouting source artifact verification failed.");

  const dataHash = crypto.createHash("sha256").update(JSON.stringify({
    sourceChecksumSha256,
    version: database.version,
    rowCount: database.records.length,
    metricCount: database.metrics.length,
  })).digest("hex");
  const started = await service.startDatasetImport({
    sourceArtifactId: artifactIntent.artifact.id,
    dataHash,
    versionLabel: database.version || sourceFile,
    sourceFileName: sourceFile,
    sheetName: database.sheets.join(", "),
    rowCount: database.records.length,
    metricCount: database.metrics.length,
    metadata: { sourceChecksumSha256, generatedDatasetVersion: database.version },
  }, actor);
  if (!started?.ok) throw new Error(started?.reason || "Scouting dataset version could not be created.");
  const version = started.datasetVersion || {};
  if (version.status === "active") {
    return { ok: true, alreadyActive: true, published: true, datasetVersionId: version.id };
  }
  if (!["staged", "blocked", "validating", "validated"].includes(version.status)) {
    throw new Error(`Scouting dataset version cannot continue from status ${version.status || "unknown"}.`);
  }
  if (["staged", "blocked"].includes(version.status)) {
    const chunks = [];
    for (let index = 0; index < database.records.length; index += boundedChunkSize) {
      chunks.push(database.records.slice(index, index + boundedChunkSize));
    }
    for (let index = 0; index < chunks.length; index += 1) {
      const staged = await service.stageDatasetChunk({
        datasetVersionId: version.id,
        chunkIndex: index,
        chunkCount: chunks.length,
        metrics: index === 0 ? database.metrics : [],
        records: chunks[index],
      }, actor);
      if (!staged?.ok) throw new Error(staged?.reason || `Scouting dataset staging failed at chunk ${index + 1}.`);
      onProgress({ phase: "staging", completed: index + 1, total: chunks.length });
    }
  }
  const validated = version.status === "validated"
    ? {
        ok: true,
        reused: true,
        validation: {
          ...(version.validation_summary || {}),
          status: "validated",
        },
        checks: [],
      }
    : await service.validateDatasetImport({ datasetVersionId: version.id }, actor);
  if (!validated?.ok || validated.validation?.status !== "validated") {
    const blockers = (validated?.checks || []).filter((check) => check.severity === "blocker" && check.status === "failed");
    throw new Error(blockers.map((check) => check.message).filter(Boolean).join(" ") || validated?.reason || "Scouting dataset validation failed.");
  }
  if (typeof service.prepareDatasetBenchmark === "function") {
    const metricIds = [...new Set(["minutes", "matches", "age", ...database.metrics.map((metric) => metric.id)])];
    for (let offset = 0; offset < metricIds.length; offset += 8) {
      const prepared = await service.prepareDatasetBenchmark({ datasetVersionId: version.id, metricIds: metricIds.slice(offset, offset + 8) }, actor);
      if (!prepared?.ok) throw new Error(prepared?.reason || "Scouting benchmark preparation failed.");
    }
  }
  if (!publish) {
    return { ok: true, published: false, status: "validated", datasetVersionId: version.id, validation: validated.validation };
  }
  const published = await service.publishDatasetImport({ datasetVersionId: version.id }, actor);
  if (!published?.ok || published.status !== "active") {
    throw new Error(published?.reason || "Scouting dataset publication failed.");
  }
  return { ok: true, published: true, status: "active", datasetVersionId: version.id, validation: validated.validation, result: published };
}
