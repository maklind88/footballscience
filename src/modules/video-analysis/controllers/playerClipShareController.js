import { escapeHtml } from "../components/renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import {
  canRenderPlayerClip,
  maximumCoachMessageLength,
  maximumUnitClipPlayers,
  playerClipDeliveryRange,
  playerClipDeliveryTitle,
  recoverPlayerClipDelivery,
  sharePlayerClip,
} from "../services/playerClipDeliveryService.js";
import { prepareLocalPlayerClipSource } from "../services/localMediaExportService.js";

const squadUnits = [
  { label: "Goalkeepers", roles: ["goalkeeper"] },
  { label: "Back Line", roles: ["defender"] },
  { label: "GK + Back Line", roles: ["goalkeeper", "defender"] },
  { label: "Midfield", roles: ["midfielder"] },
  { label: "Front Line", roles: ["forward"] },
];

function sourceUnavailable(sourceReady, sourceId, range) {
  if (!sourceReady) return "Reconnect this clip’s original local video to send it.";
  if (!sourceId) return "Open the original session in FS Player to send this clip.";
  if (!range) return "This source needs at least 20 seconds of available video before it can be shared.";
  return "";
}

function renderShareForm(recipients, unitRecipients, units, title, range, unavailable) {
  const startInUnitMode = !recipients.length;
  const hasUnit = unitRecipients.length >= 2;
  const options = recipients.map(({ id, name }) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join("");
  const unitOptions = unitRecipients.map(({ id, name }) => `<label><input type="checkbox" name="unitPlayer" value="${escapeHtml(id)}"><span>${escapeHtml(name)}</span></label>`).join("");
  const groups = units.map(({ label, players }, index) => `<option value="${index}">${escapeHtml(label)} (${players.length})</option>`).join("");
  return `
    <header>
      <h2 id="video-analysis-player-clip-share-title">${startInUnitMode ? "Share as a unit" : "Share with player"}</h2>
      ${hasUnit && !startInUnitMode ? '<button type="button" data-player-clip-unit-toggle aria-expanded="false" aria-controls="video-analysis-player-clip-unit">Share as a unit</button>' : ""}
    </header>
    <form data-player-clip-share-form>
      <label data-player-clip-individual ${startInUnitMode ? "hidden" : ""}><span>Player</span>
        <select name="player" required ${startInUnitMode ? "disabled" : ""}>
          ${recipients.length === 1 ? "" : '<option value="">Choose tagged player</option>'}
          ${options}
        </select>
      </label>
      ${hasUnit ? `
        <fieldset id="video-analysis-player-clip-unit" data-player-clip-unit ${startInUnitMode ? "" : "hidden"}>
          <legend>Unit players</legend>
          ${groups ? `<label class="video-analysis-player-clip-share__unit"><span>Unit</span><select name="unitGroup">
            <option value="">Choose players manually</option>${groups}
          </select></label>` : ""}
          <div class="video-analysis-player-clip-share__players">${unitOptions}</div>
          <p data-player-clip-recipient-count></p>
        </fieldset>` : ""}
      <label data-player-clip-title><span>Clip title</span><input name="title" value="${escapeHtml(title)}" maxlength="120" required></label>
      <label data-player-clip-message><span>Message to players (optional)</span>
        <textarea name="coachMessage" rows="3" maxlength="${maximumCoachMessageLength}" placeholder="What should they look for?"></textarea>
      </label>
      ${range ? `<p>${escapeHtml(formatVideoTime(range.startMs))} – ${escapeHtml(formatVideoTime(range.endMs))}
        · ${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format((range.endMs - range.startMs) / 1000)} seconds</p>` : ""}
      ${unavailable ? `<p data-player-clip-source-status>${escapeHtml(unavailable)}</p>` : ""}
      <p role="status" data-player-clip-share-status hidden></p>
      <footer>
        <button type="button" data-player-clip-share-close>Cancel</button>
        <button type="submit" class="video-analysis-clip-editor__save" disabled>Share clip</button>
      </footer>
    </form>`;
}

export function openPlayerClipShare({
  clip, recipients, unitRecipients = recipients, videoRef, sourceId, sourceDurationMs, trigger, repository, onShared,
}) {
  const doc = trigger.ownerDocument;
  const win = doc.defaultView;
  const dialog = doc.createElement("dialog");
  const range = playerClipDeliveryRange(clip, sourceDurationMs);
  const unavailable = sourceUnavailable(canRenderPlayerClip(videoRef), sourceId, range);
  dialog.className = "video-analysis-clip-editor video-analysis-player-clip-share";
  dialog.setAttribute("aria-labelledby", "video-analysis-player-clip-share-title");
  const units = squadUnits.map(({ label, roles }) => ({ label, players: unitRecipients.filter(({ roleGroup }) => roles.includes(roleGroup)) }))
    .filter(({ players }) => players.length >= 2 && players.length <= maximumUnitClipPlayers);
  dialog.innerHTML = renderShareForm(recipients, unitRecipients, units, playerClipDeliveryTitle(clip), range, unavailable);

  const form = dialog.querySelector("form");
  const status = dialog.querySelector("[data-player-clip-share-status]");
  const close = dialog.querySelector("[data-player-clip-share-close]");
  const submit = dialog.querySelector('[type="submit"]');
  const sourceStatus = dialog.querySelector("[data-player-clip-source-status]");
  const unitToggle = dialog.querySelector("[data-player-clip-unit-toggle]");
  const unit = dialog.querySelector("[data-player-clip-unit]");
  const individual = dialog.querySelector("[data-player-clip-individual]");
  const titleField = dialog.querySelector("[data-player-clip-title]");
  const messageField = dialog.querySelector("[data-player-clip-message]");
  const recipientCount = dialog.querySelector("[data-player-clip-recipient-count]");
  const heading = dialog.querySelector("h2");
  const attempt = {};
  let inUnitMode = !recipients.length;
  let busy = false;
  let checking = false;
  let delivered = false;
  let previous = null;
  let reservedHere = false;
  let statusRequest;

  function showStatus(message) {
    status.hidden = !message;
    if (status.textContent !== message) status.textContent = message;
  }

  function selectedRecipients() {
    if (!inUnitMode) return recipients.filter(({ id }) => id === form.elements.player.value);
    const selected = new Set([...unit.querySelectorAll("input:checked")].map(({ value }) => value));
    return unitRecipients.filter(({ id }) => selected.has(id));
  }

  function updateSubmit(selection = selectedRecipients()) {
    const unitPending = !inUnitMode && previous?.status === "uploading" && previous.shareMode === "unit";
    const canResume = previous?.status === "uploading" && !unitPending;
    if (sourceStatus) sourceStatus.hidden = canResume || delivered;
    titleField.hidden = canResume || delivered;
    form.elements.title.disabled = canResume || delivered;
    messageField.hidden = (canResume && !reservedHere) || delivered;
    form.elements.coachMessage.readOnly = canResume && reservedHere;
    messageField.querySelector("span").textContent = inUnitMode ? "Message to players (optional)" : "Message to player (optional)";
    if (recipientCount) recipientCount.textContent = `${selection.length} selected`;
    submit.disabled = busy || checking || delivered || unitPending || (!canResume && Boolean(unavailable))
      || selection.length < (inUnitMode ? 2 : 1) || selection.length > maximumUnitClipPlayers;
    submit.textContent = canResume ? "Resume share" : inUnitMode ? "Share unit clip" : "Share clip";
  }

  async function refreshDeliveryStatus() {
    statusRequest?.abort();
    previous = null;
    reservedHere = false;
    delivered = false;
    checking = false;
    const selection = selectedRecipients();
    if (!selection.length || (inUnitMode && selection.length < 2) || selection.length > maximumUnitClipPlayers) {
      showStatus(inUnitMode ? `Choose 2 to ${maximumUnitClipPlayers} squad players.` : "");
      updateSubmit(selection);
      return;
    }

    const request = new AbortController();
    statusRequest = request;
    checking = true;
    updateSubmit(selection);
    showStatus("Checking delivery…");
    try {
      const ids = selection.map(({ id }) => id);
      const { deliveries } = await repository.playerClipDeliveryStatuses([clip.id], ids[0], {
        signal: request.signal, unitPlayerIds: inUnitMode ? ids : undefined,
      });
      if (request.signal.aborted) return;
      previous = deliveries.find(({ clipId, recipientId, shareMode, targetCount }) => clipId === clip.id && recipientId === ids[0]
        && (!inUnitMode || (shareMode === "unit" && targetCount === ids.length))) || null;
      delivered = previous?.status === "ready";
      if (delivered) showStatus(`Delivered to ${selection.map(({ name }) => name).join(", ")}.`);
      else if (previous?.status === "uploading") {
        showStatus(!inUnitMode && previous.shareMode === "unit"
          ? "Select the unit players to resume this share." : "A previous share can be resumed.");
      } else showStatus(previous?.status === "failed" ? "Previous share did not finish." : "");
    } catch {
      if (!request.signal.aborted) showStatus("Delivery status is unavailable.");
    } finally {
      if (!request.signal.aborted) {
        checking = false;
        updateSubmit(selection);
      }
    }
  }

  unitToggle?.addEventListener("click", () => {
    inUnitMode = !inUnitMode;
    heading.textContent = inUnitMode ? "Share as a unit" : "Share with player";
    unitToggle.textContent = inUnitMode ? "Share individually" : "Share as a unit";
    unitToggle.setAttribute("aria-expanded", String(inUnitMode));
    individual.hidden = inUnitMode;
    form.elements.player.disabled = inUnitMode;
    unit.hidden = !inUnitMode;
    if (!inUnitMode) form.elements.player.focus();
    else unit.querySelector("input")?.focus();
    void refreshDeliveryStatus();
  });
  form.addEventListener("change", (event) => {
    const { name, value } = event.target;
    if (name === "unitGroup" && value !== "") {
      const players = new Set(units[Number(value)].players.map(({ id }) => id));
      for (const checkbox of unit.querySelectorAll('[name="unitPlayer"]')) checkbox.checked = players.has(checkbox.value);
    }
    if (name === "unitPlayer" && form.elements.unitGroup) form.elements.unitGroup.value = "";
    if (["player", "unitPlayer", "unitGroup"].includes(name)) void refreshDeliveryStatus();
  });
  dialog.addEventListener("cancel", (event) => {
    event.stopPropagation();
    if (busy) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    statusRequest?.abort();
    dialog.remove();
    trigger.focus({ preventScroll: true });
  }, { once: true });
  close.addEventListener("click", () => dialog.close());

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled || busy) return;
    const chosen = selectedRecipients();
    const requestedTitle = form.elements.title.value.trim();
    if (!requestedTitle) {
      showStatus("Enter a clip title.");
      return;
    }

    busy = true;
    const fields = [...form.elements, ...(unitToggle ? [unitToggle] : [])].filter((field) => !field.disabled);
    fields.forEach((field) => { field.disabled = true; });
    const recipientIds = chosen.map(({ id }) => id);
    try {
      const recovered = await recoverPlayerClipDelivery({
        clipId: clip.id, recipientId: recipientIds[0], delivery: previous, repository, onStage: showStatus,
        targetCount: recipientIds.length,
      });
      if (!recovered) {
        if (unavailable) {
          previous = null;
          showStatus("The previous upload hasn’t reached storage yet.");
          return;
        }
        await sharePlayerClip({
          clip, title: requestedTitle, range, recipientId: recipientIds[0], coachMessage: form.elements.coachMessage.value,
          unitRecipientIds: inUnitMode ? recipientIds : undefined, videoRef, sourceId, win, repository, attempt,
          onStage: showStatus,
          onReserved: ({ assetId, status, shareMode }) => {
            reservedHere = true;
            previous = { assetId, status, shareMode, clipId: clip.id, recipientId: recipientIds[0] };
          },
        });
      }
      delivered = true;
      const names = chosen.map(({ name }) => name).join(", ");
      showStatus(`Delivered to ${names}.`);
      submit.hidden = true;
      close.textContent = "Done";
      close.disabled = false;
      close.focus();
      onShared?.(names);
    } catch (error) {
      showStatus(error?.name === "TimeoutError" ? "Sharing timed out. Resume to check the result." : error?.message || "Could not share this clip.");
    } finally {
      busy = false;
      if (!delivered) {
        fields.forEach((field) => { field.disabled = false; });
        updateSubmit(chosen);
      }
    }
  });

  doc.body.append(dialog);
  dialog.showModal();
  void refreshDeliveryStatus();
  if (!unavailable) void prepareLocalPlayerClipSource({ videoRef, win, background: true }).catch(() => {});
  return dialog;
}
