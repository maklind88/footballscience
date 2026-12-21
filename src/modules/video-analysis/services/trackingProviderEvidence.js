import { benchmarkBoundedString } from "./trackingBenchmarkContract.js";
import { normalizeObjectTrack, trackingPoints } from "../domain/tracking.model.js";

export const TRACKING_PROVIDER_CONTRACT_PROTOCOL = "football-science-tracking-stage-v1";

const stageCapabilities = Object.freeze({
  detection: new Set(["detect:person", "detect:player", "detect:ball", "detect:referee"]),
  segmentation: new Set(["segment:selected-object", "propagate:selected-object"]),
  association: new Set(["associate:multi-object"]),
  reidentification: new Set(["reidentify:player"]),
  classification: new Set(["classify:role", "classify:team", "classify:shirt-number"]),
});

const sha256Pattern = /^[a-f0-9]{64}$/i;

const detectionCapabilityByEntity = Object.freeze({
  person: "detect:person",
  player: "detect:player",
  ball: "detect:ball",
  referee: "detect:referee",
});

export class TrackingProviderRunError extends Error {
  constructor(message, code = "TRACKING_PROVIDER_RUN_INVALID", options = {}) {
    super(message, options);
    this.name = "TrackingProviderRunError";
    this.code = code;
  }
}

export function invalid(message, code, options) {
  throw new TrackingProviderRunError(message, code, options);
}

export function exactKeys(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(`${label} must be an object.`);
  const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unexpected.length) invalid(`${label} contains unsupported field ${unexpected[0]}.`);
}

function sha256(value, label) {
  const normalized = benchmarkBoundedString(value, label, 64).toLowerCase();
  if (!sha256Pattern.test(normalized)) invalid(`${label} must be a SHA-256 hash.`);
  return normalized;
}

function positiveDuration(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 24 * 60 * 60 * 1000) {
    invalid(`Invalid ${label}.`);
  }
  return Math.round(number);
}

function optionalBoundedString(value, label, maximum = 160) {
  const text = String(value || "").trim();
  if (text.length > maximum || /[\r\n]/.test(text)) invalid(`Invalid ${label}.`);
  return text;
}

export function executionPerformance(value = {}, options = {}) {
  const processingMs = positiveDuration(value.processingMs, "provider processing time");
  const device = optionalBoundedString(value.device, "tracking execution device", 80);
  const runtimeMode = optionalBoundedString(value.runtimeMode, "tracking runtime mode", 100);
  const cpuThreads = Number(value.cpuThreads);
  const sampleFps = Number(value.sampleFps);
  const hasCpuThreads = typeof value.cpuThreads === "number"
    && Number.isSafeInteger(cpuThreads)
    && cpuThreads >= 0
    && cpuThreads <= 256;
  const hasSampleFps = typeof value.sampleFps === "number"
    && Number.isFinite(sampleFps)
    && sampleFps > 0
    && sampleFps <= 240;
  const hasModelResident = typeof value.modelResident === "boolean";
  const hasWorkerReused = typeof value.workerReused === "boolean";
  const executionProfileComplete = Boolean(
    device
    && runtimeMode
    && hasCpuThreads
    && hasSampleFps
    && hasModelResident
    && hasWorkerReused,
  );
  if (options.requireExecutionProfile && !executionProfileComplete) {
    invalid(
      "Provider runs need a complete device and runtime execution profile.",
      "TRACKING_PROVIDER_RUN_PROFILE_MISSING",
    );
  }
  return {
    processingMs,
    device,
    runtimeMode,
    cpuThreads: hasCpuThreads ? cpuThreads : 0,
    sampleFps: hasSampleFps ? sampleFps : 0,
    modelResident: hasModelResident ? value.modelResident : false,
    workerReused: hasWorkerReused ? value.workerReused : false,
    executionProfileComplete,
  };
}

export function executionProfile(value = {}) {
  return {
    device: value.device,
    runtimeMode: value.runtimeMode,
    cpuThreads: value.cpuThreads,
    sampleFps: value.sampleFps,
    modelResident: value.modelResident,
  };
}

