export function createPresentationLeaderboardRefresh(editor) {
  const { win, canViewLeaderboard, getLeaderboardSnapshot, state, view } = editor;

  let leaderboardRefreshTimer = 0;

  function mayViewLeaderboard() {
    try {
      return Boolean(canViewLeaderboard());
    } catch {
      return false;
    }
  }

  function readLeaderboardSnapshot() {
    if (!mayViewLeaderboard()) return { status: "unavailable", standings: [] };
    try {
      return getLeaderboardSnapshot() || { status: "loading", standings: [] };
    } catch {
      return { status: "error", requestError: "Leaderboard could not load.", standings: [] };
    }
  }

  function clearLeaderboardRefresh() {
    if (leaderboardRefreshTimer && typeof win?.clearTimeout === "function") {
      win.clearTimeout(leaderboardRefreshTimer);
    }
    leaderboardRefreshTimer = 0;
  }

  function scheduleLeaderboardRefresh(model = {}) {
    const isWaiting = model.slides?.some((slide) => (
      slide.type === "leaderboard"
      && ["idle", "loading"].includes(String(slide.leaderboard?.status || "loading"))
    ));
    if (!isWaiting) {
      clearLeaderboardRefresh();
      view.leaderboardRefreshAttempts = 0;
      return;
    }
    if (leaderboardRefreshTimer || view.leaderboardRefreshAttempts >= 20 || typeof win?.setTimeout !== "function") return;
    leaderboardRefreshTimer = win.setTimeout(() => {
      leaderboardRefreshTimer = 0;
      view.leaderboardRefreshAttempts += 1;
      if (state.isOpen) editor.stage.render();
    }, 250);
  }

  return {
    mayViewLeaderboard, readLeaderboardSnapshot, clearLeaderboardRefresh,
    scheduleLeaderboardRefresh,
  };
}
