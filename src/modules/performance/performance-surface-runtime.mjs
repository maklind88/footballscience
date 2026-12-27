const id = "performance-room";
const performanceStaffRoles = new Set(["admin", "club-admin", "team-admin", "performance"]);

export function createPerformanceSurfaceRuntime({
  root, win, loader, assetVersion, getAuth, getUser, getActiveWorkspace, getWorkspace,
  defaultTeamId, getAuthToken, openSource, onOpenSourceDate, ...sources
}) {
  let surface;
  let loading;
  let lift;
  let loadingLift;
  const central = () => win.footballScienceCentralState;
  const getScope = () => central()?.getReadScope?.() || "";
  let verifiedScope = central()?.isHydrated?.() ? getScope() : "";
  win.addEventListener?.("footballscience:central-state-ready", () => {
    verifiedScope = getScope();
  });
  const canRead = (workspace) => Boolean(getUser()?.id && getWorkspace(workspace));
  const isSelected = () => getActiveWorkspace() === id && canRead(id);
  // The current owner workspaces use the legacy first-team dataset. Squad and
  // Schedule also contain Courage seeds, so never open this projection for another team.
  const isTeamSupported = () => [defaultTeamId, "team-ncc-first"].includes(
    getUser()?.teamId || getUser()?.team_id || sources.getTeam()?.id
  );
  const isReady = () => getAuth()?.isDevMode?.() === true || Boolean(verifiedScope && verifiedScope === getScope());
  const isActive = () => isSelected() && isTeamSupported() && isReady();
  const getLiftSquad = () => canRead("player-profiles") ? sources.getSquad()?.players : null;
  const liftScope = () => JSON.stringify([getUser()?.id, getUser()?.role, getScope()]);
  const liftActive = () => getActiveWorkspace() === "lift" && canRead("lift") && isTeamSupported()
    && isReady() && Boolean(getAuthToken) && !getAuth()?.isDevMode?.();

  // The Squad shortcut can read permitted calendar inputs without mounting the owner-only room.
  function renderLift() {
    if (lift?.active()) return;
    lift?.reset();
    lift = null;
    if (loadingLift) return;
    root.textContent = "Loading Lift…";
    loadingLift = Promise.all([
      loader.loadStylesheet(id, "src/modules/performance/performance.css", { id: "performanceStylesheet", required: true }),
      loader.loadModule("performance-lift", () => import(`./performance-lift-workspace.mjs?v=${encodeURIComponent(assetVersion)}`)),
    ]).then(([, module]) => {
      if (!liftActive()) return;
      const scope = liftScope();
      lift = module.mountLiftWorkspace({
        root, getLiftSquad, params: new URLSearchParams(win.location?.search), getToken: getAuthToken, escape: sources.escapeHtml,
        active: () => liftActive() && scope === liftScope(),
        getEvents: () => canRead("schedule") ? sources.getSchedule()?.events : [],
        getSessionType: date => canRead("periodization") ? sources.getPeriodizationDay(date, false)?.sessionType : "",
      });
    }).catch(() => {
      if (liftActive()) root.textContent = "Could not load Lift. Reopen this workspace to try again.";
    }).finally(() => { loadingLift = null; });
  }

  function openAuthorizedSource(workspace, date) {
    if (!isActive() || !canRead(workspace) || !openSource(workspace)) return;
    if (date) onOpenSourceDate(workspace, date);
  }

  function render() {
    if (!root) return;
    if (liftActive()) return renderLift();
    if (lift) {
      lift.reset();
      lift = null;
    }
    if (getActiveWorkspace() === "lift") {
      root.textContent = isReady() ? "Lift is unavailable for this account." : "Loading Lift…";
      return;
    }
    if (!isSelected()) {
      surface?.render();
      if (root.firstChild) root.replaceChildren();
      return;
    }
    if (!isTeamSupported()) {
      root.textContent = "Performance sources are not connected for this team.";
      return;
    }
    if (!isReady()) {
      root.textContent = "Waiting for the team’s workspace data…";
      return;
    }
    if (surface) {
      surface.render();
      return;
    }
    if (loading) return;
    root.textContent = "Loading Performance Room…";
    loading = Promise.all([
      loader.loadStylesheet(id, "src/modules/performance/performance.css", { id: "performanceStylesheet", required: true }),
      loader.loadModule(id, () => import(`./index.mjs?v=${encodeURIComponent(assetVersion)}`)),
    ]).then(([, module]) => {
      const params = new URLSearchParams(win.location?.search);
      surface = module.createPerformanceSurface({
        ...sources, root, canRead, isActive, getLiftSquad, openSource: openAuthorizedSource,
        loadPlanningEnabled: canRead("player-profiles") && canRead("schedule"),
        getLoadPlanToken: getAuth()?.isDevMode?.() === true ? null : getAuthToken,
        canUseCheckins: () => performanceStaffRoles.has(getUser()?.role),
        canUseLift: () => performanceStaffRoles.has(getUser()?.role),
        canUseBriefing: () => performanceStaffRoles.has(getUser()?.role) || getUser()?.role === "coach",
        openLift: params.get("performancePlan") === "lift",
        openTeamWeek: params.get("performancePlan") === "team-week",
        openCheckins: params.get("performancePlan") === "checkins",
        openCoach: () => params.get("performancePlan") === "coach" ||
          (!params.has("performancePlan") && getUser()?.role === "coach"),
        openGpsHistory: params.get("performancePlan") === "gps-history",
        initialLoadPlanDate: params.get("performanceDate"),
        initialLoadPlanPlayer: () => new URLSearchParams(win.location?.search).get("performancePlayer"),
        getScope: () => JSON.stringify([getUser()?.id, getUser()?.role, getScope()]),
      });
      if (isActive()) surface.render();
    }).catch((error) => {
      win.console.error("Performance Room could not load.", error);
      if (isActive()) root.textContent = "Performance Room could not load. Reopen the workspace to try again.";
    }).finally(() => { loading = null; });
  }

  return { render };
}
