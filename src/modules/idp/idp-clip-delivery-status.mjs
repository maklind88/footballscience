import { createMediaProductionRepository } from "../video-analysis/repositories/mediaProductionRepository.js";
import { formatPlayerReceiptTime, idpShareStatusScope } from "./idp-player-share-status.mjs";

const selector = "[data-idp-clip-delivery-id]";
const savedId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const batchSize = 40;
const presentations = {
  ready: ["", "View delivery status", "Available to this player in the Player App."],
  uploading: ["Resume", "Resume clip sharing", "This delivery is still waiting for confirmation."],
  failed: ["Retry", "Retry clip sharing", "This delivery stopped before it reached the player."],
  pending: ["", "Share clip with player", "Checking delivery status."],
  unavailable: ["", "Share clip with player", "Delivery status could not be checked."],
  unsent: ["", "Share clip with player", "This clip has not been shared with this player."],
};
const previewTooltips = {
  ready: "Shared with player",
  pending: "Checking delivery status",
  unavailable: "Delivery status unavailable",
  unsent: "Not shared",
};

function updateReceipt(button, delivery, viewedTime) {
  const receipt = button.closest(".idp-clip-bank-row")?.querySelector("[data-idp-clip-receipt]");
  if (!receipt) return;
  receipt.hidden = delivery?.status !== "ready";
  if (receipt.hidden) return;
  const time = receipt.querySelector("time");
  receipt.classList.toggle("is-viewed", Boolean(viewedTime));
  receipt.querySelector("[data-idp-clip-receipt-label]").textContent = viewedTime ? "Viewed" : "Shared";
  time.textContent = viewedTime;
  time.hidden = !viewedTime;
  if (viewedTime) time.dateTime = delivery.viewedAt;
  else time.removeAttribute("datetime");
}

function updateButtons(root, snapshot) {
  for (const button of root.querySelectorAll(selector)) {
    const delivery = snapshot.deliveries.get(button.dataset.idpClipDeliveryId);
    const status = delivery?.status || (snapshot.failed || !savedId.test(button.dataset.idpClipDeliveryId)
      ? "unavailable" : snapshot.loaded ? "unsent" : "pending");
    const [text, label, description] = presentations[status];
    const viewedTime = status === "ready" ? formatPlayerReceiptTime(delivery.viewedAt) : "";
    const badge = button.querySelector("[data-idp-clip-delivery-label]");
    const tooltip = button.querySelector(".idp-share-tooltip");
    const seenMark = button.querySelector("[data-idp-share-seen-mark]");
    button.dataset.idpClipDeliveryStatus = status;
    button.dataset.idpShareStatus = status === "ready" ? "visible" : status;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-description", viewedTime ? `Viewed by this player · ${viewedTime}` : description);
    if (seenMark) {
      seenMark.hidden = !viewedTime;
      tooltip.textContent = viewedTime ? `Viewed by this player · ${viewedTime}` : previewTooltips[status] || label;
    } else {
      tooltip.textContent = label;
    }
    badge.textContent = text;
    badge.hidden = !text;
    updateReceipt(button, delivery, viewedTime);
  }
}

export function idpClipDelivery(runtime, clipId) {
  const snapshot = runtime.clipDeliveryStatus;
  return snapshot?.scope === idpShareStatusScope(runtime) ? snapshot.deliveries.get(clipId) : undefined;
}

export function noteIdpClipDelivery(runtime, delivery) {
  const snapshot = runtime.clipDeliveryStatus;
  const { ui } = runtime.store.getState();
  if (!snapshot || snapshot.scope !== idpShareStatusScope(runtime) || delivery.recipientId !== ui.selectedPlayerId) return;
  const previous = snapshot.deliveries.get(delivery.clipId);
  if (previous?.status === "ready" && delivery.status !== "ready") return;
  const status = previous?.viewedAt && !delivery.viewedAt ? { ...delivery, viewedAt: previous.viewedAt } : delivery;
  snapshot.deliveries.set(delivery.clipId, status);
  snapshot.localUpdates.set(delivery.clipId, status);
  updateButtons(runtime.context.ui.idpWorkspace, snapshot);
}

export async function syncIdpClipDeliveries(runtime, { refresh = false } = {}) {
  const root = runtime.context.ui.idpWorkspace;
  const scope = idpShareStatusScope(runtime);
  const { playerDetail, ui } = runtime.store.getState();
  let snapshot = runtime.clipDeliveryStatus;
  if (!scope || ui.profileView !== "clip-bank" || !root?.querySelector(selector)) {
    snapshot?.request?.abort();
    runtime.clipDeliveryStatus = null;
    return;
  }

  const clipIds = [...new Set((playerDetail.clipBank || []).map((clip) => clip.clipInstanceId).filter((id) => savedId.test(id)))].sort();
  const key = JSON.stringify(clipIds);
  if (snapshot?.scope !== scope || snapshot.clipIdsKey !== key) {
    snapshot?.request?.abort();
    const deliveries = snapshot?.scope === scope ? snapshot.deliveries : new Map();
    const localUpdates = snapshot?.scope === scope ? snapshot.localUpdates : new Map();
    snapshot = { scope, clipIdsKey: key, deliveries, localUpdates, loaded: false, failed: false, request: null };
    runtime.clipDeliveryStatus = snapshot;
    refresh = true;
  }
  updateButtons(root, snapshot);
  if (!clipIds.length || !refresh || snapshot.request) return;

  const request = new AbortController();
  const updatesBeforeLookup = new Map(snapshot.localUpdates);
  snapshot.request = request;
  const repository = createMediaProductionRepository(runtime.context);
  const current = () => snapshot === runtime.clipDeliveryStatus && snapshot.request === request
    && scope === idpShareStatusScope(runtime);
  try {
    const pages = [];
    for (let index = 0; index < clipIds.length; index += batchSize) {
      pages.push(repository.playerClipDeliveryStatuses(clipIds.slice(index, index + batchSize), ui.selectedPlayerId, {
        signal: request.signal, includeTeamShared: true,
      }));
    }
    const results = await Promise.all(pages);
    if (!current()) return;
    if (results.some((result) => !Array.isArray(result?.deliveries))) throw new Error("Clip delivery status is unavailable.");
    const knownIds = new Set(clipIds);
    snapshot.deliveries = new Map(results.flatMap((result) => result.deliveries).filter((delivery) =>
      delivery?.recipientId === ui.selectedPlayerId && knownIds.has(delivery.clipId)
      && (delivery.status === "ready" || (delivery.canManage !== false && ["uploading", "failed"].includes(delivery.status)))).map((delivery) => [delivery.clipId, delivery]));
    for (const [id, localDelivery] of snapshot.localUpdates) {
      // A lookup that began before a local change can still return older state.
      if (updatesBeforeLookup.get(id) === localDelivery) snapshot.localUpdates.delete(id);
      else if (snapshot.deliveries.get(id)?.status !== "ready") snapshot.deliveries.set(id, localDelivery);
    }
    snapshot.loaded = true;
    snapshot.failed = false;
  } catch {
    if (!current()) return;
    snapshot.failed = true;
  } finally {
    if (current()) {
      snapshot.request = null;
      updateButtons(root, snapshot);
    }
  }
}
