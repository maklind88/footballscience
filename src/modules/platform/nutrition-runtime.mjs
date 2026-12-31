import { canAccessNutrition } from "../nutrition/api.mjs";
import { createNutritionFeed } from "./nutrition-feed.mjs";
import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";

// The shell never infers an assignment from a role, name, preview or hub entry.
// Only a positive server check for the current user and team reveals the link.
export function createNutritionRuntime({
  root, win, loader, assetVersion, getCurrentUser, getActiveTeam, defaultTeamId,
  getAuthToken, getHubState, getSources, openWorkspace, checkAccess = canAccessNutrition,
}) {
  let access, active, notify, feed;

  // The auth boot and structure service use different legacy default team ids.
  const normalizeTeam = id => id === "team-ncc-first" ? defaultTeamId : id || "";
  function scope(user = getCurrentUser()) {
    if (!root || !user?.id || !isStaffPlatformAccount(user) || user.status !== "active" ||
        !["admin", "performance"].includes(user.role) || win.platformAuthStore?.isDevMode?.()) return;
    const team = normalizeTeam(getActiveTeam()?.id);
    const account = normalizeTeam(user.teamId || user.team_id);
    // The existing default slug and the team's UUID may both name the same
    // team. Send the specific identifier so the server can validate that.
    if (team && account && team !== account && team !== defaultTeamId && account !== defaultTeamId) return;
    const teamId = team && team !== defaultTeamId ? team : account || team;
    return { actorId: user.id, teamId, key: JSON.stringify([user.id, team, account, user.organizationId, user.clubId, user.role]) };
  }

  function allowed(user) {
    if (!access?.granted || user?.id !== access.actorId) return false;
    const current = getCurrentUser();
    return access.key === scope(current)?.key && (user === current || access.key === scope(user)?.key);
  }

  function unmount() {
    if (!active) return;
    const previous = active;
    active = null;
    previous.controller.abort();
    try { previous.cleanup?.(); }
    finally { root.replaceChildren(); }
  }

  function reset() {
    access?.controller.abort();
    access = null;
    stopFeed();
    unmount();
  }

  function stopFeed() {
    feed?.dispose();
    feed = null;
  }

  function revoke() {
    access.granted = access.pending = false;
    access.controller.abort();
    stopFeed();
    unmount();
    notify(true);
  }

  function observe(onChange, refresh = false) {
    notify = onChange;
    const current = scope();
    if (current?.key !== access?.key) reset();
    if (!current || access?.pending || (access && !refresh)) return;
    const entry = access = {
      ...current, granted: !!access?.granted, pending: true, controller: new AbortController(),
    };
    const { actorId, teamId, controller } = entry;
    const done = result => {
      if (entry !== access || controller.signal.aborted) return;
      if (entry.key !== scope()?.key) {
        reset();
        notify(true);
        return;
      }
      const changed = entry.granted !== (result === true);
      entry.granted = result === true;
      entry.pending = false;
      entry.checkedAt = Date.now();
      if (!entry.granted) {
        stopFeed();
        unmount();
      } else if (!feed && win.document && openWorkspace) {
        feed = createNutritionFeed({
          win, actorId, teamId, getAuthToken, openWorkspace, revoke,
          isCurrent: () => entry.key === access?.key && allowed(getCurrentUser()),
        });
      }
      notify(changed);
    };
    checkAccess({ actorId, teamId, getAuthToken, signal: controller.signal }).then(done, () => done(false));
  }

  async function sync(viewId) {
    if (viewId !== "nutrition" || !allowed(getCurrentUser())) return unmount();
    if (active) return;
    const { actorId, teamId, key } = access;
    const session = active = { controller: new AbortController() };
    const isCurrent = () => session === active && key === access?.key &&
      allowed(getCurrentUser()) && getHubState()?.activeWorkspaceId === "nutrition";
    const onUnauthorized = () => {
      if (!isCurrent()) return;
      revoke();
    };
    root.innerHTML = '<p role="status">Opening Nutrition…</p>';
    try {
      const [module] = await Promise.all([
        loader.loadModule("nutrition", () =>
          import(`../nutrition/index.mjs?v=${encodeURIComponent(assetVersion)}`)),
        loader.loadStylesheet("nutrition", "src/modules/nutrition/nutrition.css",
          { id: "nutritionStylesheet", required: true }),
      ]);
      if (!isCurrent()) return;
      session.cleanup = await module.mountNutrition({
        root, actorId, teamId, getAuthToken, getSources, isCurrent, onUnauthorized,
        subscribeUpdates: feed?.subscribeUpdates,
        signal: session.controller.signal,
      });
    } catch {
      if (!isCurrent()) return;
      root.innerHTML = '<p role="alert">Nutrition could not load.</p><button type="button">Try again</button>';
      root.querySelector("button").onclick = () => {
        if (!isCurrent()) return;
        unmount();
        sync(viewId);
      };
    }
  }

  if (root) {
    win.addEventListener?.("platform:user-change", event => {
      const user = event.detail?.user;
      if (!user || scope(user)?.key !== access?.key) reset();
    });
    win.addEventListener?.("pagehide", reset);
    win.addEventListener?.("pageshow", event => {
      if (event.persisted && notify) observe(notify, true);
    });
    win.addEventListener?.("online", () => { if (notify) observe(notify, true); });
    win.addEventListener?.("focus", () => {
      if (notify && access && Date.now() - (access.checkedAt || 0) >= 60000) observe(notify, true);
    });
  }
  return { allowed, observe, pending: () => !!access?.pending, sync };
}
