import { deepFreeze } from "./trackingValues.js";
import {
  TRACKING_GROUND_TRUTH_MAX_SAMPLE_GAP_MS, groundTruthReadiness, TrackingGroundTruthError,
  selectedTracks, TRACKING_GROUND_TRUTH_REVIEW_PROTOCOL, TRACKING_GROUND_TRUTH_PROTOCOL,
  requiredEntityTypes,
} from "./trackingGroundTruthReadiness.js";
import { sampleTrackAt } from "./trackingBenchmarkMetrics.js";
import { normalizeObjectTrack } from "../domain/tracking.model.js";
import {
  normalizeBenchmarkFingerprint, normalizeBenchmarkFrame, normalizeBenchmarkRange,
  normalizeBenchmarkTracks, TRACKING_BENCHMARK_SCHEMA_VERSION, benchmarkSerializedBytes,
  MAX_TRACKING_BENCHMARK_CASE_BYTES, assertBenchmarkMetadataOnly, assertBenchmarkEnvelope,
} from "./trackingBenchmarkContract.js";
import {
  TRACKING_BENCHMARK_TYPE_MULTI_OBJECT, trackingGroundTruthProfileForType,
  trackingGroundTruthArtifactBenchmarkType, TRACKING_BENCHMARK_TYPE_SELECTED_OBJECT,
  TRACKING_SELECTED_OBJECT_PROFILE, trackingGroundTruthEntry,
} from "./trackingGroundTruthProfileService.js";
import { normalizeGroundTruthReferenceEvidence } from "./trackingGroundTruthReferenceEvidenceService.js";
import {
  trackingGroundTruthSceneReviewEvidence, validateTrackingGroundTruthSceneReviewEvidence,
} from "./trackingGroundTruthSceneReviewService.js";
import { validateTrackingReviewWorkloadEvidence } from "./trackingReviewWorkloadEvidenceService.js";
import { normalizeTrackingReviewerIdentity } from "./trackingReviewerIdentityService.js";
import { normalizeTrackingBenchmarkScenarios } from "./trackingBenchmarkScenarioService.js";
import {
  createTrackingAnnotationBurdenEvidence, validateTrackingAnnotationBurdenEvidence,
} from "./trackingAnnotationBurdenEvidenceService.js";

export {
  TRACKING_GROUND_TRUTH_PROTOCOL, TRACKING_GROUND_TRUTH_REVIEW_PROTOCOL,
  TRACKING_GROUND_TRUTH_MAX_SAMPLE_GAP_MS, TrackingGroundTruthError, groundTruthReadiness,
};
export {
  TRACKING_GROUND_TRUTH_MAX_RANGE_MS, groundTruthSceneTemporalCoverage,
} from "./trackingGroundTruthReadiness.js";

export * from "./trackingGroundTruthProfileService.js";

function safePoint(point = {}, includeConfidence = false) {
  return {
    atMs: point.atMs,
    frameIndex: point.frameIndex,
    x: point.x,
    y: point.y,
    width: point.width,
    height: point.height,
    groundPoint: { x: point.groundPoint.x, y: point.groundPoint.y },
    occluded: point.occluded,
    source: point.source,
    ...(includeConfidence ? {
      confidence: point.confidence,
      identityConfidence: point.identityConfidence,
    } : {}),
  };
}

function referenceSampleTimes(tracks = [], range = {}) {
  const times = new Set([range.startMs, range.endMs]);
  for (let atMs = range.startMs; atMs <= range.endMs; atMs += TRACKING_GROUND_TRUTH_MAX_SAMPLE_GAP_MS) {
    times.add(atMs);
  }
  for (const track of tracks) {
    for (const segment of track.segments) {
      times.add(Math.max(range.startMs, segment.startMs));
      times.add(Math.min(range.endMs, segment.endMs));
      segment.points.forEach((point, index) => {
        const previous = segment.points[index - 1];
        if (point.source === "manual" || (previous && point.occluded !== previous.occluded)) times.add(point.atMs);
      });
      if (segment.points[0]) times.add(segment.points[0].atMs);
      if (segment.points.at(-1)) times.add(segment.points.at(-1).atMs);
    }
  }
  return [...times]
    .filter((atMs) => atMs >= range.startMs && atMs <= range.endMs)
    .sort((first, second) => first - second);
}

