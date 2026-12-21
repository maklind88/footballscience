export function createScheduleClickTimers({ viewState, win }) {
  let plannerClickTimer = 0;
  let pendingPlannerClick = null;

  function clearPlannerClickTimer() {
    if (plannerClickTimer) {
      win.clearTimeout?.(plannerClickTimer);
      plannerClickTimer = 0;
    }
    pendingPlannerClick = null;
  }

  function flushPlannerSingleClick() {
    if (!pendingPlannerClick) {
      return;
    }
    const action = pendingPlannerClick.action;
    clearPlannerClickTimer();
    action();
  }

  function schedulePlannerSingleClick(action, key = "") {
    if (pendingPlannerClick && pendingPlannerClick.key !== key) {
      flushPlannerSingleClick();
    } else {
      clearPlannerClickTimer();
    }
    pendingPlannerClick = { action, key };
    plannerClickTimer = win.setTimeout?.(() => {
      plannerClickTimer = 0;
      pendingPlannerClick = null;
      action();
    }, 180) || 0;
    if (!plannerClickTimer) {
      pendingPlannerClick = null;
      action();
    }
  }

  function suppressNextPlannerClick() {
    viewState.suppressPlannerClick = true;
    win.setTimeout?.(() => {
      viewState.suppressPlannerClick = false;
    }, 0);
  }

  return {
    clearPlannerClickTimer, flushPlannerSingleClick, schedulePlannerSingleClick, suppressNextPlannerClick,
  };
}
