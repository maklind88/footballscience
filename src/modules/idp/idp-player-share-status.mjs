const iconSelector = ".idp-share-icon-button[data-idp-share-kind][data-idp-share-id]";
const labels = {
  unshared: ["Share with player", "Not shared with the player."],
  visible: ["Shared with player", "Visible to the player. Open sharing options."],
  hidden: ["Shared, hidden from player", "Shared, but currently hidden from the player. Open sharing options."],
  pending: ["Share with player", "Checking sharing status."],
  unavailable: ["Sharing status unavailable", "Sharing status could not be confirmed. Open sharing options."],
};

function itemKey(kind, id) {
  return `${kind}:${id}`;
}

function visibilityOf(item) {
  if (item.visible === true) return "visible";
  return item.published === true ? "hidden" : "unshared";
}

export function idpShareStatusScope(runtime) {
  const { ui, playerDetail } = runtime.store.getState();
  const playerId = playerDetail?.profile?.playerId;
  if (!playerId || playerId !== ui.selectedPlayerId) return "";
  const { currentUser, team, teamName } = runtime.context;
  return JSON.stringify([playerId, currentUser?.id || currentUser?.userId, currentUser?.role, team?.id || teamName]);
}

function updateIcons(root, snapshot) {
  const fallback = snapshot.loaded ? "unshared" : snapshot.failed ? "unavailable" : "pending";
  for (const button of root?.querySelectorAll(iconSelector) || []) {
    const { idpShareKind, idpShareId } = button.dataset;
    const state = snapshot.statuses.get(itemKey(idpShareKind, idpShareId)) || fallback;
    if (button.dataset.idpShareStatus === state) continue;
    const [tooltip, description] = labels[state];
    button.dataset.idpShareStatus = state;
    button.setAttribute("aria-description", description);
    button.querySelector(".idp-share-tooltip").textContent = tooltip;
  }
}

export async function syncIdpShareStatus(runtime, { refresh = false, confirmedItem } = {}) {
  const root = runtime.context.ui.idpWorkspace;
  const scope = idpShareStatusScope(runtime);
  let snapshot = runtime.playerShareStatus;
  if (!scope || !root?.querySelector?.(iconSelector)) {
    snapshot?.request?.abort();
    runtime.playerShareStatus = null;
    return;
  }

  if (snapshot?.scope !== scope) {
    snapshot?.request?.abort();
    snapshot = { scope, statuses: new Map(), loaded: false, failed: false, detail: null, request: null };
    runtime.playerShareStatus = snapshot;
  }

  const confirmedStatus = confirmedItem && [itemKey(confirmedItem.kind, confirmedItem.id), visibilityOf(confirmedItem)];
  if (confirmedStatus) snapshot.statuses.set(...confirmedStatus);
  updateIcons(root, snapshot);
  const { playerDetail } = runtime.store.getState();
  const detailChanged = snapshot.detail !== playerDetail;
  if (!refresh && !confirmedItem && !detailChanged) return;
  if (snapshot.request && !confirmedItem && !detailChanged) return;
  snapshot.request?.abort();
  snapshot.detail = playerDetail;
  const request = new AbortController();
  snapshot.request = request;
  const current = () => snapshot === runtime.playerShareStatus && snapshot.request === request
    && scope === idpShareStatusScope(runtime);

  try {
    const result = await runtime.api.loadPlayerSharingStatuses(playerDetail.profile.playerId, request.signal);
    if (!current()) return;
    const items = result.sharing?.items;
    if (!Array.isArray(items)) throw new Error("Player sharing status is unavailable.");
    snapshot.statuses = new Map(items.map((item) => [itemKey(item.kind, item.id), visibilityOf(item)]));
    snapshot.loaded = true;
    snapshot.failed = false;
  } catch {
    if (!current()) return;
    snapshot.statuses = new Map(confirmedStatus ? [confirmedStatus] : []);
    snapshot.loaded = false;
    snapshot.failed = true;
  } finally {
    if (snapshot.request === request) snapshot.request = null;
  }
  if (snapshot === runtime.playerShareStatus && scope === idpShareStatusScope(runtime)) {
    updateIcons(runtime.context.ui.idpWorkspace, snapshot);
  }
}