function safeSegments(track = {}, range = {}, includeConfidence = false, sampleTimes = []) {
  return track.segments.flatMap((segment, index) => {
    const startMs = Math.max(range.startMs, segment.startMs);
    const endMs = Math.min(range.endMs, segment.endMs);
    const points = sampleTimes
      .filter((atMs) => atMs >= startMs && atMs <= endMs)
      .map((atMs) => sampleTrackAt(track, atMs, {
        maxInterpolationGapMs: TRACKING_GROUND_TRUTH_MAX_SAMPLE_GAP_MS,
        maxSampleDeltaMs: 100,
      }))
      .filter(Boolean)
      .map((point) => safePoint(point, includeConfidence));
    if (!points.length) return [];
    return [{
      id: `segment-${index + 1}`,
      startMs: points[0].atMs,
      endMs: points.at(-1).atMs,
      discontinuityBefore: Boolean(segment.discontinuityBefore),
      points,
    }];
  });
}

function safeTrack(trackValue = {}, range = {}, index = 0, includeConfidence = false, sampleTimes = []) {
  const track = normalizeObjectTrack(trackValue);
  const segments = safeSegments(track, range, includeConfidence, sampleTimes);
  const firstMs = segments[0]?.startMs ?? range.startMs;
  const lastMs = segments.at(-1)?.endMs ?? firstMs;
  return {
    id: track.id || `${track.entityType || "object"}-${index + 1}`,
    entityType: track.entityType,
    playerId: track.playerId,
    playerLabel: track.playerLabel,
    teamId: track.teamId,
    teamSide: track.teamSide,
    shirtNumber: track.shirtNumber,
    status: includeConfidence ? "review" : "verified",
    startMs: firstMs,
    endMs: lastMs,
    segments,
    ...(includeConfidence ? {
      confidence: track.confidence,
      identityConfidence: track.identityConfidence,
      corrections: track.corrections.map((correction) => ({
        startMs: correction.startMs,
        endMs: correction.endMs,
        correctionType: correction.correctionType,
      })),
    } : {}),
  };
}

