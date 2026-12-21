import {
  MAX_TRACKING_BENCHMARK_SUITE_BYTES, normalizeBenchmarkFingerprint, normalizeBenchmarkFrame,
  normalizeBenchmarkRange, normalizeBenchmarkTracks, benchmarkBoundedString,
  TRACKING_BENCHMARK_SCHEMA_VERSION, assertBenchmarkEnvelope, MAX_TRACKING_BENCHMARK_CASE_BYTES,
  benchmarkSerializedBytes,
} from "./trackingBenchmarkContract.js";
import {
  providerIdentity, safeTrack, executionPerformance, exactKeys, invalid, executionProfile,
} from "./trackingProviderEvidence.js";

export { TRACKING_PROVIDER_CONTRACT_PROTOCOL, TrackingProviderRunError } from "./trackingProviderEvidence.js";

export const TRACKING_PROVIDER_RUN_PROTOCOL = "football-science-tracking-provider-run-v1";

export const TRACKING_PROVIDER_RUN_SUITE_PROTOCOL = "football-science-tracking-provider-run-suite-v1";

export const MAX_TRACKING_PROVIDER_RUNS_PER_ITEM = 32;

export const MAX_TRACKING_PROVIDER_RUNS_PER_WORKSPACE = 128;

export const MAX_TRACKING_PROVIDER_RUN_WORKSPACE_BYTES = 2 * MAX_TRACKING_BENCHMARK_SUITE_BYTES;

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

function normalizedRun(value = {}, options = {}) {
  const provider = providerIdentity(value.provider);
  const sourceFingerprint = normalizeBenchmarkFingerprint(value.sourceFingerprint);
  const angleId = String(value.angleId || "").trim().slice(0, 160);
  const frame = normalizeBenchmarkFrame(value.frame);
  const range = normalizeBenchmarkRange(value.range);
  const source = { sourceFingerprint, angleId };
  const rawTracks = Array.isArray(value.tracks) ? value.tracks : [];
  const tracks = normalizeBenchmarkTracks(
    rawTracks.map((track) => safeTrack(track, provider, source, range, options)),
    range,
    "provider prediction tracks",
    true,
  ).map((track) => safeTrack(track, provider, source, range));
  const performance = executionPerformance(value.performance, options);
  const createdAt = new Date(options.now?.() ?? value.createdAt ?? Date.now()).toISOString();
  const runId = benchmarkBoundedString(
    options.id || value.id || `run-${provider.providerId}-${sourceFingerprint.slice(0, 12)}-${range.startMs}`,
    "tracking provider run id",
    160,
  );
  return {
    version: TRACKING_BENCHMARK_SCHEMA_VERSION,
    protocol: TRACKING_PROVIDER_RUN_PROTOCOL,
    id: runId,
    benchmarkType: provider.stage === "segmentation" ? "selected-object" : "multi-object",
    provider,
    sourceFingerprint,
    sourceEvidence: {
      algorithm: "sha256",
      kind: "exact-local-file-bytes",
      angleId,
    },
    frame,
    range: { startMs: range.startMs, endMs: range.endMs },
    prediction: { tracks },
    performance,
    createdAt,
  };
}

export function createTrackingProviderRunArtifact(value = {}, options = {}) {
  const artifact = normalizedRun(value, {
    ...options,
    requireProviderIdentity: true,
    requireExecutionProfile: true,
  });
  assertBenchmarkEnvelope(artifact, {
    label: "Tracking provider run",
    maxBytes: MAX_TRACKING_BENCHMARK_CASE_BYTES,
  });
  return deepFreeze(artifact);
}

export function validateTrackingProviderRunArtifact(value = {}) {
  exactKeys(value, [
    "version", "protocol", "id", "benchmarkType", "provider", "sourceFingerprint",
    "sourceEvidence", "frame", "range", "prediction", "performance", "createdAt",
  ], "Tracking provider run");
  if (Number(value.version) !== TRACKING_BENCHMARK_SCHEMA_VERSION
    || value.protocol !== TRACKING_PROVIDER_RUN_PROTOCOL
    || !["selected-object", "multi-object"].includes(value.benchmarkType)
    || value.sourceEvidence?.algorithm !== "sha256"
    || value.sourceEvidence?.kind !== "exact-local-file-bytes"
    || !Number.isFinite(Date.parse(value.createdAt))) {
    invalid("Tracking provider run protocol is invalid.");
  }
  exactKeys(value.sourceEvidence, ["algorithm", "kind", "angleId"], "Tracking provider source evidence");
  exactKeys(value.prediction, ["tracks"], "Tracking provider prediction");
  exactKeys(value.performance, [
    "processingMs", "device", "runtimeMode", "cpuThreads", "sampleFps",
    "modelResident", "workerReused", "executionProfileComplete",
  ], "Tracking provider performance");
  const normalized = normalizedRun({
    ...value,
    angleId: value.sourceEvidence.angleId,
    tracks: value.prediction.tracks,
  }, { id: value.id, now: () => value.createdAt });
  if (normalized.benchmarkType !== value.benchmarkType) invalid("Tracking provider run type does not match its stage.");
  assertBenchmarkEnvelope(normalized, {
    label: "Tracking provider run",
    maxBytes: MAX_TRACKING_BENCHMARK_CASE_BYTES,
  });
  return deepFreeze(normalized);
}

