import { createSquadIdpStatusFeed } from "./squad-idp-status-feed.mjs";
import { createSquadPlayerActivityFeed } from "./squad-player-activity-feed.mjs";
import { replaceSquadHistoryPanel } from "./squad-profile-history-renderer.mjs";
import { createSquadTrainingAvailabilityCard } from "./squad-profile-training-availability.mjs";
import { createSquadPlayerWellnessMount } from "./squad-player-wellness.mjs";
import { createSquadPlayerPerformanceMount } from "./squad-player-performance.mjs";

export function createPlayerProfileFeeds({
  deps, win, ui, getProfilesState, getNow, getEditScope, getSelectedPlayerProfile, getSelectedArchiveSeason, getPlayerTrainingAvailability,
}) {
  const mountPlayerWellness = createSquadPlayerWellnessMount({
    getCurrentUser: deps.getCurrentPlatformUser,
    getTeamId: () => deps.getPlatformTeamDisplayTeam?.(
      deps.getCurrentPlatformUser?.(), deps.getPlatformStructureState?.()
    )?.id,
    getAccessToken: deps.getPlatformApiAccessToken,
    fetchImpl: deps.fetchRef,
  });

  const mountPlayerPerformance = createSquadPlayerPerformanceMount({
    getCurrentUser: deps.getCurrentPlatformUser,
    getScope: getEditScope,
    getTeamId: (user) => user.teamId || user.team_id
      || deps.getPlatformTeamDisplayTeam?.(user, deps.getPlatformStructureState?.())?.id,
    getAccessToken: deps.getPlatformApiAccessToken,
    fetchImpl: deps.fetchRef,
  });

  const trainingAvailabilityCard = createSquadTrainingAvailabilityCard({
    getToday: () => deps.formatDateValue?.(new Date()) || getNow().slice(0, 10),
    getHistory: (playerId, dateValue) => {
      const archivedAt = getSelectedPlayerProfile()?.archivedAt;
      return getPlayerTrainingAvailability(playerId, dateValue, {
        includeTrainingAvailabilityHistory: true,
        archiveEndDate: archivedAt ? deps.formatDateValue?.(new Date(archivedAt)) : undefined,
      }).history || [];
    },
  });

  const historyFeed = createSquadPlayerActivityFeed({
    getScope: () => {
      const user = deps.getCurrentPlatformUser?.();
      return user?.id ? JSON.stringify([getEditScope(), user.role, user.status]) : "";
    },
    getAuthToken: deps.getPlatformApiAccessToken,
    onChange: updateActivityHistory,
  });

  function wireActivityHistoryControls(panel) {
    panel?.querySelector("[data-squad-history-more]")?.addEventListener("click", historyFeed.loadOlder);
    panel?.querySelector("[data-squad-history-retry]")?.addEventListener("click", historyFeed.retry);
  }

  function updateActivityHistory(playerId) {
    const workspace = ui.playerProfilesWorkspace;
    const panel = workspace?.querySelector(".squad-profile-history");
    if (!panel || workspace.closest("[hidden]")
      || !workspace.closest("[data-workspace-view]")?.classList.contains("is-active")) return;
    const player = getSelectedPlayerProfile();
    if (player?.id !== playerId) return;
    const markup = deps.squadProfileSupportRenderer.renderHistoryPanel(player, historyFeed.snapshot(playerId));
    wireActivityHistoryControls(replaceSquadHistoryPanel(panel, markup));
  }

  const idpStatusFeed = createSquadIdpStatusFeed({
    getScope: () => deps.canViewIdp?.() && deps.getCurrentPlatformUser?.()?.id ? getEditScope() : "",
    getAuthToken: deps.getPlatformApiAccessToken,
    getSquadState: getProfilesState,
    onUpdate: updateRosterIdpCells,
  });

  function updateRosterIdpCells() {
    const workspace = ui.playerProfilesWorkspace;
    if (!workspace?.closest?.('[data-workspace-view="player-profiles"]')?.classList.contains("is-active")) return;
    const statuses = idpStatusFeed.getStatuses();
    const players = new Map((getProfilesState()?.players || []).map((player) => [player.id, player]));
    for (const row of workspace.querySelectorAll(".squad-player-row")) {
      const player = players.get(row.dataset.playerProfileSelect);
      const cell = row.querySelector(".squad-table-idp");
      if (!player || !cell) continue;
      const status = statuses.get(player.id) || "";
      if (cell.firstElementChild?.dataset.squadIdpStatus === status) continue;
      const linkHadFocus = cell.contains(win.document?.activeElement);
      cell.innerHTML = deps.squadRosterRenderer.renderIdpCell(player, status);
      if (linkHadFocus) (cell.querySelector("a") || row).focus({ preventScroll: true });
    }
  }

  win.addEventListener?.("pageshow", (event) => {
    const workspace = ui.playerProfilesWorkspace;
    const view = workspace?.closest?.("[data-workspace-view]");
    if (event.persisted && view?.classList.contains("is-active") && !workspace.closest("[hidden]")) {
      if (view.dataset.workspaceView === "player-profiles") void idpStatusFeed.refresh({ force: true });
      const performance = ui.playerProfilesWorkspace.querySelector("[data-squad-performance]");
      const player = getSelectedPlayerProfile();
      if (performance) mountPlayerPerformance(performance, player?.id, player?.archivedAt, getSelectedArchiveSeason?.(player));
    }
  });

  return {
    historyFeed,
    idpStatusFeed,
    mountPlayerPerformance,
    mountPlayerWellness,
    trainingAvailabilityCard,
    wireActivityHistoryControls,
  };
}
