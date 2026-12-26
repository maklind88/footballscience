import { inspectSafetyHistory } from "./storage-history-inspection.mjs";
import { hashString } from "./data-safety-hash.mjs";

self.onmessage = async ({ data: { expected, schema, access } }) => {
  let last = -Infinity;
  let analysis;
  if (access) {
    try {
      const { createHistoryAnalysis } = await import("./history-content-analysis.mjs");
      analysis = createHistoryAnalysis(access);
    } catch { /* A failed optional analysis must not hide a successful inventory. */ }
  }
  try {
    const report = await inspectSafetyHistory({
      indexedDB: self.indexedDB, expected,
      snapshotPolicy: schema ? { schema, hashString } : undefined,
      analyzeSnapshot: analysis && (async row => {
        try { await analysis?.inspect(row); }
        catch { analysis = null; }
      }),
      onProgress(progress) {
        const now = performance.now();
        if (now - last < 250) return;
        last = now;
        self.postMessage({ progress });
      },
    });
    const rows = analysis?.details();
    self.postMessage({ report, comparison: analysis ? { counts: analysis.summarize(rows), rows } : null });
  } catch { self.postMessage({ incomplete: true }); }
};