export function trackingProviderRunArtifactJson(value = {}) {
  return `${JSON.stringify(validateTrackingProviderRunArtifact(value), null, 2)}\n`;
}

function sameProvider(first = {}, second = {}) {
  return JSON.stringify(providerIdentity(first)) === JSON.stringify(providerIdentity(second));
}

function runSuiteSummary(runs = []) {
  return {
    runCount: runs.length,
    sourceCount: new Set(runs.map((run) => run.sourceFingerprint)).size,
    rangeCount: new Set(runs.map((run) => [
      run.sourceFingerprint,
      run.sourceEvidence.angleId || "primary",
      run.range.startMs,
      run.range.endMs,
    ].join(":"))).size,
    predictionTrackCount: runs.reduce((total, run) => total + run.prediction.tracks.length, 0),
    processingMs: runs.reduce((total, run) => total + run.performance.processingMs, 0),
    workerReusedRunCount: runs.filter((run) => run.performance.workerReused).length,
  };
}

function normalizedRunSuite(value = {}, options = {}) {
  const rawRuns = Array.isArray(value.runs) ? value.runs : [];
  if (!rawRuns.length || rawRuns.length > 500) invalid("Provider run suite must contain 1-500 runs.");
  const runs = rawRuns.map(validateTrackingProviderRunArtifact).sort((first, second) => (
    first.sourceFingerprint.localeCompare(second.sourceFingerprint)
    || first.range.startMs - second.range.startMs
    || first.range.endMs - second.range.endMs
    || first.id.localeCompare(second.id)
  ));
  const ids = new Set();
  for (const run of runs) {
    if (ids.has(run.id)) invalid("Provider run ids must be unique.");
    ids.add(run.id);
    if (!sameProvider(run.provider, runs[0].provider)) invalid("One provider run suite must use one exact provider build.");
    if (options.requireExecutionProfile && run.performance.executionProfileComplete !== true) {
      invalid(
        "Provider run suite contains an incomplete execution profile.",
        "TRACKING_PROVIDER_RUN_PROFILE_MISSING",
      );
    }
  }
  const profiles = [...new Set(runs.map((run) => JSON.stringify(executionProfile(run.performance))))];
  if (profiles.length !== 1) {
    invalid(
      "One provider run suite must use one exact execution profile.",
      "TRACKING_PROVIDER_RUN_PROFILE_MIXED",
    );
  }
  const createdAt = new Date(options.now?.() ?? value.createdAt ?? Date.now()).toISOString();
  return {
    version: TRACKING_BENCHMARK_SCHEMA_VERSION,
    protocol: TRACKING_PROVIDER_RUN_SUITE_PROTOCOL,
    id: benchmarkBoundedString(options.id || value.id || "fs-player-provider-runs", "provider run suite id", 160),
    provider: { ...runs[0].provider, capabilities: [...runs[0].provider.capabilities] },
    executionProfile: executionProfile(runs[0].performance),
    createdAt,
    summary: runSuiteSummary(runs),
    runs,
  };
}

export function createTrackingProviderRunSuiteArtifact(value = {}, options = {}) {
  const artifact = normalizedRunSuite(value, { ...options, requireExecutionProfile: true });
  assertBenchmarkEnvelope(artifact, {
    label: "Tracking provider run suite",
    maxBytes: MAX_TRACKING_BENCHMARK_SUITE_BYTES,
  });
  return deepFreeze(artifact);
}

