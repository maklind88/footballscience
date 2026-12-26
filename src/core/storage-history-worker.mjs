import { inspectSafetyHistory } from "./storage-history-inspection.mjs";
import { hashString } from "./data-safety-hash.mjs";

self.onmessage = async ({ data: { expected, schema, access } }) => {
  let last = -Infinity;
  let analysis;
  let blocks = 0, verified = 0;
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
      analysisScope: access?.scope,
      analyzeSnapshot: analysis && (async (row, kind) => {
        if (kind === "block") { blocks++; return; }
        if (kind === "verified") verified++;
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
    self.postMessage({ report, comparison: analysis ? { counts: analysis.summarize(rows), rows, blocks, verified } : null });
  } catch { self.postMessage({ incomplete: true }); }
};
