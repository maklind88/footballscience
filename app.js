const appRuntimeVersion =
  new URL(import.meta.url).searchParams.get("v") ||
  globalThis.__assetVersion ||
  String(Date.now());

const versionQuery = "?v=" + encodeURIComponent(appRuntimeVersion);
const runtime = "./app-runtime.js" + versionQuery;

// Only fetch static code here. Execution still waits for auth and both data imports.
const early = new Set(Array.from(document.querySelectorAll('link[rel="modulepreload"]'), link => link.href));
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
  "./src/modules/session-planner/index.mjs",
  "./src/modules/medical/index.mjs",
  "./src/modules/presentation-mode/presentation-mode-controller.mjs",
  "./src/modules/periodization/periodization-controller.mjs",
]) hint(href);

// Hints may fetch public files only. The router still owns access and rendering.
function hint(href, style = false) {
  const link = document.createElement("link");
  link.rel = style ? "preload" : "modulepreload";
  if (style) link.as = "style";
  link.href = import.meta.resolve?.(href) ?? href;
  if (!style && early.has(link.href)) return;
  link.fetchPriority = "low";
  document.head.append(link);
}

function hintWorkspace() {
  const user = window.platformAuthStore?.getCurrentUser?.();
  if (!user || navigator.connection?.saveData) return;
  const params = new URLSearchParams(location.search);
  let id = window.__pendingWorkspaceId || params.get("workspace") || params.get("space");
  if (!id) {
    const key = "football-workspace-last-active-local-v1";
    try { id = sessionStorage.getItem(key) || localStorage.getItem(key); } catch { return; }
  }
  const entries = new Map([
    ["idp", ["src/modules/idp/index.mjs", "src/modules/idp/idp.css"]],
    ["analysis-room", ["src/modules/video-analysis/index.js", "src/modules/video-analysis/video-analysis.css"]],
    ["gameplan", ["gameplan.js", "gameplan.css"]],
    ["scouting", ["scouting-workspace.js", "scouting-workspace.css"]],
    ["transfer-room", ["transfer-room.js", "transfer-room.css"]],
  ]);
  const entry = entries.get(id);
  if (!entry) return;
  if (["scouting", "transfer-room", "gameplan"].includes(id) &&
      !window.platformAuthStore.canPreviewWorkspaces?.(user)) return;
  hint("./" + entry[0] + versionQuery);
  hint("./" + entry[1] + versionQuery, true);
  if (id === "idp" || id === "analysis-room") hint("./src/modules/video-analysis/timeline/timeline.clip-classification.js");
  if (id === "idp") {
    for (const name of ["idp-actions", "idp-renderer", "idp-player-board-runtime", "idp-player-board-renderer",
      "game-model/action-controller", "game-model/action-renderer", "idp-clip-preview-controller",
      "idp-staff-player-feedback"]) {
      hint("./src/modules/idp/" + name + ".mjs");
    }
  }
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
hintWorkspace();
await import(runtime);
