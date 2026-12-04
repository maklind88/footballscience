import { formatClipTime } from "./idp-clip-bank-renderer.mjs";
import { previewHandleState } from "./idp-clip-preview-controller.mjs";
import { idpShareStatusScope } from "./idp-player-share-status.mjs";
import { createMediaProductionRepository } from "../video-analysis/repositories/mediaProductionRepository.js";
import { playerClipDeliveryRange, playerClipDeliveryTitle, sharePlayerClip } from "../video-analysis/services/playerClipDeliveryService.js";
import { getLocalVideoFile, localVideoIdentifierForFile } from "../video-analysis/services/localVideoBridgeService.js";
import { persistLocalVideoHandle, pickLocalVideoFile, restoreLocalVideoHandleForState } from "../video-analysis/services/localVideoSessionService.js";
import { prepareLocalPlayerClipSource } from "../video-analysis/services/localMediaExportService.js";

const savedId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function canResolveOriginal(clip) {
  return [clip.clipInstanceId, clip.matchId, clip.videoId, clip.clipDeliverySourceId].every((id) => savedId.test(id))
    && /^local-video-[a-f0-9]{40}$/i.test(clip.localVideoIdentifier);
}

function selectedClip(runtime, id) {
  const { ui, playerDetail } = runtime.store.getState();
  const profile = playerDetail?.profile;
  if (ui.profileView !== "clip-bank" || !profile?.playerId || profile.playerId !== ui.selectedPlayerId
    || profile.status?.toLowerCase() === "none") return null;
  const clip = playerDetail.clipBank?.find((item) => item.id === id && item.playerId === profile.playerId);
  return clip ? { clip, profile } : null;
}

function createShareDialog(doc) {
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-action-dialog idp-share-dialog idp-record-share-dialog idp-clip-share-dialog";
  dialog.setAttribute("aria-labelledby", "idp-clip-share-title");
  dialog.innerHTML = `
    <header>
      <div>
        <h2 id="idp-clip-share-title">Share clip</h2>
        <span data-idp-clip-share-recipient></span>
      </div>
      <button type="button" class="idp-dialog-close" aria-label="Close" autofocus>×</button>
    </header>
    <form class="idp-action-form">
      <div class="idp-share-form-body">
        <div class="idp-share-preview">
          <strong data-idp-clip-share-source></strong>
          <p data-idp-clip-share-range hidden></p>
          <video controls playsinline preload="metadata" aria-label="Clip preview" hidden></video>
        </div>
        <p class="idp-share-status">The clip will appear under Video in the Player App.</p>
        <p class="idp-share-feedback" role="status" tabindex="-1"></p>
      </div>
      <div class="idp-action-form-actions">
        <input type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi" hidden>
        <button type="button" class="idp-secondary-action" data-idp-clip-share-reconnect hidden>Reconnect original video</button>
        <button type="submit" value="publish" hidden disabled>Share with player</button>
      </div>
    </form>`;
  return dialog;
}

