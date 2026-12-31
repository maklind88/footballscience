export function createSkunksRuntime({ root, win, platformModuleLoader, getAssetVersion, getCurrentUser,
  getActivePlatformTeam, getAuthToken, getSafeWorkspaceId, getHubState }) {
  let active;
  function scope() {
    const actor = getCurrentUser();
    const teamId = getActivePlatformTeam()?.id || actor?.teamId;
    if (!actor?.id || !teamId || getSafeWorkspaceId("skunks") !== "skunks") return null;
    return { actorId: actor.id, teamId, key: JSON.stringify([actor.id, teamId]) };
  }
  function clear() {
    active?.controller.abort();
    active?.dispose?.();
    active = null;
    root.replaceChildren();
  }
  async function sync(viewId) {
    if (!root) return;
    if (viewId !== "skunks") {
      if (active) clear();
      return;
    }
    const current = scope();
    if (!current) {
      clear();
      root.textContent = "Choose a team to open Skunk Room.";
      return;
    }
    if (active?.key === current.key) return;
    clear();
    active = current;
    current.controller = new AbortController();
    const isCurrent = () => active === current && getHubState()?.activeWorkspaceId === "skunks" &&
      scope()?.key === current.key;
    root.textContent = "Opening Skunk Room…";
    try {
      const [module] = await Promise.all([
        platformModuleLoader.loadModule("skunks", () => import(`./index.mjs?v=${encodeURIComponent(getAssetVersion())}`)),
        platformModuleLoader.loadStylesheet("skunks", "src/modules/skunks/skunks.css",
          { id: "skunksStylesheet", required: true }),
      ]);
      if (!isCurrent()) return;
      current.dispose = module.mount({ root, actorId: current.actorId, teamId: current.teamId,
        getAuthToken, isCurrent, signal: current.controller.signal });
    } catch {
      if (!isCurrent()) return;
      root.innerHTML = '<p role="alert">Could not open Skunk Room.</p><button type="button">Try again</button>';
      root.querySelector("button").onclick = () => { clear(); sync(viewId); };
    }
  }
  if (root) {
    win.addEventListener("platform:user-change", event => {
      if (active && (active.actorId !== event.detail?.user?.id || active.key !== scope()?.key)) clear();
    });
    win.addEventListener("pagehide", clear);
    win.addEventListener("pageshow", event => { if (event.persisted) sync(getHubState()?.activeWorkspaceId); });
  }
  return { sync };
}
