import { formatClipTime, sortClipBankItems } from "./idp-clip-bank-renderer.mjs";
import { previewHandleState, selectedClipIds } from "./idp-clip-preview-controller.mjs";
import { noteIdpClipDelivery, idpClipDelivery, syncIdpClipDeliveries } from "./idp-clip-delivery-status.mjs";
import { formatPlayerReceiptTime, idpShareStatusScope } from "./idp-player-share-status.mjs";
import { createMediaProductionRepository } from "../video-analysis/repositories/mediaProductionRepository.js";
import { playerClipDeliveryRange, playerClipDeliveryTitle, recoverPlayerClipDelivery, sharePlayerClip } from "../video-analysis/services/playerClipDeliveryService.js";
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
        <span data-idp-clip-share-step hidden></span>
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
        <div data-idp-clip-share-message hidden>
          <label>
            <span>Message to player (optional)</span>
            <textarea name="coachMessage" rows="2" maxlength="1000"></textarea>
          </label>
          <small id="idp-clip-share-message-saved" hidden></small>
        </div>
        <p class="idp-share-status">The clip will appear under Video in the Player App.</p>
        <p class="idp-share-feedback" role="status" tabindex="-1"></p>
      </div>
      <div class="idp-action-form-actions">
        <input type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi" hidden>
        <button type="button" class="idp-secondary-action" data-idp-clip-share-reconnect hidden>Reconnect original video</button>
        <button type="button" class="idp-secondary-action" data-idp-clip-share-next hidden>Skip clip</button>
        <button type="submit" value="publish" hidden disabled>Share with player</button>
      </div>
    </form>`;
  return dialog;
}

function openShareDialog(trigger, runtime, clip, profile, queue = null) {
  const doc = trigger.ownerDocument;
  const win = doc.defaultView;
  const scope = idpShareStatusScope(runtime);
  const dialog = createShareDialog(doc);
  const preview = trigger.closest(".idp-clip-preview-layer");
  const previewVideo = preview?.querySelector("[data-idp-clip-preview-video]");
  const wasPlaying = previewVideo && !previewVideo.paused && !previewVideo.ended;
  const status = dialog.querySelector("[role='status']");
  const rangeText = dialog.querySelector("[data-idp-clip-share-range]");
  const video = dialog.querySelector("video");
  const fileInput = dialog.querySelector("input[type='file']");
  const messageField = dialog.querySelector("[data-idp-clip-share-message]");
  const message = messageField.querySelector("textarea");
  const savedMessage = messageField.querySelector("small");
  const reconnect = dialog.querySelector("[data-idp-clip-share-reconnect]");
  const next = dialog.querySelector("[data-idp-clip-share-next]");
  const publish = dialog.querySelector("[value='publish']");
  const close = dialog.querySelector(".idp-dialog-close");
  const form = dialog.querySelector("form");
  const originalClip = { ...clip, id: clip.clipInstanceId };
  const sourceId = clip.clipDeliverySourceId;
  const title = playerClipDeliveryTitle(originalClip);
  const handleState = previewHandleState(clip);
  const attempt = {};
  const repository = createMediaProductionRepository(runtime.context);
  const delivery = idpClipDelivery(runtime, clip.clipInstanceId);
  let pendingDelivery = delivery?.status === "uploading" ? delivery : null;
  let missingAssetId = "";
  let videoRef;
  let range;
  let loading = false;
  let saving = false;
  let shared = false;
  let advanceQueue = false;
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
    delete video.dataset.startMs;
    delete video.dataset.endMs;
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
    video.dataset.startMs = String(range.startMs);
    video.dataset.endMs = String(range.endMs);
    rangeText.textContent = `${formatClipTime(range.startMs)} – ${formatClipTime(range.endMs)} · ${seconds} seconds`;
    video.currentTime = range.startMs / 1000;
    if (!saving && !shared) status.textContent = "";
  }

  function showDelivered(alreadyShared = false) {
    shared = true;
    messageField.hidden = true;
    reconnect.hidden = true;
    publish.disabled = true;
    publish.hidden = true;
    dialog.querySelector(".idp-share-status").hidden = true;
    status.textContent = alreadyShared
      ? "This clip was already shared. The original delivery is available under Video in the Player App."
      : `Shared with ${profile.playerName || "the player"}. The clip is available under Video in the Player App.`;
    const viewedTime = formatPlayerReceiptTime(idpClipDelivery(runtime, clip.clipInstanceId)?.viewedAt);
    if (viewedTime) status.textContent += `\nViewed by the player · ${viewedTime}`;
    next.textContent = "Next clip";
    status.focus({ preventScroll: true });
  }

  function showResume() {
    messageField.hidden = true;
    status.textContent = "Resume the saved share. Any message added earlier goes with it.";
    publish.textContent = "Resume sharing";
    publish.hidden = false;
    publish.disabled = false;
  }

  function showUnitRetry() {
    messageField.hidden = true;
    publish.hidden = true;
    reconnect.hidden = true;
    status.textContent = "Open this clip in FS Player to retry the unit delivery.";
  }

  function onStage(text) {
    if (stillCurrent() && status.textContent !== text) status.textContent = text;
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

  function connectOriginal() {
    if (!canResolveOriginal(clip)) {
      status.textContent = "Open this clip in FS Player to connect the original video.";
      return;
    }
    messageField.hidden = false;
    status.textContent = "Looking for the original video…";
    void connect(async () => {
      const result = await restoreLocalVideoHandleForState({ state: handleState, context: runtime.context });
      const reference = result.reference;
      if (!reference) return null;
      const file = getLocalVideoFile(reference);
      win.URL.revokeObjectURL(reference.objectUrl);
      return { file };
    });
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
  function onReserved({ recipientIds, ...reservation }) {
    if (stillCurrent() && recipientIds.includes(profile.playerId)) {
      message.readOnly = true;
      noteIdpClipDelivery(runtime, { ...reservation, recipientId: profile.playerId });
    }
  }

  next.addEventListener("click", () => {
    if (!queue || saving || !stillCurrent()) return;
    advanceQueue = true;
    dialog.close();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (saving) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    clearVideo();
    dialog.remove();
    if (advanceQueue && idpShareStatusScope(runtime) === scope && openQueuedClip(trigger, runtime, queue, queue.index + 1)) return;
    const originalTrigger = trigger.isConnected ? trigger : findShareTrigger(runtime, clip.id, Boolean(preview));
    originalTrigger?.focus({ preventScroll: true });
    if (wasPlaying && previewVideo.isConnected && idpShareStatusScope(runtime) === scope) {
      previewVideo.play().catch(() => {});
    }
  }, { once: true });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving || shared || !stillCurrent() || publish.disabled || (!pendingDelivery && (!range || !videoRef))) return;
    const latest = idpClipDelivery(runtime, clip.clipInstanceId);
    if (latest?.status === "ready") {
      showDelivered(true);
      return;
    }
    // Preserve the current device's upload attempt for retry without rendering the clip again.
    if (!pendingDelivery && !attempt.current && latest?.status === "uploading" && latest.assetId !== missingAssetId) {
      pendingDelivery = latest;
      showResume();
      return;
    }
    if (!pendingDelivery && latest?.shareMode === "unit") {
      showUnitRetry();
      return;
    }
    saving = true;
    close.disabled = true;
    next.disabled = true;
    publish.disabled = true;
    message.disabled = true;
    if (pendingDelivery) messageField.hidden = true;
    video.pause();
    let connectAfterRecovery = false;
    try {
      const response = pendingDelivery
        ? await recoverPlayerClipDelivery({ clipId: clip.clipInstanceId, recipientId: profile.playerId, delivery: pendingDelivery, repository, onStage })
        : await sharePlayerClip({
          clip: originalClip, title, range, recipientId: profile.playerId, coachMessage: message.value.trim(),
          videoRef, sourceId, win, repository, attempt, onStage, onReserved,
        });
      if (!stillCurrent()) return;
      if (!response) {
        const unit = pendingDelivery?.shareMode === "unit";
        missingAssetId = pendingDelivery?.assetId || "";
        pendingDelivery = null;
        publish.hidden = true;
        if (unit) showUnitRetry();
        else {
          messageField.hidden = !canResolveOriginal(clip);
          publish.textContent = "Retry share";
          publish.hidden = !range;
          connectAfterRecovery = !videoRef;
        }
        return;
      }
      const { asset } = response;
      noteIdpClipDelivery(runtime, {
        clipId: clip.clipInstanceId, recipientId: profile.playerId, status: "ready", assetId: asset.id,
        publishedAt: asset.publishedAt, shareMode: pendingDelivery?.shareMode,
      });
      showDelivered();
    } catch (error) {
      if (!stillCurrent()) return;
      publish.textContent = "Retry share";
      if (!messageField.hidden && message.readOnly) {
        savedMessage.textContent = message.value.trim() ? "This message is saved with this share." : "This share was saved without a message.";
        savedMessage.hidden = false;
        message.setAttribute("aria-describedby", savedMessage.id);
      }
      status.textContent = error?.name === "TimeoutError" ? "Sharing timed out. Retry to continue."
        : error?.message || "Could not share this clip. Try again.";
      void syncIdpClipDeliveries(runtime, { refresh: true });
    } finally {
      publish.disabled = shared || (!pendingDelivery && !range);
      message.disabled = false;
      next.disabled = false;
      close.disabled = false;
      saving = false;
      if (connectAfterRecovery) connectOriginal();
    }
  });

  dialog.querySelector("[data-idp-clip-share-recipient]").textContent = `Preview for ${profile.playerName || "this player"}`;
  const clipSource = clip.matchTitle || clip.videoTitle || title;
  dialog.querySelector("[data-idp-clip-share-source]").textContent = queue
    ? `${clipSource} · ${formatClipTime(clip.startMs)}` : clipSource;
  if (queue) {
    const step = dialog.querySelector("[data-idp-clip-share-step]");
    step.textContent = `Clip ${queue.index + 1} of ${queue.ids.length}`;
    step.hidden = false;
    next.hidden = queue.index + 1 >= queue.ids.length;
  }
  doc.body.append(dialog);
  dialog.showModal();
  if (wasPlaying) previewVideo.pause();
  if (delivery?.status === "ready") showDelivered(true);
  else if (pendingDelivery) showResume();
  else if (delivery?.shareMode === "unit") showUnitRetry();
  else connectOriginal();
}

function findShareTrigger(runtime, clipId, fromPreview) {
  const buttons = [...(runtime.context.ui.idpWorkspace?.querySelectorAll("[data-idp-clip-share]") || [])]
    .filter((button) => button.dataset.idpClipShare === clipId);
  return (fromPreview && buttons.find((button) => button.closest(".idp-clip-preview-header"))) || buttons[0];
}

function openQueuedClip(trigger, runtime, queue, startIndex) {
  for (let index = startIndex; index < queue.ids.length; index++) {
    const selection = selectedClip(runtime, queue.ids[index]);
    if (!selection) continue;
    openShareDialog(trigger, runtime, selection.clip, selection.profile, { ...queue, index });
    return true;
  }
  return false;
}

export function handleIdpClipSharingClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-clip-share], [data-idp-clip-share-selected]");
  if (!trigger) return false;
  event.preventDefault();
  if (trigger.hasAttribute("data-idp-clip-share-selected")) {
    const { playerDetail } = runtime.store.getState();
    const selected = new Set(selectedClipIds(runtime));
    const ids = sortClipBankItems(playerDetail?.clipBank || [])
      .filter((clip) => clip.clipInstanceId && selected.has(clip.id)).map((clip) => clip.id);
    openQueuedClip(trigger, runtime, { ids }, 0);
    return true;
  }
  const selection = selectedClip(runtime, trigger.dataset.idpClipShare);
  if (selection) openShareDialog(trigger, runtime, selection.clip, selection.profile);
  return true;
}
