import { escapeHtml } from "../components/renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { canRenderPlayerClip, playerClipDeliveryRange, playerClipDeliveryTitle, sharePlayerClip } from "../services/playerClipDeliveryService.js";
import { prepareLocalPlayerClipSource } from "../services/localMediaExportService.js";

export function openPlayerClipShare({
  clip, recipients, videoRef, sourceId, sourceDurationMs, trigger, repository, onShared,
}) {
  const document = trigger.ownerDocument;
  const win = document.defaultView;
  const dialog = document.createElement("dialog");
  const range = playerClipDeliveryRange(clip, sourceDurationMs);
  const sourceReady = canRenderPlayerClip(videoRef);
  const title = playerClipDeliveryTitle(clip);
  let unavailable = "";
  if (!sourceReady) unavailable = "Reconnect this clip’s original local video before sharing.";
  else if (!sourceId) unavailable = "Open the clip’s original session in FS Player before sharing.";
  else if (!range) unavailable = "This source needs at least 20 seconds of available video before it can be shared.";

  dialog.className = "video-analysis-clip-editor video-analysis-player-clip-share";
  dialog.setAttribute("aria-labelledby", "video-analysis-player-clip-share-title");
  dialog.innerHTML = `
    <header>
      <h2 id="video-analysis-player-clip-share-title">Share with player</h2>
    </header>
    <form data-player-clip-share-form>
      ${unavailable ? `<p>${escapeHtml(unavailable)}</p>` : `
        <label><span>Player</span>
          <select name="player" required>
            ${recipients.length === 1 ? "" : '<option value="">Choose tagged player</option>'}
            ${recipients.map(({ id, name }) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join("")}
          </select>
        </label>
        <label><span>Clip title</span><input name="title" value="${escapeHtml(title)}" maxlength="120" required></label>
        <p>${escapeHtml(formatVideoTime(range.startMs))} – ${escapeHtml(formatVideoTime(range.endMs))}
          · ${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format((range.endMs - range.startMs) / 1000)} seconds</p>
      `}
      <p role="status" data-player-clip-share-status hidden></p>
      <footer>
        <button type="button" data-player-clip-share-close>${unavailable ? "Close" : "Cancel"}</button>
        ${unavailable ? "" : '<button type="submit" class="video-analysis-clip-editor__save">Share clip</button>'}
      </footer>
    </form>
  `;
  const form = dialog.querySelector("form");
  const status = dialog.querySelector("[data-player-clip-share-status]");
  const close = dialog.querySelector("[data-player-clip-share-close]");
  const submit = dialog.querySelector('[type="submit"]');
  const attempt = {};
  let busy = false;

  function showStatus(message) {
    status.hidden = false;
    if (status.textContent !== message) status.textContent = message;
  }

  dialog.addEventListener("cancel", (event) => {
    event.stopPropagation();
    if (busy) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    trigger.focus({ preventScroll: true });
  }, { once: true });
  close.addEventListener("click", () => dialog.close());

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || unavailable || !submit) return;
    const chosen = recipients.find(({ id }) => id === form.elements.player.value);
    const requestedTitle = form.elements.title.value.trim();
    if (!chosen || !requestedTitle) {
      showStatus("Choose a tagged player and enter a clip title.");
      return;
    }

    busy = true;
    const fields = [...form.elements];
    fields.forEach((field) => { field.disabled = true; });
    let shared = false;
    try {
      await sharePlayerClip({
        clip, title: requestedTitle, range, recipientId: chosen.id, videoRef, sourceId, win, repository, attempt, onStage: showStatus,
      });
      shared = true;
      showStatus(`Shared with ${chosen.name}.`);
      submit.hidden = true;
      close.textContent = "Done";
      close.disabled = false;
      close.focus();
      onShared?.(chosen.name);
    } catch (error) {
      submit.textContent = "Retry share";
      const message = error?.name === "TimeoutError"
        ? "Sharing timed out. Retry to continue."
        : error?.message || "Could not share this clip. Try again.";
      showStatus(message);
    } finally {
      busy = false;
      if (!shared) fields.forEach((field) => { field.disabled = false; });
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  if (!unavailable) void prepareLocalPlayerClipSource({ videoRef, win, background: true }).catch(() => {});
  return dialog;
}
