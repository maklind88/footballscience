import { migrateHistory } from "./browser-archive-migration.mjs";

// The only input is the authorized scope. Never accept mode flags or send
// payloads, version IDs, keys, errors or account details across this boundary.
self.onmessage = async ({ data }) => {
  let last = -Infinity;
  try {
    const result = await migrateHistory({ win: self, scope: data.scope, current: () => true, verifyOnly: true,
      progress: state => {
        const now = performance.now();
        if (now - last < 200) return;
        last = now;
        self.postMessage({ progress: state });
      } });
    self.postMessage({ result });
  } catch { self.postMessage({ failed: true }); }
};