function openShareDialog(trigger, runtime, clip, profile) {
  const doc = trigger.ownerDocument;
  const win = doc.defaultView;
  const scope = idpShareStatusScope(runtime);
  const dialog = createShareDialog(doc);
  const status = dialog.querySelector("[role='status']");
  const rangeText = dialog.querySelector("[data-idp-clip-share-range]");
  const video = dialog.querySelector("video");
  const fileInput = dialog.querySelector("input[type='file']");
  const reconnect = dialog.querySelector("[data-idp-clip-share-reconnect]");
  const publish = dialog.querySelector("[value='publish']");
  const close = dialog.querySelector(".idp-dialog-close");
  const form = dialog.querySelector("form");
  const originalClip = { ...clip, id: clip.clipInstanceId };
  const sourceId = clip.clipDeliverySourceId;
  const title = playerClipDeliveryTitle(originalClip);
  const handleState = previewHandleState(clip);
  const attempt = {};
  const repository = createMediaProductionRepository(runtime.context);
  let videoRef;
  let range;
  let loading = false;
  let saving = false;
  let shared = false;
  let useFileInput = typeof win.showOpenFilePicker !== "function";

  function stillCurrent() {
    if (!dialog.open || idpShareStatusScope(runtime) !== scope || !runtime.context.canEdit()) return false;
    const current = selectedClip(runtime, clip.id)?.clip;
    return current?.clipInstanceId === clip.clipInstanceId && current.clipDeliverySourceId === sourceId
      && current.startMs === clip.startMs && current.endMs === clip.endMs;
  }

  function clearVideo() {
    if (!videoRef) return;
    video.pause();
    video.removeAttribute("src");
    win.URL.revokeObjectURL(videoRef.objectUrl);
    videoRef = null;
  }

  function showRange(sourceDurationMs) {
    range = playerClipDeliveryRange(originalClip, sourceDurationMs);
    publish.hidden = !range;
    publish.disabled = !range || saving || shared;
    rangeText.hidden = !range;
    video.hidden = !range;
    if (!range) {
      status.textContent = "This video does not have enough footage to prepare a shareable clip.";
      return;
    }
    const seconds = (range.endMs - range.startMs) / 1000;
    rangeText.textContent = `${formatClipTime(range.startMs)} – ${formatClipTime(range.endMs)} · ${seconds} seconds`;
    video.currentTime = range.startMs / 1000;
    if (!saving && !shared) status.textContent = "";
  }

  function previewFile(file, background) {
    clearVideo();
    videoRef = { file, localVideoIdentifier: clip.localVideoIdentifier, objectUrl: win.URL.createObjectURL(file) };
    reconnect.hidden = true;
    video.src = videoRef.objectUrl;
    status.textContent = "Loading clip preview…";
    void prepareLocalPlayerClipSource({ videoRef, win, background }).catch(() => {});
  }

  video.addEventListener("loadedmetadata", () => {
    if (!videoRef || !stillCurrent()) return;
    showRange(Number.isFinite(video.duration) ? Math.floor(video.duration * 1000) : clip.clipDeliveryDurationMs);
  });
  video.addEventListener("error", () => {
    if (!videoRef || !stillCurrent()) return;
    video.hidden = true;
    publish.hidden = true;
    publish.disabled = true;
    reconnect.hidden = false;
    status.textContent = "This device could not preview the original video.";
  });
  video.addEventListener("play", () => {
    if (range && (video.currentTime < range.startMs / 1000 || video.currentTime >= range.endMs / 1000)) {
      video.currentTime = range.startMs / 1000;
    }
  });
  video.addEventListener("seeking", () => {
    if (range && video.currentTime < range.startMs / 1000) video.currentTime = range.startMs / 1000;
    if (range && video.currentTime > range.endMs / 1000) video.currentTime = range.endMs / 1000;
  });
  video.addEventListener("timeupdate", () => {
    if (range && video.currentTime >= range.endMs / 1000) video.pause();
  });

  async function connect(getSelection, { background = true } = {}) {
    if (loading || saving || shared || !stillCurrent()) return;
    loading = true;
    reconnect.disabled = true;
    try {
      const { file, handle } = await getSelection() || {};
      if (!stillCurrent()) return;
      if (!file) throw new Error("Reconnect the original video on this device to share this clip.");
      if (await localVideoIdentifierForFile(file) !== clip.localVideoIdentifier) {
        throw new Error("This file does not match the clip’s original video. Choose the original file.");
      }
      if (!stillCurrent()) return;
      previewFile(file, background);
      if (handle) {
        await persistLocalVideoHandle({
          state: handleState, context: runtime.context, handle, reference: { displayName: file.name },
        }).catch(() => {});
      }
    } catch (error) {
      if (!stillCurrent()) return;
      reconnect.hidden = false;
      status.textContent = error?.name === "AbortError" ? "Reconnect the original video to continue."
        : error?.message || "Could not connect the original video.";
    } finally {
      reconnect.disabled = false;
      loading = false;
    }
  }

  reconnect.addEventListener("click", () => {
    if (useFileInput) {
      fileInput.value = "";
      fileInput.click();
      return;
    }
    void connect(async () => {
      try {
        return await pickLocalVideoFile(win);
      } catch (error) {
        useFileInput = ["AbortError", "NotAllowedError", "SecurityError"].includes(error?.name);
        throw error;
      }
    }, { background: false });
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void connect(() => ({ file }), { background: false });
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (saving) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    clearVideo();
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }, { once: true });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving || shared || !stillCurrent() || publish.disabled || !range || !videoRef) return;
    saving = true;
    close.disabled = true;
    publish.disabled = true;
    video.pause();
    try {
      await sharePlayerClip({
        clip: originalClip, title, range, recipientId: profile.playerId, videoRef, sourceId, win, repository, attempt,
        onStage: (message) => {
          if (status.textContent !== message) status.textContent = message;
        },
      });
      shared = true;
      status.textContent = `Shared with ${profile.playerName || "the player"}. The clip is available under Video in the Player App.`;
      publish.hidden = true;
      trigger.dataset.idpShareStatus = "visible";
      trigger.setAttribute("aria-description", "Shared with this player.");
      trigger.querySelector(".idp-share-tooltip").textContent = "Shared with player";
      status.focus({ preventScroll: true });
    } catch (error) {
      publish.textContent = "Retry share";
      status.textContent = error?.name === "TimeoutError" ? "Sharing timed out. Retry to continue."
        : error?.message || "Could not share this clip. Try again.";
    } finally {
      publish.disabled = shared;
      close.disabled = false;
      saving = false;
    }
  });

  dialog.querySelector("[data-idp-clip-share-recipient]").textContent = `Preview for ${profile.playerName || "this player"}`;
  dialog.querySelector("[data-idp-clip-share-source]").textContent = clip.matchTitle || clip.videoTitle || title;
  doc.body.append(dialog);
  dialog.showModal();
  if (canResolveOriginal(clip)) {
    status.textContent = "Looking for the original video…";
    void connect(async () => {
      const result = await restoreLocalVideoHandleForState({ state: handleState, context: runtime.context });
      const reference = result.reference;
      if (!reference) return null;
      const file = getLocalVideoFile(reference);
      win.URL.revokeObjectURL(reference.objectUrl);
      return { file };
    });
  } else {
    status.textContent = "The original source for this saved clip could not be verified. Open the clip in FS Player to share it.";
  }
}

export function handleIdpClipSharingClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-clip-share]");
  if (!trigger) return false;
  event.preventDefault();
  const selection = selectedClip(runtime, trigger.dataset.idpClipShare);
  if (selection) openShareDialog(trigger, runtime, selection.clip, selection.profile);
  return true;
}
