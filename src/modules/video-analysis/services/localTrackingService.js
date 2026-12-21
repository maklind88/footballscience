import { optionalNumber, boundedText, readTrackingCapabilities } from "./localTrackingCapabilities.js";
import { fetchTrackingJobStatus } from "./trackingJobStatusService.js";
import {
  waitForBridgePoll, localVideoBridgeBaseUrl, openLocalBridgeSession, encodeBridgeHeader,
  readBridgeResponse,
} from "./localPlaybackTranscodeService.js";
import { getLocalVideoFile } from "./localVideoBridgeService.js";
import { fetchTrackingCandidateStageEvidence } from "./trackingCandidateEvidenceService.js";
import { normalizeObjectTrack } from "../domain/tracking.model.js";
import { MOTION_FRAMES, BODY_MOTION_CAPABILITY, validBodyMotionFrames } from "./bodyMotionContract.mjs";
import { motionFrames } from "./motionFrames.js";

export { inspectLocalTrackingProvider } from "./localTrackingCapabilities.js";

export function normalizeLocalTrackingJobProgress(job = {}) {
  const source = job.progress && typeof job.progress === "object"
    ? job.progress
    : { ratio: job.progress };
  const ratio = Math.max(0, Math.min(1, optionalNumber(source.ratio) ?? 0));
  const result = {
    stage: String(job.stage || source.stage || job.status || "tracking").slice(0, 120),
    ratio,
    startedAt: String(job.startedAt || ""),
  };
  for (const key of ["processedFrames", "totalFrames", "sampleFps"]) {
    const number = optionalNumber(source[key]);
    if (number !== null) result[key] = number;
  }
  if (source.device) result.device = String(source.device).slice(0, 24);
  return result;
}

async function pollTrackingJob(statusUrl, sessionToken, options = {}) {
  const win = options.win || window;
  const fetcher = win.fetch?.bind(win) || fetch;
  const deadline = Date.now() + Math.max(60_000, Number(options.timeoutMs) || 2 * 60 * 60 * 1000);
  while (Date.now() < deadline) {
    if (options.signal?.aborted) throw new DOMException("Tracking was cancelled.", "AbortError");
    const { ok, payload } = await fetchTrackingJobStatus(statusUrl, sessionToken, {
      fetcher,
      signal: options.signal,
    });
    if (!ok) throw new Error(payload.error || "Could not read the local tracking job.");
    const job = payload.job || {};
    options.onProgress?.(normalizeLocalTrackingJobProgress(job));
    if (job.status === "succeeded") {
      const startedAt = Date.parse(job.startedAt);
      const completedAt = Date.parse(job.completedAt);
      const processingMs = Number.isFinite(startedAt) && Number.isFinite(completedAt)
        ? Math.max(0, completedAt - startedAt)
        : null;
      return {
        ...(job.result || {}),
        ...(processingMs !== null ? { processingMs } : {}),
      };
    }
    if (["failed", "cancelled"].includes(job.status)) throw new Error(job.error || "Local tracking did not complete.");
    await waitForBridgePoll(450, win);
  }
  throw new Error("Local tracking timed out before the provider completed.");
}

export async function cancelLocalTrackingJob(job = {}, win = window) {
  if (!job.statusUrl || !job.sessionToken) return false;
  const fetcher = win.fetch?.bind(win) || fetch;
  const response = await fetcher(job.statusUrl, {
    method: "DELETE",
    headers: { "x-football-science-session": job.sessionToken },
  });
  return response.ok;
}

function validStageArtifact(value = {}, provider = {}) {
  return value && typeof value === "object"
    && value.schemaVersion === 1
    && value.protocol === "football-science-tracking-stage-result-v1"
    && value.provider?.id === provider.id
    && value.provider?.version === provider.version
    && typeof value.requestFingerprint === "string"
    && /^[a-f0-9]{64}$/.test(value.requestFingerprint)
    && value.payload && typeof value.payload === "object";
}