export function createGroundTruthArtifact(value = {}, options = {}) {
  const readiness = groundTruthReadiness(value);
  if (!readiness.ready) {
    const checkpointIssue = readiness.issues.find((entry) => entry.code === "checkpoint-known-issues");
    throw new TrackingGroundTruthError(
      readiness.issues.map((entry) => entry.message).join(" "),
      checkpointIssue
        ? "TRACKING_GROUND_TRUTH_CHECKPOINT_ISSUES"
        : "TRACKING_GROUND_TRUTH_REVIEW_REQUIRED",
    );
  }
  const sourceFingerprint = normalizeBenchmarkFingerprint(value.sourceFingerprint);
  const frame = normalizeBenchmarkFrame(value.frame);
  const range = normalizeBenchmarkRange(value.range);
  const sourceTracks = selectedTracks(value).filter((track) => (
    readiness.benchmarkType === TRACKING_BENCHMARK_TYPE_MULTI_OBJECT
      || track.id === String(value.benchmarkTargetTrackId || "")
  ));
  const sampleTimes = referenceSampleTimes(sourceTracks, range);
  const tracks = sourceTracks.map((track, index) => safeTrack(track, range, index, false, sampleTimes));
  try {
    normalizeBenchmarkTracks(tracks, range, "ground-truth tracks");
  } catch (error) {
    throw new TrackingGroundTruthError(
      error?.message || "The reviewed trajectories do not satisfy the benchmark contract.",
      "TRACKING_GROUND_TRUTH_CONTRACT_INVALID",
      { cause: error },
    );
  }
  const revision = Math.max(1, Math.round(Number(value.revision) || 1));
  const reviewedAt = new Date(options.now?.() ?? value.reviewedAt ?? Date.now()).toISOString();
  const profileId = String(value.profileId || trackingGroundTruthProfileForType(readiness.benchmarkType));
  if (profileId !== trackingGroundTruthProfileForType(readiness.benchmarkType)) {
    throw new TrackingGroundTruthError(`Unsupported ground-truth profile: ${profileId}.`);
  }
  const referenceEvidence = value.referenceEvidence
    ? normalizeGroundTruthReferenceEvidence(value.referenceEvidence)
    : null;
  const sceneReviewEvidence = value.requireSceneReview === true
    ? trackingGroundTruthSceneReviewEvidence(value.sceneReview, value)
    : null;
  let workloadEvidence = null;
  if (value.workloadEvidence != null) {
    if (readiness.benchmarkType !== TRACKING_BENCHMARK_TYPE_MULTI_OBJECT) {
      throw new TrackingGroundTruthError("Review workload evidence is valid only for full-scene ground truth.");
    }
    try {
      workloadEvidence = validateTrackingReviewWorkloadEvidence(value.workloadEvidence, {
        sourceFingerprint,
        angleId: value.angleId,
        range,
      });
    } catch (error) {
      throw new TrackingGroundTruthError(
        error?.message || "Review workload evidence is invalid.",
        "TRACKING_GROUND_TRUTH_WORKLOAD_INVALID",
        { cause: error },
      );
    }
  }
  const reviewEvidence = {
    kind: "real-match",
    protocol: TRACKING_GROUND_TRUTH_REVIEW_PROTOCOL,
    benchmarkType: readiness.benchmarkType,
    reviewedAt,
    reviewedBy: normalizeTrackingReviewerIdentity(value.reviewedBy),
    attested: true,
    exhaustiveSceneAttested: readiness.benchmarkType === TRACKING_BENCHMARK_TYPE_MULTI_OBJECT,
    selectedTrackCount: readiness.selectedTrackCount,
    selectedObjectTargetTrackId: String(value.benchmarkTargetTrackId),
    entityCounts: readiness.entityCounts,
    sceneCoverageRatio: readiness.sceneCoverageRatio,
    ...(sceneReviewEvidence ? { sceneReview: sceneReviewEvidence } : {}),
    scenarioTags: normalizeTrackingBenchmarkScenarios(value.scenarioTags),
  };
  let annotationBurdenEvidence;
  try {
    annotationBurdenEvidence = createTrackingAnnotationBurdenEvidence({
      sourceFingerprint,
      angleId: value.angleId,
      range,
      sourceTracks,
      artifactTracks: tracks,
      workloadEvidence,
      reviewEvidence,
    });
  } catch (error) {
    throw new TrackingGroundTruthError(
      error?.message || "Ground-truth refinement evidence is invalid.",
      "TRACKING_GROUND_TRUTH_ANNOTATION_BURDEN_INVALID",
      { cause: error },
    );
  }
  const artifact = {
    version: TRACKING_BENCHMARK_SCHEMA_VERSION,
    protocol: TRACKING_GROUND_TRUTH_PROTOCOL,
    id: `gt-${sourceFingerprint.slice(0, 12)}-${range.startMs}-${range.endMs}-r${revision}`,
    profileId,
    sourceFingerprint,
    sourceEvidence: {
      algorithm: "sha256",
      kind: "exact-local-file-bytes",
      angleId: String(value.angleId || "").slice(0, 160),
      ...(referenceEvidence ? { reference: referenceEvidence } : {}),
    },
    frame,
    range: { startMs: range.startMs, endMs: range.endMs },
    groundTruth: { tracks },
    reviewEvidence,
    annotationBurdenEvidence,
    ...(workloadEvidence ? { workloadEvidence } : {}),
  };
  if (benchmarkSerializedBytes(artifact, "Ground-truth artifact") > MAX_TRACKING_BENCHMARK_CASE_BYTES) {
    throw new TrackingGroundTruthError(
      "The reviewed reference is too large for one bounded benchmark case.",
      "TRACKING_GROUND_TRUTH_LIMIT",
    );
  }
  assertBenchmarkMetadataOnly(artifact);
  return deepFreeze(artifact);
}

export function groundTruthArtifactJson(artifact = {}) {
  return `${JSON.stringify(validateGroundTruthArtifact(artifact), null, 2)}\n`;
}

