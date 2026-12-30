import { refreshStaticWorkspaceTopCards } from "../modules/platform/workspace-top-card.mjs";
import { platformSidebarMoreOrder } from "./workspace-defaults.mjs";

export function createWorkspaceShellController(deps = {}) {
  const {
    applyUserAvatar = () => {},
    closeDashboardModal = () => {},
    defaultHubState = { workspaces: [] },
    documentRef = globalThis.document,
    formatUserName = () => "",
    getAccessibleWorkspacePool = () => [],
    getDashboardDateLabel = () => "",
    getHubState = () => null,
    getSafeWorkspaceId = (workspaceId) => workspaceId,
    getFirstAccessibleWorkspaceId = () => "home",
    getUi = () => ({}),
    getWorkspaceById = () => null,
    getWorkspaceIdFromUrl = () => "",
    getWorkspaceViewId = (workspaceId) => workspaceId,
    hydrateWorkspaceModuleState = () => {},
    markDashboardHomeSeenForCurrentUser = () => {},
    onLeavePlayerProfiles = () => {},
    onLeaveStaff = () => {},
    pauseSimulatorForWorkspaceSwitch = () => {},
    platformNavigationController = {},
    queueCriticalWorkspacePreloads = () => {},
    queueDashboardChatStylesheetLoad = () => {},
    queueWorkspaceModulePreload = () => {},
    readRememberedWorkspaceId = () => "",
    readWorkspaceHubState = () => null,
    rememberActiveWorkspaceId = () => {},
    renderDashboardCards = () => {},
    renderDashboardChatWidget = () => {},
    renderWorkspaceByViewId = () => {},
    repairWorkspaceState = (state) => state,
    scheduleDashboardLoginPopups = () => {},
    setHubState = () => {},
    startPlatformThemeScheduler = () => {},
    stopSimulatorAnimationLoop = () => {},
    syncAccountMenu = () => {},
    syncDashboardChatWidgetNotificationCursor = () => {},
    syncPlatformAutosaveStatusVisibility = () => {},
    syncPlatformUserFromAuth = () => null,
    unmountLeaderboardHome = () => true,
    win = globalThis,
    workspaceHubDefaultActiveWorkspaceId = "home",
  } = deps;
  let workspaceHistoryBound = false;
  let pendingMoreLink = null;

  function createWorkspaceHistoryUrl(workspaceId) {
    const safeWorkspaceId = String(workspaceId || "").trim();
    if (!safeWorkspaceId || !win?.location?.href) return "";
    try {
      const nextUrl = new URL(win.location.href);
      nextUrl.searchParams.set("workspace", safeWorkspaceId);
      nextUrl.searchParams.delete("space");
      return nextUrl.toString();
    } catch {
      return "";
    }
  }

  function createWorkspaceHistoryState(workspaceId) {
    return {
      ...(win?.history?.state && typeof win.history.state === "object" ? win.history.state : {}),
      footballScienceWorkspaceId: String(workspaceId || "").trim(),
    };
  }

  function replaceWorkspaceHistory(workspaceId) {
    const nextUrl = createWorkspaceHistoryUrl(workspaceId);
    if (!nextUrl || !win?.history?.replaceState) return;
    try {
      win.history.replaceState(createWorkspaceHistoryState(workspaceId), "", nextUrl);
    } catch {}
  }

  function pushWorkspaceHistory(workspaceId) {
    const nextUrl = createWorkspaceHistoryUrl(workspaceId);
    if (!nextUrl || !win?.history?.pushState) return;
    try {
      win.history.pushState(createWorkspaceHistoryState(workspaceId), "", nextUrl);
    } catch {}
  }

  function bindWorkspaceHistoryNavigation() {
    if (workspaceHistoryBound || !win?.addEventListener) return;
    workspaceHistoryBound = true;
    win.addEventListener("popstate", (event) => {
      const stateWorkspaceId = String(event?.state?.footballScienceWorkspaceId || "").trim();
      const nextWorkspaceId = getSafeWorkspaceId(stateWorkspaceId || getWorkspaceIdFromUrl()) || getHubState()?.activeWorkspaceId;
      if (!nextWorkspaceId) return;
      setActiveWorkspace(nextWorkspaceId, { skipHistory: true });
    });
  }

  // On a cold start the shell can render before department and personal rules arrive.
  // Recheck once on the refreshed hub, never after a navigation or a scope change.
  function resumeMoreLink(hubState) {
    if (!pendingMoreLink) return false;
    const bridge = win.footballScienceCentralState;
    const { workspaceId, scope } = pendingMoreLink;
    if (bridge?.getReadScope?.() !== scope) {
      pendingMoreLink = null;
      return false;
    }
    if (!bridge.isHydrated()) return false;
    pendingMoreLink = null;
    if (bridge.getStatus?.().lastFetchedScope !== scope || getSafeWorkspaceId(workspaceId, hubState) !== workspaceId) return false;
    return setActiveWorkspace(workspaceId, { replaceHistory: true });
  }

  function renderWorkspaceChrome() {
    let hubState = getHubState();
    if (!hubState) return;
    const ui = getUi();
    const currentUser = syncPlatformUserFromAuth();
    hubState = repairWorkspaceState(hubState);
    setHubState(hubState);
    if (resumeMoreLink(hubState)) return;
    const workspacePool =
      Array.isArray(hubState.workspaces) && hubState.workspaces.length
        ? hubState.workspaces
        : defaultHubState.workspaces;
    const accessibleWorkspacePool = getAccessibleWorkspacePool();
    const activeWorkspace =
      getWorkspaceById(hubState.activeWorkspaceId) ??
      accessibleWorkspacePool[0] ??
      workspacePool[0];
    if (activeWorkspace && hubState.activeWorkspaceId !== activeWorkspace.id) {
      hubState.activeWorkspaceId = activeWorkspace.id;
    }
    const activeViewId = getWorkspaceViewId(activeWorkspace.id);
    if (activeViewId !== "staff") onLeaveStaff();
    hydrateWorkspaceModuleState(activeWorkspace.id);
    syncPlatformAutosaveStatusVisibility(activeWorkspace.id);
    documentRef.body.dataset.appReady = "true";
    documentRef.body.dataset.activeWorkspace = activeWorkspace.id;
    documentRef.body.dataset.userRole = String(currentUser?.role || "guest").trim().toLowerCase() || "guest";
    ui.hubShell?.classList.toggle("is-sidebar-collapsed", hubState.sidebarCollapsed);
    if (ui.workspaceTitle) ui.workspaceTitle.textContent = activeWorkspace.title || "Football Science";
    if (ui.workspaceMeta) ui.workspaceMeta.textContent = "";
    if (ui.workspaceStatus) ui.workspaceStatus.textContent = activeWorkspace.status;
    if (ui.coachName) ui.coachName.textContent = currentUser ? formatUserName(currentUser) : hubState.profile.name;
    if (ui.coachRole) ui.coachRole.textContent = currentUser?.title ?? hubState.profile.role;
    applyUserAvatar(ui.coachAvatar, currentUser);
    ui.profileMenuButton?.classList.toggle("is-active", activeWorkspace.id === "my-profile");
    syncAccountMenu(currentUser);
    refreshStaticWorkspaceTopCards(documentRef);
    if (ui.dashboardDate) ui.dashboardDate.textContent = getDashboardDateLabel();
    if (ui.dashboardGreeting) {
      ui.dashboardGreeting.textContent = `Welcome back, ${currentUser?.firstName ?? hubState.profile.shortName}.`;
    }
    if (activeWorkspace.id === "home") {
      markDashboardHomeSeenForCurrentUser();
    } else {
      unmountLeaderboardHome();
      closeDashboardModal(false);
    }
    platformNavigationController.renderWorkspaceList?.();
    platformNavigationController.renderTopIconMenu?.();
    platformNavigationController.renderWorkspaceQuickSwitch?.(activeWorkspace.id);
    if (activeWorkspace.id === "home") renderDashboardCards();
    renderDashboardChatWidget();
    syncDashboardChatWidgetNotificationCursor();
    documentRef
      .querySelectorAll(".workspace-view")
      .forEach((view) => view.classList.toggle("is-active", view.dataset.workspaceView === activeViewId));
    documentRef
      .querySelectorAll("[data-open-workspace]")
      .forEach((trigger) => trigger.classList.toggle("is-active", trigger.dataset.openWorkspace === activeWorkspace.id));
    if (activeViewId === "placeholder") {
      platformNavigationController.renderPlaceholderWorkspace?.();
    } else {
      renderWorkspaceByViewId(activeViewId);
    }
    stopSimulatorAnimationLoop();
  }

  // A Home summary carries no clinical records. Resolve the full protected
  // read before constructing any workspace that consumes player status.
  let navigationId = 0;
  let medicalRead;
  const medicalConsumers = new Set(["medical-team", "player-profiles", "session-planner", "performance-room"]);
  function setActiveWorkspace(workspaceId, options = {}) {
    pendingMoreLink = null;
    const intent = ++navigationId;
    const resolvedWorkspaceId = getSafeWorkspaceId(workspaceId) || getFirstAccessibleWorkspaceId(getHubState());
    const workspace = getWorkspaceById(resolvedWorkspaceId);
    if (!workspace) return;
    const hubState = getHubState();
    const previousWorkspaceId = hubState?.activeWorkspaceId;
    const targetWorkspaceId = workspace.id;
    const bridge = win?.footballScienceCentralState;
    const medical = "football-medical-team-v1";
    const targetViewId = getWorkspaceViewId(targetWorkspaceId);
    if (targetWorkspaceId !== "lift" && medicalConsumers.has(targetViewId) && bridge?.isReadDeferred?.(medical) &&
        (targetViewId === "medical-team" || !bridge.getHomeMedical?.()?.unavailable ||
          (!bridge.getStatus?.()?.lastError && getAccessibleWorkspacePool().some(item => item.id === "medical-team")))) {
      const scope = bridge.getReadScope();
      if (!medicalRead || medicalRead.scope !== scope) {
        const promise = bridge.hydrate({ keys: [medical], fresh: true }).catch(() => false);
        medicalRead = { scope, promise };
        promise.finally(() => { if (medicalRead?.promise === promise) medicalRead = null; });
      }
      medicalRead.promise.then(ok => {
        if (intent !== navigationId || scope !== bridge.getReadScope() ||
            previousWorkspaceId !== getHubState()?.activeWorkspaceId) return;
        if (ok && !bridge.isReadDeferred(medical)) setActiveWorkspace(workspaceId, options);
        else {
          if (options.skipHistory) replaceWorkspaceHistory(previousWorkspaceId);
          win.alert?.("Team availability could not be loaded. Please try again.");
        }
      });
      return false;
    }
    if (previousWorkspaceId === "home" && targetWorkspaceId !== "home" && unmountLeaderboardHome() === false) {
      if (options.skipHistory) replaceWorkspaceHistory(previousWorkspaceId);
      return false;
    }
    const scrollStability = win?.footballScienceOverlayStability;
    scrollStability?.captureWorkspace?.(previousWorkspaceId);
    scrollStability?.prepareWorkspaceRestore?.(targetWorkspaceId);
    if (previousWorkspaceId === "game-simulator" && targetWorkspaceId !== "game-simulator") {
      pauseSimulatorForWorkspaceSwitch();
      stopSimulatorAnimationLoop();
    }
    if (previousWorkspaceId === "player-profiles" && targetWorkspaceId !== "player-profiles") {
      onLeavePlayerProfiles();
    }
    if (targetViewId && targetViewId !== "scouting") {
      queueWorkspaceModulePreload(targetWorkspaceId);
    }
    hubState.activeWorkspaceId = targetWorkspaceId;
    // Navigation is device-local; it must not publish normalized shared settings.
    rememberActiveWorkspaceId(targetWorkspaceId);
    if (options.replaceHistory) {
      replaceWorkspaceHistory(targetWorkspaceId);
    } else if (!options.skipHistory && previousWorkspaceId !== targetWorkspaceId) {
      pushWorkspaceHistory(targetWorkspaceId);
    }
    renderWorkspaceChrome();
    scrollStability?.restoreWorkspace?.(targetWorkspaceId);
    return true;
  }

  function initializeWorkspaceHub() {
    startPlatformThemeScheduler();
    syncPlatformUserFromAuth();
    const nextHubState = repairWorkspaceState(readWorkspaceHubState());
    setHubState(nextHubState);
    const urlWorkspaceId = getWorkspaceIdFromUrl();
    const safeUrlWorkspaceId = getSafeWorkspaceId(urlWorkspaceId, nextHubState);
    const pendingWorkspaceId = win.__pendingWorkspaceId;
    const safePendingWorkspaceId = getSafeWorkspaceId(pendingWorkspaceId, nextHubState);
    const bridge = win.footballScienceCentralState;
    const scope = bridge?.getReadScope?.();
    pendingMoreLink = !pendingWorkspaceId && !safeUrlWorkspaceId && platformSidebarMoreOrder.includes(urlWorkspaceId) &&
      scope && bridge.isHydrated?.() === false ? { workspaceId: urlWorkspaceId, scope } : null;
    const rememberedWorkspaceId = readRememberedWorkspaceId();
    const safeRememberedWorkspaceId = getSafeWorkspaceId(rememberedWorkspaceId, nextHubState);
    const safeHomeWorkspaceId = getSafeWorkspaceId(workspaceHubDefaultActiveWorkspaceId, nextHubState);
    const fallbackWorkspaceId = getFirstAccessibleWorkspaceId(nextHubState);
    if (safePendingWorkspaceId) {
      nextHubState.activeWorkspaceId = safePendingWorkspaceId;
    } else if (safeUrlWorkspaceId) {
      nextHubState.activeWorkspaceId = safeUrlWorkspaceId;
    } else if (safeRememberedWorkspaceId) {
      nextHubState.activeWorkspaceId = safeRememberedWorkspaceId;
    } else if (safeHomeWorkspaceId) {
      nextHubState.activeWorkspaceId = safeHomeWorkspaceId;
    } else {
      nextHubState.activeWorkspaceId = fallbackWorkspaceId;
    }
    nextHubState.activeWorkspaceId = getSafeWorkspaceId(nextHubState.activeWorkspaceId, nextHubState) || fallbackWorkspaceId;
    rememberActiveWorkspaceId(nextHubState.activeWorkspaceId);
    win.__pendingWorkspaceId = null;
    hydrateWorkspaceModuleState(nextHubState.activeWorkspaceId);
    bindWorkspaceHistoryNavigation();
    replaceWorkspaceHistory(nextHubState.activeWorkspaceId);
    win?.footballScienceOverlayStability?.prepareWorkspaceRestore?.(nextHubState.activeWorkspaceId);
    renderWorkspaceChrome();
    win?.footballScienceOverlayStability?.restoreWorkspace?.(nextHubState.activeWorkspaceId);
    queueDashboardChatStylesheetLoad();
    queueCriticalWorkspacePreloads();
    scheduleDashboardLoginPopups();
  }

  return {
    initializeWorkspaceHub,
    renderWorkspaceChrome,
    setActiveWorkspace,
  };
}