async function runLocalTrackingStageRequest(options = {}, benchmarkOnly = false) {
  const win = options.win || window;
  const fetcher = win.fetch?.bind(win) || fetch;
  const baseUrl = localVideoBridgeBaseUrl(win);
  const provider = {
    id: boundedText(options.provider?.id, 100),
    version: boundedText(options.provider?.version, 100),
  };
  if (!provider.id || !provider.version || !options.request || typeof options.request !== "object") {
    throw new Error("Choose one activated local tracking provider and a bounded stage request.");
  }
  const session = await openLocalBridgeSession(baseUrl, { fetcher });
  const file = options.file || (!options.sourceArtifactId && options.videoId
    ? await getLocalVideoFile(options.videoId)
    : null);
  const jsonTransport = Boolean(options.sourceArtifactId || !file);
  const headers = {
    "content-type": jsonTransport ? "application/json" : (file?.type || "application/octet-stream"),
    "x-football-science-session": session.sessionToken,
    "x-football-science-tracking-provider-id": provider.id,
    "x-football-science-tracking-provider-version": provider.version,
  };
  if (options.sourceArtifactId) {
    headers["x-football-science-tracking-source-id"] = boundedText(options.sourceArtifactId, 80);
  }
  if (!jsonTransport) {
    headers["x-football-science-file-name"] = encodeURIComponent(
      file?.name || options.displayName || "match-video",
    );
    headers["x-football-science-tracking-stage-request"] = encodeBridgeHeader(options.request, win);
  }
  const endpoint = benchmarkOnly ? "run-tracking-candidate-stage" : "run-tracking-stage";
  const response = await fetcher(`${baseUrl}/jobs/${endpoint}`, {
    method: "POST",
    headers,
    body: jsonTransport ? JSON.stringify(options.request) : file,
    signal: options.signal,
  });
  const payload = await readBridgeResponse(response);
  if (!response.ok) throw new Error(payload.error || "Could not start the local tracking stage.");
  const activeJob = {
    id: payload.job?.id,
    statusUrl: payload.statusUrl,
    sessionToken: session.sessionToken,
  };
  options.onJob?.(activeJob);
  let result;
  try {
    result = await pollTrackingJob(payload.statusUrl, session.sessionToken, {
      win,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      onProgress: options.onProgress,
    });
  } catch (error) {
    if (options.signal?.aborted) await cancelLocalTrackingJob(activeJob, win).catch(() => false);
    throw error;
  }
  if ((result.benchmarkOnly === true) !== benchmarkOnly) {
    throw new Error("The local tracking result crossed its activation boundary.");
  }
  const artifactResponse = await fetcher(result.resultUrl, {
    headers: { "x-football-science-session": session.sessionToken },
    signal: options.signal,
  });
  const artifact = await readBridgeResponse(artifactResponse);
  if (!artifactResponse.ok || !validStageArtifact(artifact, provider)) {
    throw new Error("The local tracking provider returned an invalid stage artifact.");
  }
  const evidence = benchmarkOnly ? await fetchTrackingCandidateStageEvidence({
    win,
    fetcher,
    baseUrl,
    evidenceUrl: result.evidenceUrl,
    evidenceSha256: result.evidenceSha256,
    artifactSha256: result.artifactSha256,
    sessionToken: session.sessionToken,
    signal: options.signal,
    provider: options.provider,
    sourceSha256: result.sourceSha256,
    artifact,
  }) : null;
  return {
    artifact,
    ...(evidence ? {
      evidence,
      evidenceSha256: boundedText(result.evidenceSha256, 64).toLowerCase(),
    } : {}),
    sourceArtifactId: boundedText(result.sourceArtifactId, 80),
    sourceSha256: boundedText(result.sourceSha256, 64).toLowerCase(),
    execution: result.execution && typeof result.execution === "object" ? result.execution : {},
    processingMs: optionalNumber(result.processingMs),
    benchmarkOnly,
  };
}

export async function runLocalTrackingStage(options = {}) {
  return runLocalTrackingStageRequest(options, false);
}

export async function runLocalTrackingCandidateStage(options = {}) {
  return runLocalTrackingStageRequest(options, true);
}

async function queueTrackingJob(options = {}) {
  const batch = Array.isArray(options.prompts);
  const headers = {
    "content-type": options.file?.type || "application/octet-stream",
    "x-football-science-file-name": encodeURIComponent(
      options.file?.name || options.displayName || "match-video",
    ),
    "x-football-science-session": options.sessionToken,
    [batch ? "x-football-science-tracking-prompts" : "x-football-science-tracking-prompt"]: encodeBridgeHeader(
      batch ? options.prompts : options.prompt,
      options.win,
    ),
  };
  if (options.sourceArtifactId) {
    headers["x-football-science-tracking-source-id"] = options.sourceArtifactId;
  }
  const request = {
    method: "POST",
    headers,
    signal: options.signal,
  };
  if (!options.sourceArtifactId) request.body = options.file;
  const response = await options.fetcher(`${options.baseUrl}/jobs/${batch ? "track-objects" : "track-object"}`, request);
  return { response, payload: await readBridgeResponse(response) };
}

