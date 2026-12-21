import { normalizeScoutingText } from "./scouting-text-helpers.mjs";
const DRAG_DROP_TABS = new Set(["database", "shadow-xi", "my-team", "reports"]);

export function createScoutingPostRenderController(deps = {}) {
  function run(state = deps.ensureState?.()) {
    if (!state) {
      return { status: "skipped" };
    }
    const activeTab = normalizeScoutingText(state.activeTab, 80);

    if (DRAG_DROP_TABS.has(activeTab)) {
      deps.bindDragAndDrop?.();
    }
    if (activeTab === "my-team") {
      deps.bindMyTeamSpiderShells?.();
    }
    if (activeTab === "database") {
      deps.bindRecordMiniRadarShells?.();
      deps.scheduleDatabaseAutoLoad?.();
      if (deps.isAdvancedDatabaseMode?.()) {
        deps.loadImportHistory?.();
      }
    }
    if (deps.shouldFocusProfileModal?.(state.selectedRecordId)) {
      deps.focusProfileModal?.();
      deps.queueProfileModalFocus?.(state.selectedRecordId);
    }
    if (state.selectedRecordId && deps.normalizeProfileTab?.(state.profileTab) === "overview") {
      deps.queueProfileHydration?.(state.selectedRecordId);
    }
    if (activeTab === "database") {
      deps.scheduleDatabaseWorkerPrewarm?.(1200);
    }

    return { status: "updated", tab: activeTab };
  }

  return {
    run,
  };
}
