// The URL owns navigation. This one tab-local record is only a bookmark for
// reloading the current document, never an instruction for a new direct link.
const key = "football-staff-reload-position-v1";
const documents = new WeakMap();
const scopeOf = win => win.footballScienceCentralState?.getReadScope?.() || "";

function readPosition(win, address) {
  try {
    const saved = JSON.parse(win.sessionStorage.getItem(key) || "null");
    if (!saved) return null;
    win.sessionStorage.removeItem(key);
    const navigation = win.performance?.getEntriesByType?.("navigation")?.[0];
    // Some embedded browsers omit navigation timing. A fresh link does
    // not carry the random marker of the entry we left.
    const entry = win.history?.state?.footballScienceEntryId;
    const sameEntry = saved.entry && saved.entry === entry;
    const reload = navigation ? navigation.type === "reload" :
      win.performance?.navigation?.type === 1 || sameEntry;
    const build = new URL(win.location.href).searchParams.get("_build");
    if (!(build && build === saved.nextBuild) && (!reload || (entry && saved.entry && !sameEntry))) return null;
    if (!saved.scope || saved.scope !== scopeOf(win) || address !== saved.address) return null;
    return saved;
  } catch { return null; }
}

export function bindWorkspaceReload(win, { getAddress, getActive, getPending }) {
  if (documents.has(win)) return null;
  const saved = readPosition(win, getAddress());
  const state = { saved, views: new Map() };
  documents.set(win, state);
  let nextBuild = "";
  win.addEventListener?.("footballscience:before-build-update", event => {
    nextBuild = String(event.detail?.build || "").slice(0, 64);
  });
  win.addEventListener?.("pagehide", () => {
    try {
      const scope = scopeOf(win);
      const workspace = getPending() || getActive();
      if (!scope || !workspace || workspace === "player-brief") return;
      const view = state.views.get(workspace);
      let selection = state.saved?.workspace === workspace && state.saved.scope === scope ? state.saved.selection : null;
      if (view?.scope === scope) {
        try { selection = view.capture(); } catch { /* The module itself is still restorable. */ }
      }
      // No URL, tokens, form values or records. Each view supplies only its navigation keys.
      win.sessionStorage.setItem(key, JSON.stringify({
        scope, workspace, address: getAddress(), selection, nextBuild, entry: win.history?.state?.footballScienceEntryId,
      }));
    } catch { /* The normal URL and access checks still work with storage disabled. */ }
  });
  return saved?.workspace;
}

export function cancelWorkspaceReload(win) {
  const state = documents.get(win);
  if (state) state.saved = null;
}

// Only a rendered, authorized module can consume its selection. Never replay
// a click: the same control may also create or save content.
export function bindReloadView(win, workspace, capture) {
  const state = documents.get(win);
  if (!state || win.document?.body?.dataset?.activeWorkspace !== workspace) return null;
  const scope = scopeOf(win);
  if (!scope) return null;
  state.views.set(workspace, { scope, capture });
  const saved = state.saved;
  if (saved?.workspace !== workspace || saved.scope !== scope) return null;
  state.saved = null;
  return saved.selection;
}
