import { migrateHistory } from "./browser-archive-migration.mjs";

// Input is the authorized scope and optional cutoff. Never accept mode flags or send
// payloads, version IDs, keys, errors or account details across this boundary.
self.onmessage = async ({ data }) => {
  let last = -Infinity;
  try {
    const result = await migrateHistory({ win: self, scope: data.scope, before: data.before, current: () => true, verifyOnly: true,
      progress: state => {
        const now = performance.now();
        if (now - last < 200) return;
        last = now;
        self.postMessage({ progress: state });
      } });
    self.postMessage({ result });
  } catch { self.postMessage({ failed: true }); }
};
