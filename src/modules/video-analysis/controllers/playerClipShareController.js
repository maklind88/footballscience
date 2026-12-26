import { escapeHtml } from "../components/renderHelpers.js";
import { renderClipConfirmation, renderClipRecipients } from "../components/PlayerClipRecipients.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { drawingVersion, playerDrawingExport } from "../services/playerDrawingExport.js";
import {
  canRenderPlayerClip,
  maximumCoachMessageLength,
  maximumUnitClipPlayers,
  playerClipDeliveryRange,
  playerClipDeliveryTitle,
  recoverPlayerClipDelivery,
  sharePlayerClip,
} from "../services/playerClipDeliveryService.js";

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
  if (!range) return "Select 1 to 120 seconds entirely within the original video.";
  return "";
}

function deliveryRangeText(range, drawing) {
  if (!range) return "";
  const stamp = ms => formatVideoTime(ms) + (ms % 1000 ? "." + String(ms % 1000).padStart(3, "0") : "");
  const seconds = (range.endMs - range.startMs) / 1000;
  const pause = drawing ? ` + ${drawing.pauseMs / 1000} s pause` : "";
  return `${stamp(range.startMs)} – ${stamp(range.endMs)} · ${seconds} ${seconds === 1 ? "second" : "seconds"}${pause}`;
}