export function validateTrackingProviderRunSuiteArtifact(value = {}) {
  exactKeys(value, [
    "version", "protocol", "id", "provider", "executionProfile", "createdAt", "summary", "runs",
  ], "Provider run suite");
  exactKeys(value.executionProfile, [
    "device", "runtimeMode", "cpuThreads", "sampleFps", "modelResident",
  ], "Provider run suite execution profile");
  exactKeys(value.summary, [
    "runCount", "sourceCount", "rangeCount", "predictionTrackCount", "processingMs",
    "workerReusedRunCount",
  ], "Provider run suite summary");
  if (Number(value.version) !== TRACKING_BENCHMARK_SCHEMA_VERSION
    || value.protocol !== TRACKING_PROVIDER_RUN_SUITE_PROTOCOL
    || !Number.isFinite(Date.parse(value.createdAt))) {
    invalid("Provider run suite protocol is invalid.");
  }
  const normalized = normalizedRunSuite(value, {
    id: value.id,
    now: () => value.createdAt,
    requireExecutionProfile: true,
  });
  if (!sameProvider(value.provider, normalized.provider)
    || JSON.stringify(executionProfile(value.executionProfile)) !== JSON.stringify(normalized.executionProfile)
    || Object.keys(normalized.summary).some((key) => Number(value.summary[key]) !== normalized.summary[key])) {
    invalid("Provider run suite summary does not match its runs.", "TRACKING_PROVIDER_RUN_SUITE_MISMATCH");
  }
  assertBenchmarkEnvelope(normalized, {
    label: "Tracking provider run suite",
    maxBytes: MAX_TRACKING_BENCHMARK_SUITE_BYTES,
  });
  return deepFreeze(normalized);
}

export function trackingProviderRunSuiteArtifactJson(value = {}) {
  return `${JSON.stringify(validateTrackingProviderRunSuiteArtifact(value), null, 2)}\n`;
}

export function trackingProviderRunWorkspaceEntry(value = {}) {
  return {
    byItemId: value.byItemId && typeof value.byItemId === "object" && !Array.isArray(value.byItemId)
      ? value.byItemId
      : {},
    downloadedAt: String(value.downloadedAt || ""),
    error: String(value.error || ""),
  };
}

export function trackingProviderRunsForItem(value = {}, itemId = "") {
  const workspace = trackingProviderRunWorkspaceEntry(value);
  const runs = workspace.byItemId[String(itemId || "")];
  return Array.isArray(runs) ? runs.map(validateTrackingProviderRunArtifact) : [];
}

export function trackingProviderRunsForProvider(value = {}, providerValue = {}) {
  const providerId = providerValue.providerId || providerValue.id;
  if (!providerId) return [];
  const provider = providerIdentity({
    providerId,
    providerVersion: providerValue.providerVersion || providerValue.version,
    protocol: providerValue.protocol,
    stage: providerValue.stage,
    capabilities: providerValue.capabilities,
    executionFingerprintSha256: providerValue.executionFingerprintSha256,
  });
  const workspace = trackingProviderRunWorkspaceEntry(value);
  return Object.values(workspace.byItemId).flatMap((entries) => (
    Array.isArray(entries) ? entries.map(validateTrackingProviderRunArtifact) : []
  )).filter((run) => sameProvider(run.provider, provider));
}

export function addTrackingProviderRun(value = {}, itemId = "", runValue = {}) {
  const workspace = trackingProviderRunWorkspaceEntry(value);
  const key = benchmarkBoundedString(itemId, "tracking item id", 160);
  const run = validateTrackingProviderRunArtifact(runValue);
  const existing = trackingProviderRunsForItem(workspace, key).filter((entry) => entry.id !== run.id);
  if (existing.length >= MAX_TRACKING_PROVIDER_RUNS_PER_ITEM) {
    invalid(
      `One benchmark item cannot retain more than ${MAX_TRACKING_PROVIDER_RUNS_PER_ITEM} raw provider runs.`,
      "TRACKING_PROVIDER_RUN_LIMIT",
    );
  }
  const byItemId = {
    ...workspace.byItemId,
    [key]: [...existing, run],
  };
  const allRuns = Object.values(byItemId).flatMap((entries) => (Array.isArray(entries) ? entries : []));
  if (allRuns.length > MAX_TRACKING_PROVIDER_RUNS_PER_WORKSPACE
    || benchmarkSerializedBytes(byItemId, "Provider run workspace") > MAX_TRACKING_PROVIDER_RUN_WORKSPACE_BYTES) {
    invalid(
      "The local provider-run workspace is full. Export evidence before tracking more benchmark runs.",
      "TRACKING_PROVIDER_RUN_WORKSPACE_LIMIT",
    );
  }
  return {
    byItemId,
    downloadedAt: "",
    error: "",
  };
}