function normalizedLocalTrack(artifact = {}, prompt = {}, result = {}, options = {}, requestedSourceId = "") {
  return normalizeObjectTrack({
    ...artifact,
    clipId: options.clipId,
    videoId: options.videoId,
    engine: result.engine || artifact.engine,
    engineVersion: result.engineVersion || artifact.engineVersion,
    metadata: {
      ...(artifact.metadata || {}),
      localArtifactId: result.artifactId,
      localArtifactExpiresAt: result.expiresAt,
      localSourceArtifactId: result.sourceArtifactId || requestedSourceId,
      localSourceSha256: options.motionOnly ? "" : result.sourceSha256 || "",
      ...(options.motionOnly ? { windowSha256:result.sourceSha256 } : {}),
      providerProcessingMs: Math.max(0, Number(result.processingMs) || 0),
      providerRuntimeMode: String(result.providerRuntime?.mode || ""),
      providerRuntimeDevice: String(result.providerRuntime?.device || ""),
      providerCpuThreads: Math.max(0, Math.min(64, Number(result.providerRuntime?.cpuThreads) || 0)),
      providerModelResident: result.providerRuntime?.modelResident === true,
      providerWorkerReused: result.providerRuntime?.workerReused === true,
      providerWorkerJobSequence: Math.max(0, Number(result.providerRuntime?.workerJobSequence) || 0),
      providerModelLoadMs: Math.max(0, Number(result.providerRuntime?.modelLoadMs) || 0),
      providerJobProcessingMs: Math.max(0, Number(result.providerRuntime?.jobProcessingMs) || 0),
      providerSamplingMs: Math.max(0, Number(result.providerRuntime?.telemetry?.samplingMs) || 0),
      providerStateInitMs: Math.max(0, Number(result.providerRuntime?.telemetry?.stateInitMs) || 0),
      providerPromptMs: Math.max(0, Number(result.providerRuntime?.telemetry?.promptMs) || 0),
      providerForwardPropagationMs: Math.max(
        0,
        Number(result.providerRuntime?.telemetry?.forwardPropagationMs) || 0,
      ),
      providerReversePropagationMs: Math.max(
        0,
        Number(result.providerRuntime?.telemetry?.reversePropagationMs) || 0,
      ),
      providerSampledFrameCount: Math.max(0, Number(result.providerRuntime?.telemetry?.sampledFrameCount) || 0),
      providerSampleFps: Math.max(0, Number(result.providerRuntime?.telemetry?.sampleFps) || 0),
      angleId: String(prompt.angleId || ""),
    },
  });
}

// Never use a filename (or a video id) to identify bytes on a reconnected camera.
const originals = new WeakMap();

async function runLocalTrackingJob(options = {}, values = {}) {
  const win = options.win || window;
  const fetcher = win.fetch?.bind(win) || fetch;
  const file = getLocalVideoFile(options.videoRef);
  const cached = !options.motionOnly && options.reuseOriginal && !options.sourceArtifactId && originals.get(file);
  let requestedSourceId = String(options.sourceArtifactId || cached?.id || "").trim();
  if (!file && !requestedSourceId) throw new Error("Reconnect the original local video before tracking objects.");
  const baseUrl = localVideoBridgeBaseUrl(win);
  const { session, payload: capabilityPayload } = await readTrackingCapabilities(baseUrl, fetcher, options.signal);
  if (!options.motionOnly && !(capabilityPayload.capabilities || []).includes(values.capability)) {
    throw new Error("No approved local tracking provider is installed. Use manual keyframes or install the tracking engine.");
  }
  let windowData;
  if (options.motionOnly) {
    if (!file || requestedSourceId || !(capabilityPayload.capabilities || []).includes(MOTION_FRAMES)) {
      throw new Error("Update FS Companion for selected-frame analysis.");
    }
    const targets = values.prompts || [values.prompt];
    windowData = await motionFrames(file,targets[0],{...options,win});
    for (const target of targets) target.motionFrames = MOTION_FRAMES;
  }
  const request = {
    baseUrl,
    displayName: windowData ? "selection.frames" : options.videoRef?.displayName,
    fetcher,
    file: windowData?.packet || file,
    ...(values.prompts ? { prompts: values.prompts } : { prompt: values.prompt }),
    sessionToken: session.sessionToken,
    signal: options.signal,
    sourceArtifactId: requestedSourceId,
    win,
  };
  let { response, payload: queued } = await queueTrackingJob(request);
  if (!response.ok && requestedSourceId && file && [404, 409, 410].includes(response.status)) {
    originals.delete(file);
    requestedSourceId = "";
    ({ response, payload: queued } = await queueTrackingJob({ ...request, sourceArtifactId: "" }));
  }
  if (!response.ok || !queued.statusUrl) throw new Error(queued.error || "The local tracking job could not be started.");
  const queuedJob = { statusUrl: queued.statusUrl, sessionToken: session.sessionToken };
  options.onQueued?.(queuedJob);
  try {
    const result = await pollTrackingJob(queued.statusUrl, session.sessionToken, { ...options, win });
    if (windowData && (result.sourceSha256 !== windowData.sha || result.sourceArtifactId)) {
      throw new Error("Selected video frames changed. Retry tracking.");
    }
    const artifactResponse = await fetcher(result.trackingUrl, { signal: options.signal });
    const artifact = await readBridgeResponse(artifactResponse);
    if (!artifactResponse.ok) throw new Error(artifact.error || "The local tracking artifact could not be opened.");
    if (cached && requestedSourceId && result.sourceSha256 !== cached.sha) {
      originals.delete(file);
      throw new Error("Original video changed. Retry tracking.");
    }
    if (options.reuseOriginal && file && result.sourceArtifactId && /^[a-f0-9]{64}$/.test(result.sourceSha256)) {
      originals.set(file, { id: result.sourceArtifactId, sha: result.sourceSha256 });
    }
    return { artifact, requestedSourceId, result };
  } catch (error) {
    if (options.signal?.aborted) await cancelLocalTrackingJob(queuedJob, win).catch(() => false);
    throw error;
  }
}

