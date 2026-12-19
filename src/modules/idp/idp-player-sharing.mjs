import { idpShareStatusScope, playerSeenLabel, syncIdpShareStatus } from "./idp-player-share-status.mjs";

const publisherRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);
const observationTypes = new Set(["Coach Note", "Training Observation", "Match Observation", "Leadership Note"]);
const goalStatuses = new Set(["active", "paused", "achieved", "at_risk"]);
const kindLabels = new Map([["focus", "focus"], ["goal", "goal"], ["observation", "observation"], ["exercise", "exercise"]]);
const savedIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const shareIcon = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <circle cx="18" cy="5" r="3"></circle>
  <circle cx="6" cy="12" r="3"></circle>
  <circle cx="18" cy="19" r="3"></circle>
  <path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4"></path>
  <path class="idp-share-slash" d="M3 3 21 21"></path>
</svg>`;

function escapeHtml(value = "") {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export function canSharePlayerDevelopment(options = {}) {
  return publisherRoles.has(options.currentUser?.role)
    && /north carolina courage/i.test(options.teamName || "");
}

// Keep the export and video analysis dependencies out of the player list and preview.
export function handleIdpClipSharingClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-clip-share], [data-idp-clip-share-selected]");
  if (!trigger) return false;
  event.preventDefault();
  const scope = idpShareStatusScope(runtime);
  if (!scope || runtime.pendingClipShare === trigger) return true;
  const selection = () => trigger.hasAttribute("data-idp-clip-share-selected")
    ? JSON.stringify(runtime.store.getState().ui.selectedClipBankIds) : trigger.dataset.idpClipShare;
  const requested = selection();
  runtime.pendingClipShare = trigger;
  trigger.setAttribute("aria-busy", "true");
  runtime.runAction(async () => {
    const current = () => runtime.pendingClipShare === trigger && trigger.getClientRects().length
      && runtime.context.ui.idpWorkspace?.contains(trigger) && idpShareStatusScope(runtime) === scope
      && runtime.context.canEdit() && canSharePlayerDevelopment(runtime.context) && selection() === requested;
    try {
      const { openIdpClipSharing } = await import("./idp-clip-sharing.mjs");
      if (current()) openIdpClipSharing(trigger, runtime);
    } catch {
      if (current()) throw new Error("Clip sharing could not open. Reload IDP and try again.");
    } finally {
      if (runtime.pendingClipShare === trigger) runtime.pendingClipShare = null;
      trigger.removeAttribute("aria-busy");
    }
  });
  return true;
}

export function renderPlayerShareIcon() {
  return `${shareIcon}<span class="idp-share-tooltip" aria-hidden="true">Share with player</span><span data-idp-share-seen-mark hidden aria-hidden="true"></span>`;
}

export function renderIdpPlayerSharingButton(kind, record = {}) {
  if (!kindLabels.has(kind) || !savedIdPattern.test(record.id || "")) return "";
  if (kind === "goal" && !goalStatuses.has(record.status || "active")) return "";
  if (kind === "exercise" && record.status !== "active") return "";
  if (kind === "observation" && !observationTypes.has(record.evidenceType)) return "";
  const label = kindLabels.get(kind);
  return `<button type="button" class="idp-share-record-button idp-share-icon-button"
    data-idp-share-kind="${label}" data-idp-share-id="${record.id}" data-idp-share-status="pending"
    aria-label="Share ${label} with player" aria-description="Checking sharing status.">${renderPlayerShareIcon()}</button>`;
}

function validItem(item, kind, id) {
  return item?.kind === kind && item.id === id && Number.isInteger(item.revision)
    && Number.isInteger(item.sourceVersion) && typeof item.title === "string";
}

function getPlayer(runtime) {
  const state = runtime.store.getState();
  const profile = state.playerDetail?.profile;
  return profile?.playerId === state.ui.selectedPlayerId ? profile : null;
}

function observationPlacement(item) {
  if (item.kind !== "observation" || !item.focusId) return "";
  return `<label class="idp-share-placement"><input type="checkbox" name="standalone" ${item.standalone ? "checked" : ""}> Share separately from the focus</label>`;
}

function renderPreview(item) {
  const status = item.visible ? ""
    : item.published ? "Shared. Hidden while the linked focus is unavailable."
      : "Internal · Only visible to staff";
  const sourceChanged = item.published && item.publishedSourceVersion != null
    && item.publishedSourceVersion !== item.sourceVersion;
  const seen = playerSeenLabel(item);
  const context = item.dueOn ? `Due ${item.dueOn}`
    : item.observedAt ? `Observed ${item.observedAt.slice(0, 10)}` : "";
  return `
    <div class="idp-share-form-body">
      ${status ? `<p class="idp-share-status">${status}</p>` : ""}
      ${sourceChanged ? '<p class="idp-share-status">The player sees the previously shared version. Review the current content before sharing the update.</p>' : ""}
      ${seen ? `<p class="idp-share-status">${escapeHtml(seen)}</p>` : ""}
      <div class="idp-share-preview">
        <strong>${escapeHtml(item.title)}</strong>
        ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
        ${context ? `<small>${escapeHtml(context)}</small>` : ""}
      </div>
      ${item.kind === "exercise" ? '<p class="idp-share-status">Share the saved exercise under Pitch in the Player App.</p>' : ""}
      ${item.kind === "focus" ? `<label><span>Next step for the player <small>(optional)</small></span><textarea name="nextStep" maxlength="800" rows="3">${escapeHtml(item.nextStep)}</textarea></label>` : ""}
      ${observationPlacement(item)}
    </div>
    <div class="idp-action-form-actions">
      ${item.published ? '<button type="submit" name="operation" value="withdraw" class="idp-secondary-action">Remove from player view</button>' : ""}
      <button type="submit" name="operation" value="publish">${item.published ? "Update shared preview" : "Share with player"}</button>
    </div>
  `;
}

export function handleIdpPlayerSharingClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-share-kind][data-idp-share-id]");
  if (!trigger || !runtime) return false;
  const profile = getPlayer(runtime);
  const { idpShareKind: kind, idpShareId: id } = trigger.dataset;
  if (!profile || !kindLabels.has(kind) || !savedIdPattern.test(id)) return true;
  const scope = idpShareStatusScope(runtime);
  event.preventDefault();

  const doc = trigger.ownerDocument;
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-action-dialog idp-share-dialog idp-record-share-dialog";
  dialog.setAttribute("aria-labelledby", "idp-share-dialog-title");
  dialog.innerHTML = `
    <header>
      <div>
        <h2 id="idp-share-dialog-title">Share ${kindLabels.get(kind)}</h2>
        <span>Preview for ${escapeHtml(profile.playerName || "this player")}</span>
      </div>
      <div class="idp-share-dialog-header-actions">
        <span class="idp-share-dialog-badge" hidden>Shared</span>
        <button type="button" class="idp-dialog-close" data-idp-share-close aria-label="Close" autofocus>×</button>
      </div>
    </header>
    <form class="idp-action-form"></form>
    <p class="idp-share-feedback" role="status" aria-live="polite" tabindex="-1">Loading player preview…</p>
    <button type="button" class="idp-share-record-button" data-idp-share-reload hidden>Reload player preview</button>
  `;
  const form = dialog.querySelector("form");
  const feedback = dialog.querySelector("[role='status']");
  const badge = dialog.querySelector(".idp-share-dialog-badge");
  const close = dialog.querySelector("[data-idp-share-close]");
  const reload = dialog.querySelector("[data-idp-share-reload]");
  const stillCurrent = () => dialog.open && idpShareStatusScope(runtime) === scope;
  let item;
  let saving = false;
  let mustReload = false;
  close.addEventListener("click", () => dialog.close());
  function showPreview(preview) {
    item = preview;
    badge.hidden = !item.published || !item.visible;
    form.innerHTML = renderPreview(item);
  }

  async function loadPreview() {
    item = null;
    mustReload = false;
    form.replaceChildren();
    badge.hidden = true;
    reload.hidden = true;
    feedback.classList.remove("is-visually-hidden");
    feedback.textContent = "Loading player preview…";
    try {
      const result = await runtime.api.loadPlayerSharingItem(profile.playerId, kind, id);
      if (!stillCurrent()) return;
      const preview = result.sharing?.item;
      if (!validItem(preview, kind, id)) throw new Error("Player preview is unavailable.");
      showPreview(preview);
      feedback.textContent = "";
    } catch (error) {
      if (stillCurrent()) feedback.textContent = error?.message || "Player preview is unavailable.";
    }
  }
  reload.addEventListener("click", () => void loadPreview());
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }, { once: true });
  dialog.addEventListener("submit", async (submitEvent) => {
    submitEvent.preventDefault();
    if (saving || mustReload || !item || !stillCurrent()) return;
    const operation = submitEvent.submitter?.value;
    if (operation !== "publish" && operation !== "withdraw") return;
    const change = { kind, id, operation, revision: item.revision };
    if (operation === "publish") {
      change.sourceVersion = item.sourceVersion;
      if (kind === "focus") change.nextStep = form.elements.nextStep.value.trim();
      if (kind === "observation" && form.elements.standalone) change.standalone = form.elements.standalone.checked;
    }
    const submitters = [...form.querySelectorAll("button[type='submit']")];
    saving = true;
    submitters.forEach((button) => { button.disabled = true; });
    feedback.classList.remove("is-visually-hidden");
    feedback.textContent = operation === "publish" ? "Sharing…" : "Removing from player view…";
    try {
      const result = await runtime.api.savePlayerSharingItem(profile.playerId, change);
      const next = result.sharing?.item;
      if (!validItem(next, kind, id)) throw new Error("Sharing status could not be confirmed.");
      if (idpShareStatusScope(runtime) === scope) {
        void syncIdpShareStatus(runtime, { confirmedItem: next });
      }
      if (!stillCurrent()) return;
      showPreview(next);
      reload.hidden = true;
      feedback.classList.toggle("is-visually-hidden", operation === "publish");
      feedback.textContent = operation === "publish"
        ? `Shared with ${profile.playerName || "the player"}.`
        : "Removed from player view.";
    } catch (error) {
      if (!stillCurrent()) return;
      feedback.textContent = error?.message || "Sharing could not be updated. Try again.";
      mustReload = error?.status === 409;
      reload.hidden = !mustReload;
    } finally {
      saving = false;
      submitters.forEach((button) => { button.disabled = mustReload; });
      if (stillCurrent()) {
        const target = feedback.classList.contains("is-visually-hidden") ? close : feedback;
        target.focus({ preventScroll: true });
      }
    }
  });

  doc.body.append(dialog);
  dialog.showModal();
  void loadPreview();
  return true;
}