function renderShareForm(recipients, unitRecipients, units, title, range, unavailable, canReconnect, drawing) {
  const startInUnitMode = !recipients.length;
  const hasUnit = unitRecipients.length > 0;
  const options = recipients.map(({ id, name }) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join("");
  return `
    <header>
      <h2 id="video-analysis-player-clip-share-title">Share with a player</h2>
      ${hasUnit && !startInUnitMode ? '<button type="button" data-player-clip-unit-toggle aria-expanded="false" aria-controls="video-analysis-player-clip-unit">Choose from squad</button>' : ""}
    </header>
    <form data-player-clip-share-form>
      <section data-clip-confirmation hidden></section>
      <div class="fs-clip-options">
      <label data-player-clip-individual ${startInUnitMode ? "hidden" : ""}><span>Player</span>
        <select name="player" required ${startInUnitMode ? "disabled" : ""}>
          ${recipients.length === 1 ? "" : '<option value="">Choose tagged player</option>'}
          ${options}
        </select>
      </label>
      ${renderClipRecipients(unitRecipients, recipients, units, startInUnitMode)}
      <label data-player-clip-title><span>Clip title</span><input name="title" value="${escapeHtml(title)}" maxlength="120" required></label>
      <label data-player-clip-message><span>Message to players (optional)</span>
        <textarea name="coachMessage" rows="3" maxlength="${maximumCoachMessageLength}" aria-describedby="player-clip-cue-tip" placeholder="0:04 Watch the defender’s first step"></textarea>
      </label>
      <small id="player-clip-cue-tip">Start with a clip time like 0:04 to let players jump to that moment.</small>
      <p data-player-clip-delivery-range ${range ? "" : "hidden"}>${escapeHtml(deliveryRangeText(range, drawing))}</p>
      <details class="fs-delivery-preview">
        <summary>Player app preview</summary>
        <div><small></small><strong></strong><span></span><p></p></div>
      </details>
      <p data-player-clip-source-status ${unavailable ? "" : "hidden"}>${escapeHtml(unavailable)}</p>
      ${canReconnect ? `<button type="button" data-player-clip-source-reconnect>Reconnect original video</button>
        <input type="file" data-player-clip-source-file accept="video/*,.mkv,.mov,.m4v" hidden>` : ""}
      </div>
      <p role="status" data-player-clip-share-status hidden></p>
      <footer>
        <button type="button" data-player-clip-share-close>Cancel</button>
        <button type="submit" class="video-analysis-clip-editor__save" disabled>Review &amp; share</button>
      </footer>
    </form>`;
}

export function openPlayerClipShare({
  clip, recipients, unitRecipients = recipients, videoRef, sourceId, sourceDurationMs, trigger, repository, onShared, sourceSession,
}) {
  const doc = trigger.ownerDocument;
  const win = doc.defaultView;
  const dialog = doc.createElement("dialog");
  let range, unavailable, drawing;
  function checkSource() {
    range = playerClipDeliveryRange(clip, sourceDurationMs);
    unavailable = sourceUnavailable(canRenderPlayerClip(videoRef), sourceId, range);
    drawing = null;
    if (!unavailable) {
      try { drawing = playerDrawingExport(clip, range, videoRef.localVideoIdentifier); }
      catch (error) { unavailable = error.message; }
    }
  }
  checkSource();
  const sourceText = message => message && sourceSession && clip.videoTitle ? `${message} (${clip.videoTitle})` : message;
  dialog.className = "video-analysis-clip-editor video-analysis-player-clip-share";
  dialog.setAttribute("aria-labelledby", "video-analysis-player-clip-share-title");
  const units = squadUnits.map(({ label, roles }) => ({ label, players: unitRecipients.filter(({ roleGroup }) => roles.includes(roleGroup)) }))
    .filter(({ players }) => players.length >= 2 && players.length <= maximumUnitClipPlayers);
  dialog.innerHTML = renderShareForm(recipients, unitRecipients, units, playerClipDeliveryTitle(clip), range, sourceText(unavailable), sourceSession?.canReconnect(), drawing);

  const form = dialog.querySelector("form");
  const status = dialog.querySelector("[data-player-clip-share-status]");
  const close = dialog.querySelector("[data-player-clip-share-close]");
  const submit = dialog.querySelector('[type="submit"]');
  const sourceStatus = dialog.querySelector("[data-player-clip-source-status]");
  const rangeLabel = dialog.querySelector("[data-player-clip-delivery-range]");
  const reconnect = dialog.querySelector("[data-player-clip-source-reconnect]");
  const fileInput = dialog.querySelector("[data-player-clip-source-file]");
  const unitToggle = dialog.querySelector("[data-player-clip-unit-toggle]");
  const unit = dialog.querySelector("[data-player-clip-unit]");
  const individual = dialog.querySelector("[data-player-clip-individual]");
  const titleField = dialog.querySelector("[data-player-clip-title]");
  const messageField = dialog.querySelector("[data-player-clip-message]");
  const recipientCount = dialog.querySelector("[data-player-clip-recipient-count]");
  const selectedNames = dialog.querySelector("[data-player-clip-selected-names]");
  const confirmation = dialog.querySelector("[data-clip-confirmation]");
  const options = dialog.querySelector(".fs-clip-options");
  const heading = dialog.querySelector("h2");
  let reviewed = "";
  const attempt = {};
  let inUnitMode = !recipients.length;
  let busy = false;
  let updatingSource = false;
  let checking = false;
  let delivered = false;
  let previous = null;
  let reservedHere = false;
  let statusRequest;

  function showStatus(message) {
    status.hidden = !message;
    if (status.textContent !== message) status.textContent = message;
  }

  function setReview(summary = null) {
    reviewed = summary ? JSON.stringify(summary) : "";
    options.hidden = Boolean(summary);
    if (unitToggle) unitToggle.hidden = Boolean(summary);
    confirmation.hidden = !summary;
    confirmation.innerHTML = summary ? renderClipConfirmation(summary) : "";
    heading.textContent = summary ? "Review clip" : "Share with a player";
    close.textContent = summary ? "Back" : "Cancel";
    form.scrollTop = 0;
    updateSubmit();
    if (summary) close.focus();
    else submit.focus();
  }

  function selectedRecipients() {
    if (!inUnitMode) return recipients.filter(({ id }) => id === form.elements.player.value);
    const selected = new Set([...unit.querySelectorAll("input:checked")].map(({ value }) => value));
    return unitRecipients.filter(({ id }) => selected.has(id));
  }

  const preview = form.querySelector(".fs-delivery-preview");
  function updatePreview(selection) {
    preview.querySelector("small").textContent = selection.map(p => p.name).join(", ") || "No player selected";
    preview.querySelector("strong").textContent = form.elements.title.value.trim();
    preview.querySelector("span").textContent = deliveryRangeText(range);
    preview.querySelector("p").textContent = form.elements.coachMessage.value.trim();
  }
  form.addEventListener("input", () => updatePreview(selectedRecipients()));

  function updateSubmit(selection = selectedRecipients()) {
    const unitPending = !inUnitMode && previous?.status === "uploading" && previous.shareMode === "unit";
    const canResume = previous?.status === "uploading" && !unitPending;
    preview.hidden = canResume || delivered;
    updatePreview(selection);
    sourceStatus.hidden = canResume || delivered || !sourceStatus.textContent;
    if (reconnect) {
      reconnect.hidden = canResume || delivered || canRenderPlayerClip(videoRef);
      reconnect.disabled = updatingSource || busy;
    }
    titleField.hidden = canResume || delivered;
    form.elements.title.disabled = canResume || delivered;
    messageField.hidden = (canResume && !reservedHere) || delivered;
    form.querySelector("#player-clip-cue-tip").hidden = canResume || delivered;
    form.elements.coachMessage.readOnly = canResume && reservedHere;
    messageField.querySelector("span").textContent = selection.length > 1 ? "Message to players (optional)" : "Message to player (optional)";
    if (recipientCount) recipientCount.textContent = `${selection.length} selected`;
    if (selectedNames) selectedNames.textContent = selection.length <= 2 ? selection.map(p => p.name).join(", ") : "";
    submit.disabled = busy || updatingSource || checking || delivered || unitPending || (!canResume && Boolean(unavailable))
      || !selection.length || selection.length > maximumUnitClipPlayers;
    submit.textContent = canResume ? "Resume share" : reviewed ? "Share clip" : "Review & share";
  }

  async function updateSource(action) {
    if (busy || updatingSource) return;
    updatingSource = true;
    const isCurrent = () => dialog.open;
    updateSubmit();
    try {
      await action(isCurrent);
      if (!isCurrent()) return;
      const next = await sourceSession.read();
      if (!isCurrent()) return;
      ({ videoRef, sourceId, sourceDurationMs } = next);
      checkSource();
      sourceStatus.textContent = sourceText(unavailable);
      rangeLabel.hidden = !range;
      rangeLabel.textContent = deliveryRangeText(range, drawing);
      if (clip.playlistEdits?.drawings?.length) void refreshDeliveryStatus();
    } catch (error) {
      if (isCurrent()) sourceStatus.textContent = sourceText(error?.message || "Could not reconnect the original video.");
    } finally {
      updatingSource = false;
      if (isCurrent()) updateSubmit();
    }
  }

  async function refreshDeliveryStatus() {
    statusRequest?.abort();
    previous = null;
    reservedHere = false;
    delivered = false;
    checking = false;
    const selection = selectedRecipients();
    if (!selection.length || selection.length > maximumUnitClipPlayers) {
      showStatus(inUnitMode ? `Choose 1 to ${maximumUnitClipPlayers} squad players.` : "");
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
      const version = await drawingVersion(drawing, win.crypto);
      if (request.signal.aborted) return;
      previous = deliveries.find(({ clipId, recipientId, shareMode, targetCount, startMs, endMs, drawingSha256 }) => clipId === clip.id && recipientId === ids[0]
        && (drawingSha256 || "") === version && !(unavailable && clip.playlistEdits?.drawings?.length)
        && (startMs == null || (startMs === Number(clip.startMs ?? clip.start_ms) && endMs === Number(clip.endMs ?? clip.end_ms)))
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
    unitToggle.textContent = inUnitMode ? "Choose tagged player" : "Choose from squad";
    unitToggle.setAttribute("aria-expanded", String(inUnitMode));
    individual.hidden = inUnitMode;
    form.elements.player.disabled = inUnitMode;
    unit.hidden = !inUnitMode;
    if (!inUnitMode) form.elements.player.focus();
    else unit.querySelector("input")?.focus();
    void refreshDeliveryStatus();
  });
  function choosePlayers(players) {
    const ids = new Set(players.map(player => player.id));
    for (const input of unit.querySelectorAll('[name="unitPlayer"]')) input.checked = ids.has(input.value);
  }
  unit?.addEventListener("click", event => {
    const choice = event.target.closest("[data-select-players]")?.dataset.selectPlayers;
    if (!choice || busy) return;
    choosePlayers(choice === "all" ? unitRecipients : choice === "tagged" ? recipients : []);
    if (form.elements.unitGroup) form.elements.unitGroup.value = "";
    void refreshDeliveryStatus();
  });
  form.addEventListener("change", (event) => {
    const { name, value } = event.target;
    if (name === "unitGroup" && value !== "") {
      choosePlayers(units[Number(value)].players);
    }
    if (name === "unitPlayer" && form.elements.unitGroup) form.elements.unitGroup.value = "";
    if (["player", "unitPlayer", "unitGroup"].includes(name)) void refreshDeliveryStatus();
  });
  dialog.addEventListener("cancel", (event) => {
    event.stopPropagation();
    if (busy || (reviewed && !delivered)) event.preventDefault();
    if (reviewed && !busy && !delivered) setReview();
  });
  dialog.addEventListener("close", () => {
    statusRequest?.abort();
    sourceSession?.dispose();
    dialog.remove();
    trigger.focus({ preventScroll: true });
  }, { once: true });
  close.addEventListener("click", () => reviewed && !delivered ? setReview() : dialog.close());
  reconnect?.addEventListener("click", () => void updateSource(isCurrent => sourceSession.pick(fileInput, isCurrent)));
  fileInput?.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void updateSource(isCurrent => sourceSession.connect(file, isCurrent));
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled || busy) return;
    const chosen = selectedRecipients();
    const requestedTitle = form.elements.title.value.trim();
    if (!requestedTitle) {
      showStatus("Enter a clip title.");
      return;
    }
    const message = form.elements.coachMessage.value.trim();
    const cue = message.match(/^(\d{1,2}):(\d{2})(?!\s*(?:am|pm)\b)(?=\s|$|[-–—])/i);
    if (range && previous?.status !== "uploading" && cue
        && (Number(cue[2]) > 59 || (Number(cue[1]) * 60 + Number(cue[2])) * 1000 >= range.endMs - range.startMs)) {
      showStatus("Choose a time within the shared clip, starting at 0:00.");
      form.elements.coachMessage.focus();
      return;
    }
    const summary = { selection: chosen, title: requestedTitle, message, time: deliveryRangeText(range, drawing) };
    if (previous?.status !== "uploading" && reviewed !== JSON.stringify(summary)) {
      setReview(summary);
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
        if (unavailable || (previous?.status === "uploading" && !reservedHere)) {
          previous = null;
          showStatus("Previous upload unavailable. Review the clip before sharing again.");
          return;
        }
        await sharePlayerClip({
          clip, title: requestedTitle, range, recipientId: recipientIds[0], coachMessage: form.elements.coachMessage.value,
          unitRecipientIds: inUnitMode ? recipientIds : undefined, videoRef, sourceId, win, repository, attempt,
          onStage: showStatus,
          onReserved: ({ assetId, status, shareMode }) => {
            reservedHere = true;
            previous = { assetId, status, shareMode, targetCount: recipientIds.length, clipId: clip.id, recipientId: recipientIds[0] };
          },
        });
      }
      delivered = true;
      if (reviewed) heading.textContent = "Clip shared";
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
  if (sourceSession) void updateSource(sourceSession.restore);
  return dialog;
}