export function validateGroundTruthArtifact(artifact = {}) {
  const benchmarkType = trackingGroundTruthArtifactBenchmarkType(artifact);
  const expectedProfile = trackingGroundTruthProfileForType(benchmarkType);
  const scenarioTags = artifact.reviewEvidence?.scenarioTags || [];
  const normalizedScenarioTags = normalizeTrackingBenchmarkScenarios(scenarioTags);
  if (artifact.sourceEvidence?.reference) {
    normalizeGroundTruthReferenceEvidence(artifact.sourceEvidence.reference);
  }
  if (artifact.reviewEvidence?.sceneReview) {
    validateTrackingGroundTruthSceneReviewEvidence(artifact.reviewEvidence.sceneReview, artifact);
  }
  if (artifact.protocol !== TRACKING_GROUND_TRUTH_PROTOCOL
    || Number(artifact.version) !== TRACKING_BENCHMARK_SCHEMA_VERSION
    || artifact.profileId !== expectedProfile
    || artifact.sourceEvidence?.algorithm !== "sha256"
    || artifact.sourceEvidence?.kind !== "exact-local-file-bytes"
    || artifact.reviewEvidence?.kind !== "real-match"
    || artifact.reviewEvidence?.protocol !== TRACKING_GROUND_TRUTH_REVIEW_PROTOCOL
    || (benchmarkType === TRACKING_BENCHMARK_TYPE_SELECTED_OBJECT
      && artifact.reviewEvidence?.benchmarkType !== TRACKING_BENCHMARK_TYPE_SELECTED_OBJECT)
    || (artifact.reviewEvidence?.benchmarkType
      && artifact.reviewEvidence.benchmarkType !== benchmarkType)
    || artifact.reviewEvidence?.attested !== true
    || (benchmarkType === TRACKING_BENCHMARK_TYPE_MULTI_OBJECT
      && artifact.reviewEvidence?.exhaustiveSceneAttested !== true)
    || (benchmarkType === TRACKING_BENCHMARK_TYPE_SELECTED_OBJECT
      && artifact.reviewEvidence?.exhaustiveSceneAttested !== false)
    || !Number.isFinite(Date.parse(artifact.reviewEvidence?.reviewedAt))
    || !Array.isArray(scenarioTags)
    || normalizedScenarioTags.length !== scenarioTags.length
    || !artifact.reviewEvidence?.selectedObjectTargetTrackId
    || !artifact.groundTruth?.tracks?.length) {
    throw new TrackingGroundTruthError("The locked reference artifact is invalid.");
  }
  assertBenchmarkEnvelope(artifact, { label: "Ground-truth artifact" });
  const range = normalizeBenchmarkRange(artifact.range);
  const tracks = normalizeBenchmarkTracks(artifact.groundTruth.tracks, range, "ground-truth tracks");
  let workloadEvidence = null;
  if (artifact.workloadEvidence != null) {
    if (benchmarkType !== TRACKING_BENCHMARK_TYPE_MULTI_OBJECT) {
      throw new TrackingGroundTruthError("Review workload evidence is valid only for full-scene ground truth.");
    }
    try {
      workloadEvidence = validateTrackingReviewWorkloadEvidence(artifact.workloadEvidence, {
        sourceFingerprint: artifact.sourceFingerprint,
        angleId: artifact.sourceEvidence?.angleId,
        range,
      });
    } catch (error) {
      throw new TrackingGroundTruthError(
        error?.message || "Review workload evidence is invalid.",
        "TRACKING_GROUND_TRUTH_WORKLOAD_INVALID",
        { cause: error },
      );
    }
  }
  const readiness = groundTruthReadiness({
    tracks,
    selectedTrackIds: tracks.map((track) => track.id),
    sourceFingerprint: normalizeBenchmarkFingerprint(artifact.sourceFingerprint),
    angleId: String(artifact.sourceEvidence?.angleId || ""),
    frame: normalizeBenchmarkFrame(artifact.frame),
    range,
    benchmarkType,
    reviewedBy: artifact.reviewEvidence?.reviewedBy,
    attested: true,
    exhaustiveSceneAttested: artifact.reviewEvidence?.exhaustiveSceneAttested,
    benchmarkTargetTrackId: artifact.reviewEvidence?.selectedObjectTargetTrackId,
    sceneCoverageRequired: artifact.reviewEvidence?.sceneCoverageRatio !== undefined,
  });
  if (!readiness.ready) {
    throw new TrackingGroundTruthError(
      readiness.issues.map((entry) => entry.message).join(" "),
      "TRACKING_GROUND_TRUTH_CONTRACT_INVALID",
    );
  }
  const counts = artifact.reviewEvidence?.entityCounts || {};
  if (Number(artifact.reviewEvidence?.selectedTrackCount) !== readiness.selectedTrackCount
    || requiredEntityTypes.some((entityType) => Number(counts[entityType] || 0) !== readiness.entityCounts[entityType])
    || (artifact.reviewEvidence?.sceneCoverageRatio !== undefined
      && Math.abs(Number(artifact.reviewEvidence.sceneCoverageRatio) - readiness.sceneCoverageRatio) > 1e-9)) {
    throw new TrackingGroundTruthError(
      "The locked reference review summary does not match its trajectories.",
      "TRACKING_GROUND_TRUTH_EVIDENCE_MISMATCH",
    );
  }
  if (artifact.annotationBurdenEvidence != null) {
    try {
      validateTrackingAnnotationBurdenEvidence(artifact.annotationBurdenEvidence, {
        sourceFingerprint: artifact.sourceFingerprint,
        angleId: artifact.sourceEvidence?.angleId,
        range,
        tracks,
        workloadEvidence,
        reviewEvidence: artifact.reviewEvidence,
      });
    } catch (error) {
      throw new TrackingGroundTruthError(
        error?.message || "Ground-truth refinement evidence is invalid.",
        "TRACKING_GROUND_TRUTH_ANNOTATION_BURDEN_INVALID",
        { cause: error },
      );
    }
  }
  return artifact;
}

