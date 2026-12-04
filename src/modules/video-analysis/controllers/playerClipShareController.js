import { escapeHtml } from "../components/renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import {
  canRenderPlayerClip,
  maximumUnitClipPlayers,
  playerClipDeliveryRange,
  playerClipDeliveryTitle,
  recoverPlayerClipDelivery,
  sharePlayerClip,
} from "../services/playerClipDeliveryService.js";
import { prepareLocalPlayerClipSource } from "../services/localMediaExportService.js";

function sourceUnavailable(sourceReady, sourceId, range) {
  if (!sourceReady) return "Reconnect this clip’s original local video to send it.";
  if (!sourceId) return "Open the original session in FS Player to send this clip.";
  if (!range) return "This source needs at least 20 seconds of available video before it can be shared.";
  return "";
}

function renderShareForm(recipients, title, range, unavailable) {
  const options = recipients.map(({ id, name }) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join("");
  const unitOptions = recipients.map(({ id, name }) => `<label><input type="checkbox" name="unitPlayer" value="${escapeHtml(id)}"><span>${escapeHtml(name)}</span></label>`).join("");
  return `
    <header>
      <h2 id="video-analysis-player-clip-share-title">Share with player</h2>
      ${recipients.length > 1 ? '<button type="button" data-player-clip-unit-toggle aria-expanded="false" aria-controls="video-analysis-player-clip-unit">Share as a unit</button>' : ""}
    </header>
    <form data-player-clip-share-form>
      <label data-player-clip-individual><span>Player</span>
        <select name="player" required>
          ${recipients.length === 1 ? "" : '<option value="">Choose tagged player</option>'}
          ${options}
        </select>
      </label>
      ${recipients.length > 1 ? `
        <fieldset id="video-analysis-player-clip-unit" data-player-clip-unit hidden>
          <legend>Unit players</legend>
          <div class="video-analysis-player-clip-share__players">${unitOptions}</div>
        </fieldset>` : ""}
      <label data-player-clip-title><span>Clip title</span><input name="title" value="${escapeHtml(title)}" maxlength="120" required></label>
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
  clip, recipients, videoRef, sourceId, sourceDurationMs, trigger, repository, onShared,
}) {
  const doc = trigger.ownerDocument;
  const win = doc.defaultView;
  const dialog = doc.createElement("dialog");
  const range = playerClipDeliveryRange(clip, sourceDurationMs);
  const unavailable = sourceUnavailable(canRenderPlayerClip(videoRef), sourceId, range);
  dialog.className = "video-analysis-clip-editor video-analysis-player-clip-share";
  dialog.setAttribute("aria-labelledby", "video-analysis-player-clip-share-title");
  dialog.innerHTML = renderShareForm(recipients, playerClipDeliveryTitle(clip), range, unavailable);

  const form = dialog.querySelector("form");
  const status = dialog.querySelector("[data-player-clip-share-status]");
  const close = dialog.querySelector("[data-player-clip-share-close]");
  const submit = dialog.querySelector('[type="submit"]');
  const sourceStatus = dialog.querySelector("[data-player-clip-source-status]");
  const unitToggle = dialog.querySelector("[data-player-clip-unit-toggle]");
  const unit = dialog.querySelector("[data-player-clip-unit]");
  const individual = dialog.querySelector("[data-player-clip-individual]");
  const titleField = dialog.querySelector("[data-player-clip-title]");
  const heading = dialog.querySelector("h2");
  const attempt = {};
  let inUnitMode = false;
  let busy = false;
  let checking = false;
  let delivered = false;
  let previous = null;
  let statusRequest;

  function showStatus(message) {
    status.hidden = !message;
    if (status.textContent !== message) status.textContent = message;
  }

  function selectedRecipients() {
    if (!inUnitMode) return recipients.filter(({ id }) => id === form.elements.player.value);
    const selected = new Set([...unit.querySelectorAll("input:checked")].map(({ value }) => value));
    return recipients.filter(({ id }) => selected.has(id));
  }

  function updateSubmit(selection = selectedRecipients()) {
    const unitPending = !inUnitMode && previous?.status === "uploading" && previous.shareMode === "unit";
    const canResume = previous?.status === "uploading" && !unitPending;
    if (sourceStatus) sourceStatus.hidden = canResume || delivered;
    titleField.hidden = canResume || delivered;
    form.elements.title.disabled = canResume || delivered;
    submit.disabled = busy || checking || delivered || unitPending || (!canResume && Boolean(unavailable))
      || selection.length < (inUnitMode ? 2 : 1) || selection.length > maximumUnitClipPlayers;
    submit.textContent = canResume ? "Resume share" : inUnitMode ? "Share unit clip" : "Share clip";
  }

  async function refreshDeliveryStatus() {
    statusRequest?.abort();
    previous = null;
    delivered = false;
    checking = false;
    const selection = selectedRecipients();
    if (!selection.length || (inUnitMode && selection.length < 2) || selection.length > maximumUnitClipPlayers) {
      showStatus(inUnitMode ? `Choose 2 to ${maximumUnitClipPlayers} tagged players.` : "");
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
    if (["player", "unitPlayer"].includes(event.target.name)) void refreshDeliveryStatus();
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
          clip, title: requestedTitle, range, recipientId: recipientIds[0],
          unitRecipientIds: inUnitMode ? recipientIds : undefined, videoRef, sourceId, win, repository, attempt,
          onStage: showStatus,
          onReserved: ({ assetId, status, shareMode }) => {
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
