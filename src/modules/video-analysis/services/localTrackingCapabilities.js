import {
  openLocalBridgeSession, readBridgeResponse, localVideoBridgeBaseUrl,
} from "./localPlaybackTranscodeService.js";
import { registeredTrackingCandidates } from "./trackingCandidateEvidenceService.js";
import { BODY_MOTION_CAPABILITY, MOTION_FRAMES } from "./bodyMotionContract.mjs";

export function optionalNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function boundedText(value, maximum = 160) {
  return String(value || "").replace(/[\r\n]/g, " ").trim().slice(0, maximum);
}

function validTrackingProviderRegistry(value = {}) {
  return value.protocol === "football-science-tracking-provider-registry-v1"
    && Array.isArray(value.providers)
    && value.providers.length <= 50;
}

function registeredTrackingProviders(value = {}) {
  if (!validTrackingProviderRegistry(value)) return [];
  return value.providers.map((provider) => {
    const status = provider?.status === "ready" && provider.available === true ? "ready" : "blocked";
    const fingerprint = boundedText(provider?.executionFingerprintSha256, 64).toLowerCase();
    return {
      id: boundedText(provider?.id, 100),
      version: boundedText(provider?.version, 100),
      name: boundedText(provider?.name || provider?.id, 160),
      protocol: boundedText(provider?.protocol, 100),
      stage: boundedText(provider?.stage, 40),
      capabilities: Array.isArray(provider?.capabilities)
        ? [...new Set(provider.capabilities.map((entry) => boundedText(entry, 80)).filter(Boolean))].slice(0, 20)
        : [],
      status,
      available: status === "ready",
      executionAvailable: status === "ready" && provider?.executionAvailable === true,
      activationStatus: boundedText(provider?.activationStatus, 40),
      activationProtocol: boundedText(provider?.activationProtocol, 100),
      activationIsolation: boundedText(provider?.activationIsolation, 100),
      activationReasons: Array.isArray(provider?.activationReasons)
        ? provider.activationReasons.map((entry) => boundedText(entry, 100)).filter(Boolean).slice(0, 20)
        : [],
      benchmarkStatus: boundedText(provider?.benchmarkStatus, 40),
      executionFingerprintSha256: /^[a-f0-9]{64}$/.test(fingerprint) ? fingerprint : "",
      source: status === "ready" ? "verified-local-registry" : "local-registry-blocked",
      reasons: Array.isArray(provider?.reasons)
        ? provider.reasons.map((entry) => boundedText(entry, 80)).filter(Boolean).slice(0, 20)
        : [],
    };
  }).filter((provider) => provider.id && provider.version);
}

export async function readTrackingCapabilities(baseUrl, fetcher, signal) {
  const read = session => fetcher(`${baseUrl}/capabilities`, {
    headers: { "x-football-science-session": session.sessionToken },
    signal,
  });
  signal?.throwIfAborted();
  let session = await openLocalBridgeSession(baseUrl, { fetcher });
  let response = await read(session);
  // Companion restarts invalidate cached tokens. Retry this read, never job creation.
  if (response.status === 401) {
    signal?.throwIfAborted();
    session = await openLocalBridgeSession(baseUrl, { fetcher, rejectedSession: session });
    response = await read(session);
  }
  const payload = await readBridgeResponse(response);
  if (!response.ok) throw new Error(payload.error || "The local processing service is not ready.");
  return { session, payload };
}

export async function inspectLocalTrackingProvider(win = window) {
  const fetcher = win.fetch?.bind(win) || fetch;
  const baseUrl = localVideoBridgeBaseUrl(win);
  try {
    const { payload } = await readTrackingCapabilities(baseUrl, fetcher);
    const provider = payload.trackingProvider && typeof payload.trackingProvider === "object"
      ? payload.trackingProvider
      : {};
    const runtime = provider.runtime && typeof provider.runtime === "object"
      ? provider.runtime
      : {};
    const available = (payload.capabilities || []).includes("track-object") && provider.available !== false;
    const benchmark = payload.trackingBenchmark && typeof payload.trackingBenchmark === "object"
      ? payload.trackingBenchmark
      : {};
    const providers = registeredTrackingProviders(payload.trackingProviderRegistry);
    const candidates = registeredTrackingCandidates(payload.trackingCandidateRegistry);
    const providerRegistry = validTrackingProviderRegistry(payload.trackingProviderRegistry)
      ? payload.trackingProviderRegistry
      : {};
    return {
      status: available ? "ready" : "not-installed",
      available,
      batchAvailable: available && (payload.capabilities || []).includes("track-objects"),
      bodyMotionAvailable: available && (payload.capabilities || []).includes(BODY_MOTION_CAPABILITY),
      motionFramesAvailable: (payload.capabilities || []).includes(MOTION_FRAMES),
      id: String(provider.engineName || ""),
      name: String(provider.displayName || provider.engineName || "Football Science SAM 2.1 Object Tracker"),
      version: String(provider.engineVersion || ""),
      protocol: String(provider.providerContractProtocol || "football-science-tracking-stage-v1"),
      stage: "segmentation",
      capabilities: ["segment:selected-object", "propagate:selected-object"],
      executionFingerprintSha256: String(provider.providerExecutionFingerprintSha256 || ""),
      source: String(provider.source || "none"),
      runtimeMode: String(runtime.mode || ""),
      runtimeStatus: String(runtime.status || ""),
      modelResident: runtime.modelResident === true,
      runtimeDevice: String(runtime.device || ""),
      runtimeCpuThreads: Math.max(0, Math.min(64, Number(runtime.cpuThreads) || 0)),
      runtimeSampleFps: Math.max(0, Math.min(25, Number(runtime.sampleFps) || 0)),
      workerColdStartMs: Math.max(0, Number(runtime.coldStartMs) || 0),
      workerCompletedJobs: Math.max(0, Number(runtime.completedJobs) || 0),
      workerReusedJobs: Math.max(0, Number(runtime.reusedJobs) || 0),
      maxDurationMs: Math.max(1000, Math.min(20 * 60 * 1000, Number(payload.limits?.maxTrackingDurationMs) || 120_000)),
      maxObjectsPerJob: Math.max(1, Math.min(8, Number(payload.limits?.maxTrackingObjectsPerJob) || 1)),
      benchmarkAvailable: (payload.capabilities || []).includes("evaluate-tracking-benchmark"),
      stageExecutionAvailable: (payload.capabilities || []).includes("run-tracking-stage"),
      candidateStageExecutionAvailable: (payload.capabilities || []).includes("run-tracking-candidate-stage"),
      trackEvalAvailable: (payload.capabilities || []).includes("tracking-reference:trackeval"),
      referenceEvaluator: String(benchmark.evaluator || ""),
      referenceEvaluatorVersion: String(benchmark.evaluatorVersion || ""),
      referenceEvaluatorCommit: String(benchmark.sourceCommit || ""),
      referenceSourceSha256: String(benchmark.sourceSha256 || ""),
      providers,
      candidates,
      providerRegistryStatus: boundedText(providerRegistry.status, 40),
      providerRegistryBlockedCount: Math.max(
        0,
        Math.min(50, Math.round(Number(providerRegistry.blockedCount) || 0)),
      ),
      error: "",
    };
  } catch (error) {
    return {
      status: "offline",
      available: false,
      batchAvailable: false,
      benchmarkAvailable: false,
      stageExecutionAvailable: false,
      candidateStageExecutionAvailable: false,
      trackEvalAvailable: false,
      name: "Local tracking companion",
      version: "",
      source: "none",
      error: error?.message || "The local tracking companion is offline.",
    };
  }
}
