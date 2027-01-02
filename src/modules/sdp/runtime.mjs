import { createReminder } from "./reminders.mjs";

// The shell calls sync during workspace hydration, including team and account switches.
export function createStaffDevelopmentRuntime({
  root, win, platformModuleLoader, getAssetVersion, getCurrentUser, getActivePlatformTeam, getAuthToken, getSchedule, canView,
}) {
  let active;
  function scope() {
    const actorId = getCurrentUser()?.id || "";
    const selection = getActivePlatformTeam()?.id || "";
    const teamId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(selection) ? selection : "";
    return { actorId, teamId, key: JSON.stringify([actorId, selection]) };
  }

  const remind = root?.ownerDocument && createReminder({ root, win, scope, getAuthToken, canView });

  function clear() {
    active?.unmount?.();
    active = null;
    root.replaceChildren();
  }

  if (root) win.addEventListener("platform:user-change", event => {
    if (active && (!canView() || active.actorId !== event.detail?.user?.id || active.key !== scope().key)) clear();
  });

  async function sync(viewId) {
    if (!root) return;
    remind?.(viewId);
    if (viewId !== "sdp" || !canView()) {
      if (active) clear();
      return;
    }
    const current = scope();
    if (active?.key === current.key) return;
    clear();
    active = current;
    root.innerHTML = '<p role="status">Opening Staff Development…</p>';
    try {
      const [, module] = await Promise.all([
        platformModuleLoader.loadStylesheet("sdp", "src/modules/sdp/sdp.css", { id: "sdpStylesheet", required: true }),
        platformModuleLoader.loadModule("sdp", () => import(`./index.mjs?v=${encodeURIComponent(getAssetVersion())}`)),
      ]);
      if (active !== current) return;
      if (!canView()) return clear();
      current.unmount = module.mount(root, {
        win, getAuthToken, getSchedule, getCurrentUser, teamId: current.teamId, actorId: current.actorId,
        isCurrent: () => active === current && canView() && scope().key === current.key,
      });
    } catch {
      if (active !== current) return;
      root.innerHTML = '<p role="alert">Staff Development could not load.</p><button type="button">Try again</button>';
      root.querySelector("button").onclick = () => { clear(); sync(viewId); };
    }
  }
  return { sync };
}
