export function createScheduleLayout({
  getPlannerVisibleMonthCount, getState, isPlannerActive, render, renderer, ui, viewState, win,
}) {
  let plannerResizeTimer = 0;
  let plannerLayoutSyncFrame = 0;
  let plannerLayoutSyncTimer = 0;

  function clearPlannerLayoutSync() {
    if (plannerLayoutSyncFrame) {
      win.cancelAnimationFrame?.(plannerLayoutSyncFrame);
      plannerLayoutSyncFrame = 0;
    }
    if (plannerLayoutSyncTimer) {
      win.clearTimeout?.(plannerLayoutSyncTimer);
      plannerLayoutSyncTimer = 0;
    }
  }

  function getPlannerLayoutWidth() {
    const grid = ui.schedulePlannerGrid;
    return (
      Number(grid?.clientWidth) ||
      Number(grid?.parentElement?.clientWidth) ||
      Number(ui.scheduleWorkspace?.clientWidth) ||
      0
    );
  }

  function getExpectedPlannerVisibleMonthCount() {
    const layoutWidth = getPlannerLayoutWidth();
    if (!layoutWidth || typeof renderer.getPlannerMonthCountForWidth !== "function") {
      return getPlannerVisibleMonthCount();
    }
    return renderer.getPlannerMonthCountForWidth(layoutWidth);
  }

  function runPlannerLayoutSync() {
    plannerLayoutSyncFrame = 0;
    plannerLayoutSyncTimer = 0;
    const state = getState();
    if (!isPlannerActive() || state?.viewMode !== "planner" || viewState.plannerNoteDate || viewState.plannerMenu) {
      return;
    }
    if (getExpectedPlannerVisibleMonthCount() !== getPlannerVisibleMonthCount()) {
      render();
    }
  }

  function schedulePlannerLayoutSync() {
    clearPlannerLayoutSync();
    const state = getState();
    if (!isPlannerActive() || state?.viewMode !== "planner") {
      return;
    }
    if (typeof win.requestAnimationFrame === "function") {
      plannerLayoutSyncFrame = win.requestAnimationFrame(() => {
        plannerLayoutSyncFrame = 0;
        plannerLayoutSyncFrame =
          typeof win.requestAnimationFrame === "function"
            ? win.requestAnimationFrame(runPlannerLayoutSync)
            : 0;
        if (!plannerLayoutSyncFrame) {
          runPlannerLayoutSync();
        }
      });
      return;
    }
    plannerLayoutSyncTimer = win.setTimeout?.(runPlannerLayoutSync, 0) || 0;
    if (!plannerLayoutSyncTimer) {
      runPlannerLayoutSync();
    }
  }

  function handleScheduleResize() {
    const state = getState();
    if (!isPlannerActive() || state?.viewMode !== "planner") {
      return;
    }
    if (plannerResizeTimer) {
      win.clearTimeout?.(plannerResizeTimer);
    }
    plannerResizeTimer = win.setTimeout?.(() => {
      plannerResizeTimer = 0;
      // Closing the overlay refreshes the layout without losing focus or a draft.
      if (!viewState.plannerNoteDate && !viewState.plannerMenu) {
        render();
      }
    }, 120) || 0;
    if (!plannerResizeTimer && !viewState.plannerNoteDate && !viewState.plannerMenu) {
      render();
    }
  }

  return {
    clearPlannerLayoutSync, getExpectedPlannerVisibleMonthCount, handleScheduleResize,
    schedulePlannerLayoutSync,
  };
}
