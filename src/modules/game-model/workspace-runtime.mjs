export function createGameModelWorkspaceRuntime({ root, loader, getAssetVersion, catalog, canEdit, positionFocusOnly = false }) {
  let workspace = null;
  let loading = null;
  let activeScope = null;
  let focusDate = "";
  let focusMode = "team";

  function render(date = focusDate, mode = focusMode) {
    if (!root) return;
    if (positionFocusOnly && !date) return;
    focusDate = date;
    focusMode = positionFocusOnly && mode === "gk" ? "gk" : "team";
    const catalogScope = catalog.getScopeKey();
    const scope = positionFocusOnly ? JSON.stringify([catalogScope, focusDate]) : catalogScope;
    if (scope !== activeScope) {
      workspace?.reset();
      activeScope = scope;
    }
    if (workspace) {
      workspace.render(focusMode);
      return;
    }
    if (loading) return;
    root.innerHTML = '<p role="status">Loading Game Model…</p>';
    loading = Promise.all([
      loader.loadStylesheet("game-model", "src/modules/game-model/game-model.css", {
        id: "gameModelStylesheet",
        required: true,
      }),
      loader.loadModule("game-model", () => import(`./index.mjs?v=${encodeURIComponent(getAssetVersion())}`)),
    ]).then(([, module]) => {
      workspace = module.createGameModelWorkspace({
        root,
        getCatalog: positionFocusOnly ? (activityId) => catalog.getSessionCatalog(focusDate, activityId) : catalog.getSkillsCatalog || catalog.getCatalog,
        saveItem: catalog.saveItem,
        saveSkill: catalog.saveSkill,
        savePositionFocus: positionFocusOnly
          ? (positionFocus, teamId, activityId) => catalog.saveSessionPositionFocus(positionFocus, teamId, focusDate, activityId)
          : catalog.savePositionFocus,
        canEdit,
        positionFocusOnly,
      });
      render();
    }).catch(() => {
      root.innerHTML = '<p role="alert">Game Model could not load. Reopen the module to try again.</p>';
    }).finally(() => {
      loading = null;
    });
  }

  function reset() {
    activeScope = null;
    focusDate = "";
    focusMode = "team";
    workspace?.reset();
    if (positionFocusOnly) root?.replaceChildren();
  }

  return { render, reset };
}
