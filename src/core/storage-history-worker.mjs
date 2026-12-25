import { inspectSafetyHistory } from "./storage-history-inspection.mjs";
import { hashString } from "./data-safety-hash.mjs";

self.onmessage = async ({ data: { expected, schema } }) => {
  let last = -Infinity;
  try {
    const report = await inspectSafetyHistory({
      indexedDB: self.indexedDB, expected,
      snapshotPolicy: schema ? { schema, hashString } : undefined,
      onProgress(progress) {
        const now = performance.now();
        if (now - last < 250) return;
        last = now;
        self.postMessage({ progress });
      },
    });
    self.postMessage({ report });
  } catch { self.postMessage({ incomplete: true }); }
};
