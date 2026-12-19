const appRuntimeVersion =
  new URL(import.meta.url).searchParams.get("v") ||
  globalThis.__assetVersion ||
  String(Date.now());

const versionQuery = "?v=" + encodeURIComponent(appRuntimeVersion);
const runtime = "./app-runtime.js" + versionQuery;

// Only fetch static code here. Execution still waits for auth and both data imports.
for (const href of [
  runtime,
  "./src/modules/exercise-library/library-save-bridge.mjs",
  "./src/modules/exercise-library/library-save-client.mjs",
  "./src/modules/exercise-library/library-save-store.mjs",
  "./src/modules/exercise-library/library-save-protocol.mjs",
  "./src/core/local-database-connection.mjs",
  "./src/modules/session-planner/session-state-transport.mjs",
  "./src/modules/session-planner/session-save-local-ui.mjs",
  "./src/core/workspace-runtime-composer.mjs",
  "./src/core/data-safety-runtime-service.mjs",
  "./src/modules/squad/player-profile-runtime-facade.mjs",
  "./src/modules/idp/idp-actions.mjs",
  "./src/modules/video-analysis/timeline/timeline.clip-classification.js",
  "./src/modules/session-planner/index.mjs",
  "./src/modules/medical/index.mjs",
  "./src/modules/presentation-mode/presentation-mode-controller.mjs",
  "./src/modules/periodization/periodization-controller.mjs",
]) {
  const link = document.createElement("link");
  link.rel = "modulepreload";
  link.href = import.meta.resolve?.(href) ?? href;
  link.fetchPriority = "low";
  document.head.append(link);
}

const loadData = file => new Promise(resolve => {
  const script = document.createElement("script");
  script.src = file + versionQuery;
  script.onload = script.onerror = resolve;
  document.head.append(script);
});
await Promise.all([
  window.platformAuthReadyPromise?.catch(() => {}),
  loadData("periodization-import-data.js"),
  loadData("schedule-import-data.js"),
]);
await import(runtime);
