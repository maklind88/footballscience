export function emptyTrackingBenchmarkEvaluation(overrides = {}) {
  return {
    status: "idle",
    stage: "",
    progress: 0,
    benchmarkType: "",
    referenceRequired: false,
    sourceSignature: "",
    report: null,
    evidenceSet: null,
    reportSha256: "",
    startedAt: "",
    completedAt: "",
    job: null,
    error: "",
    ...overrides,
  };
}

export function trackingBenchmarkAbortError() {
  if (typeof DOMException === "function") return new DOMException("Benchmark was cancelled.", "AbortError");
  return Object.assign(new Error("Benchmark was cancelled."), { name: "AbortError" });
}