export function providerIdentity(value = {}) {
  exactKeys(value, [
    "providerId", "providerVersion", "protocol", "stage", "capabilities", "executionFingerprintSha256",
  ], "Tracking provider identity");
  const stage = benchmarkBoundedString(value.stage, "tracking provider stage", 40).toLowerCase();
  const protocol = benchmarkBoundedString(value.protocol, "tracking provider protocol", 100);
  const allowed = stageCapabilities[stage];
  if (!allowed) invalid("Tracking provider stage is unsupported.");
  if (protocol !== TRACKING_PROVIDER_CONTRACT_PROTOCOL) {
    invalid("Tracking provider contract protocol is unsupported.");
  }
  if (!Array.isArray(value.capabilities) || !value.capabilities.length) {
    invalid("Tracking provider capabilities are required.");
  }
  const capabilities = [...new Set(value.capabilities.map((capability) => (
    benchmarkBoundedString(capability, "tracking provider capability", 80)
  )))].sort();
  if (capabilities.some((capability) => !allowed.has(capability))) {
    invalid("Tracking provider capability does not belong to its stage.");
  }
  if (stage === "detection"
    && capabilities.includes("detect:person")
    && capabilities.some((capability) => ["detect:player", "detect:referee"].includes(capability))) {
    invalid("Generic person detection cannot also claim player or referee role detection.");
  }
  return {
    providerId: benchmarkBoundedString(value.providerId, "tracking provider id", 100),
    providerVersion: benchmarkBoundedString(value.providerVersion, "tracking provider version", 100),
    protocol,
    stage,
    capabilities,
    executionFingerprintSha256: sha256(
      value.executionFingerprintSha256,
      "tracking provider execution fingerprint",
    ),
  };
}

function rawTrackIsAutomatic(trackValue = {}) {
  const track = normalizeObjectTrack(trackValue);
  if (track.corrections.length || trackingPoints(track).some((point) => point.source !== "automatic")) {
    invalid(
      "Provider runs must be captured before analyst corrections.",
      "TRACKING_PROVIDER_RUN_CORRECTED",
    );
  }
  return track;
}

function safePoint(point = {}) {
  return {
    atMs: point.atMs,
    frameIndex: point.frameIndex,
    x: point.x,
    y: point.y,
    width: point.width,
    height: point.height,
    groundPoint: { x: point.groundPoint.x, y: point.groundPoint.y },
    confidence: point.confidence,
    identityConfidence: point.identityConfidence,
    occluded: point.occluded,
    source: "automatic",
  };
}

export function safeTrack(trackValue = {}, provider = {}, source = {}, range = {}, options = {}) {
  const track = rawTrackIsAutomatic(trackValue);
  const trackSource = String(track.metadata?.localSourceSha256 || "").toLowerCase();
  const trackAngleId = String(track.metadata?.angleId || "");
  if (options.requireProviderIdentity
    && (track.engine !== provider.providerId || track.engineVersion !== provider.providerVersion)) {
    invalid("Tracking run must declare its exact provider engine and version.");
  }
  if (track.engine && track.engine !== provider.providerId) invalid("Tracking run engine does not match its provider.");
  if (track.engineVersion && track.engineVersion !== provider.providerVersion) {
    invalid("Tracking run engine version does not match its provider.");
  }
  if (trackSource && trackSource !== source.sourceFingerprint) invalid("Tracking run belongs to another video source.");
  if (trackAngleId && source.angleId && trackAngleId !== source.angleId) invalid("Tracking run belongs to another camera angle.");
  if (provider.stage === "detection"
    && !provider.capabilities.includes(detectionCapabilityByEntity[track.entityType])) {
    invalid(
      `Detection provider run contains an unclaimed ${track.entityType} entity.`,
      "TRACKING_PROVIDER_RUN_CAPABILITY_MISMATCH",
    );
  }
  return {
    id: track.id,
    entityType: track.entityType,
    playerId: track.playerId,
    playerLabel: track.playerLabel,
    teamId: track.teamId,
    teamSide: track.teamSide,
    shirtNumber: track.shirtNumber,
    status: "review",
    startMs: track.startMs,
    endMs: track.endMs,
    confidence: track.confidence,
    identityConfidence: track.identityConfidence,
    segments: track.segments.map((segment) => ({
      id: segment.id,
      startMs: segment.startMs,
      endMs: segment.endMs,
      confidence: segment.confidence,
      discontinuityBefore: segment.discontinuityBefore,
      points: segment.points.map(safePoint),
    })),
    corrections: [],
  };
}
