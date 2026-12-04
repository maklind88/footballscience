const iconSelector = ".idp-share-icon-button[data-idp-share-kind][data-idp-share-id][data-idp-share-status]";
const seenDateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "America/New_York",
});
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

export function formatPlayerReceiptTime(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? seenDateTime.format(new Date(value)) : "";
}

export function usesShareReceiptMark(kind) {
  return kind === "goal" || kind === "exercise";
}

function hasVisiblePublication(item) {
  return usesShareReceiptMark(item?.kind) && item.published === true && item.visible === true
    && Number.isInteger(item.revision) && item.revision > 0;
}

export function playerSeenLabel(item) {
  if (item?.visible !== true || (item.kind !== "observation" && !hasVisiblePublication(item))) return "";
  const time = formatPlayerReceiptTime(item.playerSeenAt);
  return time ? `Seen by player · ${time}` : "";
}

function shareStatusOf(item) {
  return {
    visibility: visibilityOf(item),
    seen: playerSeenLabel(item),
    notSeen: hasVisiblePublication(item) && item.playerSeenAt === null,
    publishedSourceVersion: item.publishedSourceVersion,
  };
}

function observationReceipt(button, status) {
  const receipt = button.closest(".idp-stream-item")?.querySelector("[data-idp-player-seen]");
  if (!receipt) return;
  const version = Number(receipt.dataset.idpSourceVersion);
  const newerDraft = version > 0 && Number.isInteger(status?.publishedSourceVersion)
    && status.publishedSourceVersion !== version;
  const label = newerDraft ? "" : status?.seen || "";
  if (receipt.textContent !== label) receipt.textContent = label;
  receipt.hidden = !label;
}

export function idpShareStatusScope(runtime) {
  const { ui, playerDetail } = runtime.store.getState();
  const playerId = playerDetail?.profile?.playerId;
  if (!playerId || playerId !== ui.selectedPlayerId) return "";
  const { currentUser, team, teamName } = runtime.context;
  return JSON.stringify([playerId, currentUser?.id || currentUser?.userId, currentUser?.role, team?.id || teamName]);
}

function shareReceipt(button, status) {
  const mark = button.querySelector("[data-idp-share-seen-mark]");
  if (mark) mark.hidden = !status?.seen;
  return status?.seen || "";
}

function updateIcons(root, snapshot) {
  for (const button of root?.querySelectorAll(iconSelector) || []) {
    const { idpShareKind, idpShareId } = button.dataset;
    const fallback = snapshot.failed || snapshot.unavailableKinds.has(idpShareKind)
      ? "unavailable" : snapshot.loaded ? "unshared" : "pending";
    const status = snapshot.statuses.get(itemKey(idpShareKind, idpShareId));
    if (idpShareKind === "observation") observationReceipt(button, status);
    const seen = usesShareReceiptMark(idpShareKind) ? shareReceipt(button, status) : "";
    const state = status?.visibility || fallback;
    const [tooltip, description] = labels[state];
    const receipt = seen || (status?.notSeen ? "Not seen by the player yet" : "");
    const accessibleDescription = receipt ? `${receipt}. ${description}` : description;
    const tooltipLabel = receipt || tooltip;
    const tooltipNode = button.querySelector(".idp-share-tooltip");
    if (button.dataset.idpShareStatus !== state) button.dataset.idpShareStatus = state;
    if (button.getAttribute("aria-description") !== accessibleDescription) button.setAttribute("aria-description", accessibleDescription);
    if (tooltipNode && tooltipNode.textContent !== tooltipLabel) tooltipNode.textContent = tooltipLabel;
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
    snapshot = {
      scope, statuses: new Map(), unavailableKinds: new Set(), loaded: false, failed: false, detail: null, request: null,
    };
    runtime.playerShareStatus = snapshot;
  }

  const confirmedStatus = confirmedItem && [itemKey(confirmedItem.kind, confirmedItem.id), shareStatusOf(confirmedItem)];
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
    snapshot.statuses = new Map(items.map((item) => [itemKey(item.kind, item.id), shareStatusOf(item)]));
    const unavailableKinds = result.sharing.unavailableKinds;
    snapshot.unavailableKinds = new Set(Array.isArray(unavailableKinds) ? unavailableKinds : []);
    if (confirmedStatus && snapshot.unavailableKinds.has(confirmedItem.kind)) snapshot.statuses.set(...confirmedStatus);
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