export function buildMultiObjectCaseFromGroundTruth(artifactValue = {}, options = {}) {
  const artifact = validateGroundTruthArtifact(artifactValue);
  if (trackingGroundTruthArtifactBenchmarkType(artifact) !== TRACKING_BENCHMARK_TYPE_MULTI_OBJECT) {
    throw new TrackingGroundTruthError("Full-scene evaluation requires full-scene ground truth.");
  }
  const range = normalizeBenchmarkRange(artifact.range);
  const sampleTimes = [...new Set(artifact.groundTruth.tracks.flatMap((track) => (
    track.segments.flatMap((segment) => segment.points.map((point) => point.atMs))
  )))].sort((first, second) => first - second);
  const predictionTracks = (options.predictionTracks || []).map((track, index) => (
    safeTrack(track, range, index, true, sampleTimes)
  ));
  const processingMs = Number(options.performance?.processingMs);
  const benchmarkCase = {
    version: TRACKING_BENCHMARK_SCHEMA_VERSION,
    benchmarkType: "multi-object",
    id: String(options.id || `${artifact.id}-run-1`).slice(0, 120),
    profileId: artifact.profileId,
    sourceFingerprint: artifact.sourceFingerprint,
    frame: { ...artifact.frame },
    range: { ...artifact.range },
    groundTruth: { tracks: artifact.groundTruth.tracks.map((track) => ({ ...track })) },
    prediction: { tracks: predictionTracks },
    performance: Number.isFinite(processingMs) && processingMs > 0 ? { processingMs } : {},
    reviewEvidence: { ...artifact.reviewEvidence },
    ...(options.thresholds && typeof options.thresholds === "object"
      ? { thresholds: { ...options.thresholds } }
      : {}),
  };
  assertBenchmarkEnvelope(benchmarkCase);
  return benchmarkCase;
}

export function buildSelectedObjectCaseFromGroundTruth(artifactValue = {}, options = {}) {
  const artifact = validateGroundTruthArtifact(artifactValue);
  const range = normalizeBenchmarkRange(artifact.range);
  const targetTrackId = String(artifact.reviewEvidence?.selectedObjectTargetTrackId || "");
  const groundTruthTrack = artifact.groundTruth.tracks.find((track) => track.id === targetTrackId);
  if (!groundTruthTrack || groundTruthTrack.entityType !== "player") {
    throw new TrackingGroundTruthError("The selected-object benchmark target is missing from ground truth.");
  }
  const sampleTimes = groundTruthTrack.segments.flatMap((segment) => segment.points.map((point) => point.atMs));
  const predictionTrack = safeTrack(options.predictionTrack, range, 0, true, sampleTimes);
  const processingMs = Number(options.performance?.processingMs);
  const benchmarkCase = {
    version: TRACKING_BENCHMARK_SCHEMA_VERSION,
    id: String(options.id || `${artifact.id}-${targetTrackId}-provider-run`).slice(0, 120),
    profileId: TRACKING_SELECTED_OBJECT_PROFILE,
    sourceFingerprint: artifact.sourceFingerprint,
    frame: { ...artifact.frame },
    range: { ...artifact.range },
    groundTruth: { track: groundTruthTrack },
    prediction: { track: predictionTrack },
    performance: {
      ...(Number.isFinite(processingMs) && processingMs > 0 ? { processingMs } : {}),
      ...(options.performance?.device ? { device: String(options.performance.device).slice(0, 80) } : {}),
    },
    reviewEvidence: { ...artifact.reviewEvidence },
  };
  assertBenchmarkEnvelope(benchmarkCase);
  return benchmarkCase;
}

export function groundTruthState(state = {}, itemId = "") {
  return trackingGroundTruthEntry(state.presentation?.tracking?.groundTruth || {}, itemId);
}