export async function trackLocalObject(options = {}) {
  const prompt = {
    ...(options.prompt || {}),
    clipId: options.clipId,
    videoId: options.videoId,
  };
  const local = await runLocalTrackingJob(options, { capability: "track-object", prompt });
  return normalizedLocalTrack(local.artifact, prompt, local.result, options, local.requestedSourceId);
}

export async function trackLocalBodyReplay(options = {}) {
  const prompt = { ...options.prompt, clipId: options.clipId, videoId: options.videoId, bodyMotion: true };
  const { artifact, result, requestedSourceId } = await runLocalTrackingJob(options, { capability: BODY_MOTION_CAPABILITY, prompt });
  const motion = artifact.bodyMotion;
  if (!motion || motion.promptId !== prompt.id || motion.angleId !== prompt.angleId
    || artifact.metadata?.promptId !== prompt.id || artifact.metadata?.angleId !== prompt.angleId
    || artifact.clipId !== prompt.clipId || artifact.videoId !== prompt.videoId
    || artifact.startMs !== Math.round(prompt.startMs) || artifact.endMs !== Math.round(prompt.endMs)
    || artifact.metadata.sourceStartMs !== Math.round(prompt.sourceStartMs ?? prompt.startMs)
    || artifact.metadata.sourceEndMs !== Math.round(prompt.sourceEndMs ?? prompt.endMs)
    || motion.sourceSha256 !== result.sourceSha256 || !/^[a-f0-9]{64}$/.test(result.sourceSha256 || "")
    || !validBodyMotionFrames(motion.frames, prompt.startMs, prompt.endMs)) {
    throw new Error("Body Motion returned a different video, camera or clip.");
  }
  // Keep the ground track from this exact pose job. Joints are image coordinates, not pitch coordinates.
  const { bodyMotion, ...tracking } = artifact;
  return { frames: bodyMotion.frames, track: normalizedLocalTrack(tracking, prompt, result, options, requestedSourceId) };
}

export async function trackLocalObjects(options = {}) {
  if (!Array.isArray(options.prompts) || options.prompts.length < 2 || options.prompts.length > 8) {
    throw new Error("Select 2-8 targets for one local tracking batch.");
  }
  const prompts = options.prompts.map((prompt) => ({
    ...(prompt || {}),
    clipId: options.clipId,
    videoId: options.videoId,
  }));
  const promptIds = prompts.map((prompt) => String(prompt.id || "").trim());
  if (promptIds.some((id) => !id) || new Set(promptIds).size !== promptIds.length) {
    throw new Error("Every tracking target needs a unique id.");
  }
  const local = await runLocalTrackingJob(options, { capability: "track-objects", prompts });
  const rawTracks = Array.isArray(local.artifact?.tracks) ? local.artifact.tracks : [];
  if (rawTracks.length !== prompts.length) throw new Error("The local tracker returned an incomplete target batch.");
  const byPromptId = new Map(rawTracks.map((track) => [String(track?.metadata?.promptId || ""), track]));
  if (byPromptId.size !== prompts.length || promptIds.some((id) => !byPromptId.has(id))) {
    throw new Error("The local tracker returned mismatched target identities.");
  }
  return prompts.map((prompt) => normalizedLocalTrack(
    byPromptId.get(String(prompt.id)),
    prompt,
    local.result,
    options,
    local.requestedSourceId,
  ));
}
