import { bindPlatformVideoInteractions } from "../modules/platform/video-interactions.mjs";

const noop = () => {};
const asyncNoop = async () => {};

function callAsync(fn, ...args) {
  try {
    const result = typeof fn === "function" ? fn(...args) : null;
    if (result && typeof result.catch === "function") {
      result.catch(() => {});
    }
  } catch {
    // Global lifecycle handlers should never block app boot.
  }
}

export function bindPlatformGlobalRuntimeEvents(deps = {}) {
  const documentRef = deps.documentRef;
  const win = deps.win;
  const ui = deps.ui || {};
  if (!documentRef || !win) return;
  bindPlatformVideoInteractions(win);

  const getHubState = typeof deps.getHubState === "function" ? deps.getHubState : () => null;
  const getCurrentPlatformUser = deps.getCurrentPlatformUser || (() => null);
  const getCentralStateBridge = deps.getCentralStateBridge || (() => null);
  const setMedicalPlayerModalOpen = deps.setMedicalPlayerModalOpen || noop;
  const setMedicalPlayerModalTab = deps.setMedicalPlayerModalTab || noop;
  const setPlayerProfilesState = deps.setPlayerProfilesState || noop;
  const setScoutingState = deps.setScoutingState || noop;
  const setTransferRoomState = deps.setTransferRoomState || noop;
  const setHubActiveWorkspaceId = deps.setHubActiveWorkspaceId || ((workspaceId) => {
    const hubState = getHubState();
    if (hubState) hubState.activeWorkspaceId = workspaceId;
  });
  const setTimeoutRef = typeof win.setTimeout === "function" ? win.setTimeout.bind(win) : setTimeout;

  let firstReady = true;
  let pendingReload = null;
  let initialShell = null;
  const isIdp = () => getHubState()?.activeWorkspaceId === "idp" && !documentRef.hidden;
  function workspaceReadScope() {
    const user = getCurrentPlatformUser();
    const scope = getCentralStateBridge()?.getReadScope?.();
    if (!scope || !user?.id || user.status === "paused" || user.playerOnly || user.staffIdentityUnknown) return "";
    // Read scope covers the account, organization, club, team and role.
    return JSON.stringify([scope, user.id, user.role, user.status, user.clubId, user.teamId, win.platformAuthStore?.canPreviewWorkspaces?.(user)]);
  }

  function requestReadyReload() {
    const initial = firstReady;
    firstReady = false;
    const reload = () => deps.requestCentralizedAppStateReload?.();
    if (pendingReload && isIdp() && pendingReload.scope === workspaceReadScope()) return;
    pendingReload?.cancel();
    // Only the first local rebuild competes with the initial dashboard request.
    // Until IDP has started that request, keep Squad available for its fallback.
    if (!initial || !isIdp() || !win.requestAnimationFrame ||
        !ui.idpWorkspace?.querySelector?.(".idp-shell.is-overview-mode")) return reload();

    const readScope = workspaceReadScope();
    if (!readScope) return reload();
    let frame;
    const cancel = () => {
      win.cancelAnimationFrame(frame);
      win.clearTimeout(timer);
      pendingReload = null;
    };
    const finish = () => {
      cancel();
      if (workspaceReadScope() === readScope) reload();
    };
    const waitForDashboard = () => {
      if (!isIdp()) return finish();
      // Leave a paint between completion of the list and rebuilding other workspaces.
      frame = win.requestAnimationFrame(ui.idpWorkspace.querySelector(".idp-notice.is-loading")
        ? waitForDashboard : finish);
    };
    const timer = setTimeoutRef(finish, 1000);
    frame = win.requestAnimationFrame(waitForDashboard);
    pendingReload = { cancel, scope: readScope };
  }

  deps.workspaceModuleRuntimeController?.bindWorkspaceModuleEvents?.();

  documentRef.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (event.defaultPrevented || event.target?.closest?.("dialog[open]"))) return;
    const key = String(event.key || "").toLowerCase();
    if (key === "enter" && deps.isSimulatorIntroActive?.() && !deps.isEditableKeyboardTarget?.(event.target)) {
      event.preventDefault();
      deps.launchGameSimulatorFromIntro?.();
      return;
    }
    if (event.key === "Escape" && deps.isProfileMenuOpen?.()) {
      deps.setProfileMenuOpen?.(false);
      ui.profileMenuButton?.focus?.();
    }
    if (event.key === "Escape" && deps.getMedicalPlayerModalOpen?.()) {
      setMedicalPlayerModalOpen(false);
      setMedicalPlayerModalTab("availability");
      deps.renderMedicalTeamWorkspace?.();
    }
    if (event.key === "Escape" && deps.getPlayerProfileModalOpen?.()) {
      deps.closePlayerProfileModal?.();
    }
    if (event.key === "Escape" && deps.getPlayerProfileNewPlayerModalOpen?.()) {
      deps.closePlayerProfileNewPlayerModal?.();
    }
    if (event.key === "Escape" && deps.getPeriodizationOverlayState?.().open) {
      deps.setPeriodizationOverlayState?.({ open: false, mode: "view" });
      deps.renderPeriodizationWorkspace?.();
    }
    if (event.key === "Escape" && deps.hasActiveMetricTooltip?.()) {
      deps.hideMetricTooltip?.({ force: true });
    }
  });

  documentRef.querySelectorAll?.(".hub-rail-button").forEach((button) => {
    button.addEventListener("click", () => {
      deps.setActiveWorkspace?.(button.dataset.openWorkspace);
    });
  });

  win.addEventListener("blur", () => {
    deps.setProfileMenuOpen?.(false);
  });

  let lastScope = "";
  const editing = () => deps.shouldDeferCentralizedAppStateReload?.()
    ?? (win.footballScienceOverlayStability?.hasActiveOverlay?.() === true);
  function deferViewRefresh(options) {
    if (!editing()) return false;
    deps.setCentralizedAppStateReloadPending?.(true, options);
    return true;
  }
  function refreshSetPieces() {
    if (getHubState()?.activeWorkspaceId === "set-pieces-room" && deferViewRefresh({ refreshSetPieces: true })) return;
    deps.reloadSetPiecesRoomFromStorage?.();
  }
  win.addEventListener("platform:user-change", (event) => {
    const initial = initialShell;
    initialShell = null;
    deps.syncPlatformUserFromAuth?.();
    const previousScope = lastScope;
    lastScope = workspaceReadScope();
    deps.syncAccountMenu?.();
    deps.setProfileMenuOpen?.(false);
    if (getCurrentPlatformUser()) {
      deps.startDashboardPresenceRuntime?.();
    } else {
      deps.stopDashboardPresenceRuntime?.();
    }
    const hydrated = getCurrentPlatformUser() && getCentralStateBridge()?.isHydrated?.();
    // Profile refreshes can notify more than once after the same central read.
    // Account chrome was updated above. Coalesce only the identical pending rebuild.
    if (pendingReload && hydrated && isIdp() && pendingReload.scope === workspaceReadScope()) return;
    pendingReload?.cancel();
    // A renewed session can be announced before the central read completes.
    // Rebuilding the workspace chrome would also replace the dialog in that case.
    if (lastScope && lastScope === previousScope && editing()) {
      if (hydrated) deps.requestCentralizedAppStateReload?.();
      return;
    }
    if (hydrated) {
      deps.reloadCentralizedAppStateFromStorage?.({ refreshSetPieces: !lastScope || lastScope !== previousScope });
      return;
    }
    const hubState = getHubState();
    // The initial reveal repeats the same user event after the hub rendered.
    // Keep other subscribers informed and always honor new reads or users.
    if (initial && event?.detail?.initialShell && event.detail.user === initial.user &&
        initial.user === getCurrentPlatformUser() && initial.workspace === hubState?.activeWorkspaceId &&
        initial.scope === workspaceReadScope()) return;
    if (hubState) {
      if (!getCurrentPlatformUser()) {
        setHubActiveWorkspaceId("home");
      }
      deps.renderWorkspaceChrome?.();
    }
    deps.scheduleDashboardLoginPopups?.();
  });

  win.addEventListener("footballscience:central-state-partial", (event) => {
    pendingReload?.cancel();
    // Refresh verified reads; only Sessions' scoped journal can resume from its own read proof.
    deps.requestCentralizedAppStateReload?.();
    deps.refreshDataSafetyStatus?.();
    const readKeys = event.detail?.readKeys || [];
    if (readKeys.includes("football-session-planner-v3") && getCentralStateBridge()?.isKeyHydrated?.("football-session-planner-v3")) {
      callAsync(deps.retryCentral || asyncNoop, { readKeys });
    }
  });

  win.addEventListener("footballscience:central-state-ready", () => {
    const dataSafetyRuntimeStatus = deps.getDataSafetyRuntimeStatus?.();
    if (dataSafetyRuntimeStatus) {
      dataSafetyRuntimeStatus.lastError = "";
    }
    deps.retryCentral?.();
    deps.flushCentralStateWrites?.();
    deps.startDashboardPresenceRuntime?.();
    callAsync(deps.refreshDashboardPresence || asyncNoop, { forceRender: true });
    requestReadyReload();
    deps.refreshDataSafetyStatus?.();
  });

  documentRef.addEventListener("close", () => {
    deps.flushDeferredCentralizedAppStateReload?.();
  }, true);
  for (const type of ["focusout", "pointerup", "pointercancel", "dragend", "reset", "toggle"]) {
    documentRef.addEventListener(type, () => {
      setTimeoutRef(deps.flushDeferredCentralizedAppStateReload || noop, 180);
    }, true);
  }

  win.addEventListener("offline", () => deps.refreshDataSafetyStatus?.());

  win.addEventListener("online", () => {
    // Reconnect is an explicit recovery trigger; obtain current read proof before replay.
    callAsync(deps.refreshCentralStateFromSource || asyncNoop, "online", { force: true });
    deps.refreshDataSafetyStatus?.();
  });

  win.addEventListener("focus", () => {
    deps.applyPlatformThemeByTime?.();
    deps.markDashboardPresenceActivity?.();
    deps.startDashboardPresenceRuntime?.();
    callAsync(deps.pushDashboardPresence || asyncNoop, "online");
    callAsync(deps.refreshDashboardPresence || asyncNoop, { forceRender: true });
    deps.queueDashboardChatCurrentViewRefresh?.({ delayMs: 250 });
    deps.refreshCentralStateFromSource?.("focus");
    setTimeoutRef(deps.flushDeferredCentralizedAppStateReload || noop, 180);
  });
  win.addEventListener("blur", () => {
    callAsync(deps.pushDashboardPresence || asyncNoop, "away", { force: true });
  });

  documentRef.addEventListener("visibilitychange", () => {
    if (documentRef.visibilityState !== "visible") {
      callAsync(deps.pushDashboardPresence || asyncNoop, "away", { force: true });
      deps.pauseDashboardPresenceRuntime?.();
      deps.renderDashboardChatWidget?.();
      return;
    }
    deps.applyPlatformThemeByTime?.();
    deps.markDashboardPresenceActivity?.();
    deps.startDashboardPresenceRuntime?.();
    callAsync(deps.pushDashboardPresence || asyncNoop, "online");
    callAsync(deps.refreshDashboardPresence || asyncNoop, { forceRender: true });
    if (documentRef.visibilityState !== "visible") {
      return;
    }
    deps.queueDashboardChatCurrentViewRefresh?.({ delayMs: 250 });
    deps.refreshCentralStateFromSource?.("visibility");
    setTimeoutRef(deps.flushDeferredCentralizedAppStateReload || noop, 180);
  });

  ["pointerdown", "keydown", "mousemove", "touchstart"].forEach((eventName) => {
    documentRef.addEventListener(
      eventName,
      () => {
        deps.markDashboardPresenceActivity?.();
      },
      { passive: true }
    );
  });

  deps.centralAppStateReloadService?.startCentralStateRefreshTimer?.();
  win.addEventListener("storage", (event) => {
    if (deps.isDataSafetyProtectedStorageKey?.(event.key)) {
      deps.queueDataSafetyStatusRefresh?.();
      if (event.key === deps.sessionPlannerStorageKey) {
        deps.queueDataSafetySnapshot?.("cross-tab-update");
      }
      if (event.key === deps.setPiecesRoomStorageKey) {
        const bridge = getCentralStateBridge();
        if (bridge?.refreshSetPiecesLocalView) {
          Promise.resolve(bridge.refreshSetPiecesLocalView()).then((refreshed) => {
            if (refreshed) refreshSetPieces();
          }).catch(() => {});
          deps.queueDataSafetySnapshot?.("cross-tab-update");
          deps.refreshCentralStateFromSource?.("storage");
          return;
        }
        if (typeof event.newValue === "string") {
          getCentralStateBridge()?.setCachedValue?.(event.key, event.newValue, {
            source: "cross-tab",
            durable: true,
            serverBacked: false,
          });
        } else {
          getCentralStateBridge()?.removeCachedValue?.(event.key);
        }
        deps.queueDataSafetySnapshot?.("cross-tab-update");
        refreshSetPieces();
        return;
      }
    }
    if (event.key === deps.dashboardChatStorageKey) {
      deps.clearDashboardChatRuntimeMessages?.();
      deps.purgeDashboardDeletedMessagesFromStorage?.();
      deps.renderDashboardChatWidget?.();
      deps.syncDashboardChatWidgetNotificationCursor?.();
      deps.platformNavigationController?.renderTopIconMenu?.();
      return;
    }
    if (event.key === deps.dashboardChatDeletedMessageIdsStorageKey) {
      deps.purgeDashboardDeletedMessagesFromStorage?.();
      deps.renderDashboardChatWidget?.();
      deps.syncDashboardChatWidgetNotificationCursor?.();
      deps.platformNavigationController?.renderTopIconMenu?.();
      return;
    }
    const isDashboardRefreshKey =
      event.key === deps.dashboardTaskStorageKey ||
      event.key === deps.dashboardNotificationSeenStorageKey ||
      event.key === deps.dashboardPresentationStorageKey ||
      event.key === deps.playerProfilesStorageKey ||
      event.key === deps.scoutingStorageKey ||
      event.key === deps.transferRoomStorageKey;
    if (!isDashboardRefreshKey) return;

    const hubState = getHubState();
    if (event.key === deps.playerProfilesStorageKey) {
      if (["medical-team", "player-profiles", "transfer-room"].includes(hubState?.activeWorkspaceId) && deferViewRefresh()) return;
      setPlayerProfilesState(deps.readPlayerProfilesState?.());
      if (hubState?.activeWorkspaceId === "transfer-room") {
        deps.syncTransferRoomLinkedState?.({ render: true });
        return;
      }
      if (hubState?.activeWorkspaceId === "medical-team") {
        deps.renderMedicalTeamWorkspace?.();
        return;
      }
      if (hubState?.activeWorkspaceId === "player-profiles") {
        deps.renderPlayerProfilesWorkspace?.();
        return;
      }
    }
    if (event.key === deps.scoutingStorageKey && hubState?.activeWorkspaceId === "transfer-room") {
      if (deferViewRefresh()) return;
      setScoutingState(deps.readScoutingState?.());
      deps.syncTransferRoomLinkedState?.({ render: true });
      return;
    }
    if (event.key === deps.scoutingStorageKey && hubState?.activeWorkspaceId === "scouting") {
      if (deferViewRefresh()) return;
      const currentScoutingState = deps.getScoutingState?.();
      setScoutingState(deps.preserveScoutingTransientUiState?.(deps.readScoutingState?.(), currentScoutingState));
      deps.renderScoutingWorkspace?.();
      return;
    }
    if (event.key === deps.transferRoomStorageKey && hubState?.activeWorkspaceId === "transfer-room") {
      if (deferViewRefresh()) return;
      setTransferRoomState(deps.readTransferRoomState?.());
      deps.renderTransferRoomWorkspace?.();
      return;
    }
    if (hubState?.activeWorkspaceId === "home") {
      deps.markDashboardHomeSeenForCurrentUser?.();
      if (!deferViewRefresh()) deps.renderDashboardCards?.();
    }
    deps.platformNavigationController?.renderTopIconMenu?.();
  });

  win.addEventListener("pagehide", () => {
    callAsync(deps.pushDashboardPresence || asyncNoop, "away");
    if (deps.clearCentralStateWriteTimer?.()) {
      deps.flushCentralStateWrites?.();
    }
    deps.flushQueuedDataSafetySnapshot?.("pagehide");
  });

  documentRef.addEventListener("click", (event) => {
    if (!ui.profileMenu || !deps.isProfileMenuOpen?.()) {
      return;
    }
    if (event.target.closest(".platform-account-menu")) {
      return;
    }
    deps.setProfileMenuOpen?.(false);
  });

  deps.refreshDataSafetyStatus?.();
  deps.initializeWorkspaceHub?.();
  lastScope = workspaceReadScope();
  const workspace = getHubState()?.activeWorkspaceId;
  if ((workspace === "home" || workspace === "idp") && !getCentralStateBridge()?.isHydrated?.()) {
    const scope = workspaceReadScope();
    if (scope) initialShell = { workspace, scope, user: getCurrentPlatformUser() };
  }
  if (getCurrentPlatformUser() && getCentralStateBridge()?.isHydrated?.()) {
    deps.retryCentral?.();
    callAsync(deps.flushCentralStateWrites || asyncNoop);
    requestReadyReload();
    deps.refreshDataSafetyStatus?.();
  }
  deps.startDashboardPresenceRuntime?.();
  if (getHubState()?.activeWorkspaceId === "game-simulator") {
    deps.queueGameSimulatorControllersLoad?.();
    deps.renderSimulator?.();
    deps.startSimulatorAnimationLoop?.();
  }
}
