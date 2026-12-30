import { refreshStaticWorkspaceTopCards } from "../modules/platform/workspace-top-card.mjs";
import { bindWorkspaceReload, cancelWorkspaceReload } from "./workspace-reload-position.mjs";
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
    nutritionRuntime,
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
  let pendingLink = null;

  function createWorkspaceHistoryUrl(workspaceId) {
    const safeWorkspaceId = String(workspaceId || "").trim();
    if (!safeWorkspaceId || !win?.location?.href) return "";
    try {
      const nextUrl = new URL(win.location.href);
      const params = nextUrl.searchParams;
      const previous = params.get("workspace") || params.get("space");
      if (!pendingLink) {
        if (safeWorkspaceId !== "idp") {
          for (const key of ["idpPlayer", "idpView", "idpAttention"]) params.delete(key);
        }
        if (!["performance-room", "lift"].includes(safeWorkspaceId)) {
          for (const key of ["performancePlan", "performanceDate", "performancePlayer"]) params.delete(key);
        }
        if (safeWorkspaceId !== "analysis-room") params.delete("playlist");
        if (safeWorkspaceId !== "player-brief" && (previous === "player-brief" || params.has("playerBrief"))) {
          for (const key of ["playerBrief", "briefToken", "token", "plan", "gameplan", "player"]) params.delete(key);
        }
      }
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
      footballScienceEntryId: win.crypto?.randomUUID?.(),
    };
  }

  function replaceWorkspaceHistory(workspaceId) {
    const nextUrl = createWorkspaceHistoryUrl(workspaceId);
    if (!nextUrl || !win?.history?.replaceState) return;
    if (win.history.state?.footballScienceWorkspaceId === workspaceId && win.location.href === nextUrl) return;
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
      const nextWorkspaceId = getSafeWorkspaceId(stateWorkspaceId || getWorkspaceIdFromUrl());
      if (!nextWorkspaceId) {
        pendingLink = null;
        navigationId++;
        cancelWorkspaceReload(win);
        replaceWorkspaceHistory(getHubState()?.activeWorkspaceId);
        return;
      }
      setActiveWorkspace(nextWorkspaceId, { skipHistory: true });
    });
  }

  // On a cold start the shell can render before department and personal rules arrive.
  // Recheck once on the refreshed hub, never after a navigation or a scope change.
  function resumeLink(hubState, currentUser) {
    if (!pendingLink) return false;
    const bridge = win.footballScienceCentralState;
    const stayHere = () => {
      pendingLink = null;
      cancelWorkspaceReload(win);
      replaceWorkspaceHistory(hubState.activeWorkspaceId);
      if (currentUser) rememberActiveWorkspaceId(hubState.activeWorkspaceId);
      return false;
    };
    // A sign-in can announce preliminary claims before the verified team
    // arrives. Keep that initial link only for the same signing-in user.
    if (pendingLink.workspaceId === "nutrition") {
      if (pendingLink.userId && pendingLink.userId !== currentUser?.id) return stayHere();
      if (!currentUser?.id) return false;
      pendingLink.userId = currentUser.id;
      if (nutritionRuntime?.pending()) return false;
      if (!getSafeWorkspaceId("nutrition", hubState)) return stayHere();
      return setActiveWorkspace("nutrition", { replaceHistory: true, resume: true });
    }
    if (!pendingLink.scope) {
      if (pendingLink.userId && pendingLink.userId !== currentUser?.id) return stayHere();
      if (!currentUser?.id) return false;
      pendingLink.userId = currentUser.id;
      if (!bridge?.isHydrated?.() || !bridge.getReadScope?.()) return false;
      pendingLink.scope = bridge.getReadScope();
    }
    const { workspaceId, scope } = pendingLink;
    if (bridge?.getReadScope?.() !== scope) return stayHere();
    if (!bridge.isHydrated?.()) return false;
    if (bridge.getStatus?.()?.lastFetchedScope !== scope || getSafeWorkspaceId(workspaceId, hubState) !== workspaceId) {
      return stayHere();
    }
    return setActiveWorkspace(workspaceId, { replaceHistory: true, resume: true });
  }

  function renderWorkspaceChrome() {
    let hubState = getHubState();
    if (!hubState) return;
    const ui = getUi();
    const currentUser = syncPlatformUserFromAuth();
    nutritionRuntime?.observe(changed => {
      if (pendingLink?.workspaceId === "nutrition" || getHubState()?.activeWorkspaceId === "nutrition") {
        renderWorkspaceChrome();
      } else if (changed) {
        // Preserve the user's open editor while revealing a newly verified menu item.
        platformNavigationController.renderWorkspaceList?.();
        platformNavigationController.renderTopIconMenu?.();
        platformNavigationController.renderWorkspaceQuickSwitch?.(getHubState()?.activeWorkspaceId);
      }
    });
    hubState = repairWorkspaceState(hubState);
    setHubState(hubState);
    if (resumeLink(hubState, currentUser)) return;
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
    // A refreshed policy can revoke the visible workspace without a click.
    // Keep the current history entry aligned with the authorized fallback.
    const recorded = win.history?.state?.footballScienceWorkspaceId;
    if (!pendingLink && currentUser && recorded && recorded !== activeWorkspace.id &&
        documentRef.body.dataset.activeWorkspace === recorded && !getSafeWorkspaceId(recorded, hubState)) {
      replaceWorkspaceHistory(activeWorkspace.id);
      rememberActiveWorkspaceId(activeWorkspace.id);
    }
    const activeViewId = getWorkspaceViewId(activeWorkspace.id);
    nutritionRuntime?.sync(activeViewId);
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
    const leavingPending = Boolean(pendingLink);
    pendingLink = null;
    if (leavingPending && !options.skipHistory) options = { ...options, replaceHistory: true };
    if (!options.resume) cancelWorkspaceReload(win);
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
    const currentUser = syncPlatformUserFromAuth();
    const nextHubState = repairWorkspaceState(readWorkspaceHubState());
    setHubState(nextHubState);
    const reloadId = bindWorkspaceReload(win, {
      getAddress: getWorkspaceIdFromUrl,
      getActive: () => getHubState()?.activeWorkspaceId,
      getPending: () => pendingLink?.scope && pendingLink.scope === win.footballScienceCentralState?.getReadScope?.()
        ? pendingLink.workspaceId : "",
    });
    const urlWorkspaceId = reloadId || getWorkspaceIdFromUrl();
    const safeUrlWorkspaceId = getSafeWorkspaceId(urlWorkspaceId, nextHubState);
    const pendingWorkspaceId = win.__pendingWorkspaceId;
    const safePendingWorkspaceId = getSafeWorkspaceId(pendingWorkspaceId, nextHubState);
    const bridge = win.footballScienceCentralState;
    const scope = bridge?.getReadScope?.();
    const knownLink = platformSidebarMoreOrder.includes(urlWorkspaceId) ||
      nextHubState.workspaces?.some(entry => entry.id === urlWorkspaceId) || urlWorkspaceId === "lift";
    const waitingForLogin = bridge && !currentUser && !scope;
    pendingLink = !pendingWorkspaceId && knownLink &&
      (waitingForLogin || (!safeUrlWorkspaceId && scope && bridge.isHydrated?.() === false))
      ? { workspaceId: urlWorkspaceId, scope } : null;
    if (!pendingWorkspaceId && urlWorkspaceId === "nutrition" && !safeUrlWorkspaceId && nutritionRuntime) {
      pendingLink = { workspaceId: urlWorkspaceId, userId: currentUser?.id };
    }
    if (pendingWorkspaceId) cancelWorkspaceReload(win);
    const rememberedWorkspaceId = readRememberedWorkspaceId();
    const safeRememberedWorkspaceId = getSafeWorkspaceId(rememberedWorkspaceId, nextHubState);
    const safeHomeWorkspaceId = getSafeWorkspaceId(workspaceHubDefaultActiveWorkspaceId, nextHubState);
    const fallbackWorkspaceId = getFirstAccessibleWorkspaceId(nextHubState);
    if (safePendingWorkspaceId) {
      nextHubState.activeWorkspaceId = safePendingWorkspaceId;
    } else if (safeUrlWorkspaceId && !waitingForLogin) {
      nextHubState.activeWorkspaceId = safeUrlWorkspaceId;
    } else if (!urlWorkspaceId && !waitingForLogin && safeRememberedWorkspaceId) {
      nextHubState.activeWorkspaceId = safeRememberedWorkspaceId;
    } else if (safeHomeWorkspaceId) {
      nextHubState.activeWorkspaceId = safeHomeWorkspaceId;
    } else {
      nextHubState.activeWorkspaceId = fallbackWorkspaceId;
    }
    nextHubState.activeWorkspaceId = getSafeWorkspaceId(nextHubState.activeWorkspaceId, nextHubState) || fallbackWorkspaceId;
    if (!waitingForLogin && !pendingLink) rememberActiveWorkspaceId(nextHubState.activeWorkspaceId);
    win.__pendingWorkspaceId = null;
    hydrateWorkspaceModuleState(nextHubState.activeWorkspaceId);
    bindWorkspaceHistoryNavigation();
    if (!waitingForLogin && !pendingLink) replaceWorkspaceHistory(nextHubState.activeWorkspaceId);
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
