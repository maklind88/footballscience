import { bindSeasonReviewReminders, elapsedMatches } from "./season-review-reminders.mjs";

const workspaceId = "season-review";
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

// Keep the hand-off in memory. Neither URL history nor shared settings should
// ever hold the referenced player, focus or any private Season Review text.
export function createSeasonReviewRuntime({
  root, win, platformModuleLoader, getAssetVersion, getCurrentUser, getActivePlatformTeam,
  getAuthToken, getSafeWorkspaceId, getHubState, setActiveWorkspace,
}) {
  let active;
  let home;
  let toReview;
  let toIdp;
  function scope() {
    const actor = getCurrentUser();
    if (!root || !actor?.id || win.platformAuthStore?.canPreviewWorkspaces?.(actor) !== true ||
        getSafeWorkspaceId(workspaceId) !== workspaceId) return null;
    const team = getActivePlatformTeam()?.id || "";
    return { actorId: actor.id, teamId: uuid.test(team) ? team : "", key: JSON.stringify([actor.id, team]) };
  }

  function clear() {
    const previous = active;
    active = null;
    previous?.controller.abort();
    previous?.unmount?.();
    root.replaceChildren();
  }

  function reset() {
    toReview = toIdp = null;
    clear();
  }

  if (root) {
    win.addEventListener("platform:user-change", event => {
      const current = scope();
      if (!current || current.actorId !== event.detail?.user?.id || (active && active.key !== current.key)) reset();
    });
    win.addEventListener("pagehide", reset);
    win.addEventListener("pageshow", event => {
      if (event.persisted) sync(getHubState()?.activeWorkspaceId);
    });
  }

  function bindReminders(options) {
    home = options.api;
    return bindSeasonReviewReminders({
      ...options, win, scope, getAuthToken, getSafeWorkspaceId,
      open(key, reminder) {
        if (scope()?.key !== key || getHubState()?.activeWorkspaceId !== "home") return;
        toReview = { key, reminder };
        if (!setActiveWorkspace(workspaceId)) toReview = null;
      },
    });
  }

  function idpAccess() {
    const current = scope();
    if (!current) return;
    const isCurrent = () => scope()?.key === current.key && getHubState()?.activeWorkspaceId === "idp" &&
      getSafeWorkspaceId("idp") === "idp";
    return {
      isCurrent,
      add({ playerId, focusId }) {
        if (!isCurrent() || !playerId || !uuid.test(focusId)) return;
        toReview = { key: current.key, idp: { playerId, focusId } };
        if (!setActiveWorkspace(workspaceId)) toReview = null;
      },
      takeFocus() {
        if (!isCurrent() || toIdp?.key !== current.key) return;
        const { idp } = toIdp;
        toIdp = null;
        return idp;
      },
    };
  }

  async function openIdp(current, { playerId, focusId }, { teamId, clubId, version }) {
    if (!playerId || !uuid.test(focusId) || !current.isCurrent()) return false;
    const idp = { playerId, focusId };
    try {
      const token = await getAuthToken();
      if (!current.isCurrent() || !token || getSafeWorkspaceId("idp") !== "idp") return false;
      const result = await win.fetch("/api/season-review", {
        method: "POST", cache: "no-store", redirect: "error", signal: current.controller.signal,
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ actorId: current.actorId, teamId, clubId, version, command: { type: "resolve", idp } }),
      });
      if (!result.ok || (await result.json()).ok !== true || !current.isCurrent() ||
          getSafeWorkspaceId("idp") !== "idp") return false;
      toIdp = { key: current.key, idp };
      if (setActiveWorkspace("idp")) return true;
    } catch { /* The source or current access could not be verified. */ }
    toIdp = null;
    return false;
  }

  async function sync(viewId) {
    if (!root) return;
    if (viewId !== "idp") toIdp = null;
    if (viewId !== workspaceId) {
      toReview = null;
      if (active) clear();
      return;
    }
    const current = scope();
    if (!current) return reset();
    if (active?.key === current.key) return;
    clear();
    if (toReview?.key === current.key) {
      current.idp = toReview.idp;
      current.reminder = toReview.reminder;
    }
    toReview = null;
    current.controller = new AbortController();
    current.isCurrent = () => active === current && current.key === scope()?.key &&
      getHubState()?.activeWorkspaceId === workspaceId;
    active = current;
    root.innerHTML = '<p role="status">Opening Season Review…</p>';
    try {
      const [module] = await Promise.all([
        platformModuleLoader.loadModule(workspaceId, () =>
          import(`../season-review/index.mjs?v=${encodeURIComponent(getAssetVersion())}`)),
        platformModuleLoader.loadStylesheet(workspaceId, "src/modules/season-review/season-review.css",
          { id: "seasonReviewStylesheet", required: true }),
        platformModuleLoader.loadStylesheet("season-review-document", "src/modules/season-review/document.css",
          { id: "seasonReviewDocumentStylesheet", required: true }),
      ]);
      if (!current.isCurrent()) return;
      current.unmount = module.mountSeasonReview({
        root, getAuthToken, actorId: current.actorId, teamId: current.teamId,
        matchCount(season, today, teamId) {
          if (!current.isCurrent() || !home || getSafeWorkspaceId("schedule") !== "schedule") return null;
          const confirmedTeam = home.dashboard.getHomeTeamId(current.actorId) || current.teamId;
          if (!confirmedTeam || confirmedTeam !== teamId) return null;
          return elapsedMatches(home.getSchedule()?.events || [], season, today);
        },
        reminder: current.reminder, isCurrent: current.isCurrent, idp: current.idp, openIdp: (idp, scope) => openIdp(current, idp, scope),
      });
    } catch {
      if (!current.isCurrent()) return;
      root.innerHTML = '<p role="alert">Season Review could not load.</p><button type="button">Try again</button>';
      root.querySelector("button").onclick = () => {
        if (!current.isCurrent()) return;
        toReview = current;
        clear();
        sync(viewId);
      };
    }
  }

  return { sync, idpAccess, bindReminders };
}
