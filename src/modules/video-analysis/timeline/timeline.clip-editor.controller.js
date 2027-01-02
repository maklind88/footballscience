import { createPlayerPairCache, createPlayerPairController } from "./timeline.player-pair.controller.js";
import { canChangeTag } from "./timeline.staff.js";
import { createClipEditorForm } from "./timeline.clip-editor.form.js";
import {
  reviewPlaylistDirty, renderReviewPlaylist, renderReviewPlaylistIdentity, renderReviewPlaylistTools,
  updateReviewPlaylistStatus, createReviewPlaylist, bindReviewPlaylist,
} from "./timeline.playlist.controller.js";
import { renderClipReview, createClipReview } from "./timeline.clip-review.js";
import {
  canRenderPlayerClip, playerClipRecipients, playerUnitClipRecipients, playerClipSourceId,
} from "../services/playerClipDeliveryService.js";
import { renderClipEditor, clipEditorSubPhaseOptions } from "./timeline.clip-editor.renderer.js";
import { bindClipPrincipleSearch } from "./timeline.clip-principles.js";
import { createClipReviewSources, clipSourceDuration } from "./timeline.clip-source.js";
import { createClipPreview } from "./timeline.clip-preview.controller.js";
import { createClipDrawing } from "./timeline.clip-drawing.controller.js";
import { normalizePlaylistEdits, playlistClipVersion } from "./timeline.playlist-clips.js";
import { openPlayerClipShare } from "../controllers/playerClipShareController.js";
import { createClipShareSource } from "../controllers/clipLibraryPlayerShare.js";
import { preserveTimelineViewport } from "./timeline.viewport.js";
import { createBenchQueue } from "./matchBench.js";
import { createClipPresentationFullscreen } from "./timeline.clip-presentation-fullscreen.js";
import { timelineReviewSelection } from "./timeline.selection.js";
import { playlistRowFromTrigger } from "./timeline.playlist-rows.js";
import { getClipPrimaryLabel } from "./timeline.selectors.js";

export { preserveTimelineViewport };

export function createTimelineClipEditor({ getState: readState, getRoot, getContext, savePlaylist, updateEvent, playerClipRepository, benchRepository, pause, subscribe }) {
  let dialog = null;
  let activeClip = null;
  let pending = false;
  let lastClick = null;
  let returnLane = "";
  let returnToRow = false;
  let returnPlaylistKey = "";
  let returnLibraryTrigger = null;
  let returnClipId = "";
  let directEvent = false;
  let preview = null;
  let reviewSources = null;
  let playerPair = null;
  let drawing = null;
  let presenting = false;
  let stage = null;
  let presentationFullscreen = null;
  const playerPairCache = createPlayerPairCache();
  const bodyMotionCache = createPlayerPairCache();
  let originalContext = "";
  let review = null;
  let playlist = null;
  const getState = () => playlist?.sharedReview ? { ...readState(), canEdit: false } : readState();
  let saveReview = null;
  const disabledControls = new Map();
  let editorTitle = "";
  let restoreViewport = null;
  const contextKey = () => `${getState().match?.id || ""}:${getState().video?.id || ""}`;
  const canEditClip = () => getState().canEdit && !returnLibraryTrigger && (Boolean(playlist) || canChangeTag(getState(), activeClip));
  const disablePairOverlay = () => dialog?.querySelector(':is([data-player-pair-toggle], [data-body-motion-toggle])[aria-pressed="true"]')?.click();
  // The dialog, clip and media controls change during navigation and save.
  const {
    clearDraft, captureBaseline, restoreDraft, rememberDraft, validatedDrafts,
    field, previewTiming, showError, editDialog, principlesDialog, editorOpen,
    setEditingOpen, timingChanged, submit,
  } = createClipEditorForm({
    getState, contextKey, canEditClip,
    get dialog() { return dialog; },
    get activeClip() { return activeClip; },
    get pending() { return pending; },
    get drawing() { return drawing; },
    get preview() { return preview; },
    get originalContext() { return originalContext; },
    get review() { return review; },
    get playlist() { return playlist; },
  });

  function close() {
    if (!dialog || pending) return;
    drawing?.dispose();
    drawing = null;
    presenting = false;
    presentationFullscreen.exit();
    presentationFullscreen = null;
    stage = null;
    playerPair?.dispose();
    playerPair = null;
    preview?.dispose();
    preview = null;
    reviewSources?.dispose();
    reviewSources = null;
    editDialog()?.close();
    principlesDialog()?.close();
    dialog.close();
    dialog.remove();
    if (contextKey() === originalContext) restoreViewport?.();
    restoreViewport = null;
    dialog = null;
    activeClip = null;
    lastClick = null;
    review = null;
    clearDraft();
    playlist = null;
    const root = getRoot();
    if (returnLibraryTrigger) {
      const original = returnLibraryTrigger;
      returnLibraryTrigger = null;
      if (original.matches("[data-bench-open]")) {
        root?.querySelector("[data-staff-picker]")?.focus({ preventScroll:true });
        return;
      }
      const button = original.isConnected ? original : [...(root?.querySelectorAll("[data-clip-library-open-clip]") || [])]
        .find(item => item.dataset.clipLibraryOpenClip === returnClipId);
      (button || root?.querySelector("[data-clip-library-search] input"))?.focus({ preventScroll: true });
      return;
    }
    if (returnPlaylistKey) {
      const button = [...(root?.querySelectorAll("[data-playlist-library-open]") || [])]
        .find(item => item.dataset.playlistLibraryOpen === returnPlaylistKey);
      if (button) { button.focus({ preventScroll: true }); return; }
    }
    if (returnToRow) {
      const row = [...(root?.querySelectorAll("[data-video-analysis-timeline-category]") || [])]
        .find(button => button.dataset.videoAnalysisTimelineCategoryLabel === returnLane);
      if (row) { row.focus({ preventScroll: true }); return; }
    }
    const targets = [...(root?.querySelectorAll(".video-analysis-clip-block[data-video-analysis-seek]") || [])];
    const matching = targets.filter(button => button.dataset.videoAnalysisSeek === returnClipId);
    const target = matching.find(button => button.closest(".video-analysis-lane")?.querySelector("[data-video-analysis-timeline-category-label]")?.dataset.videoAnalysisTimelineCategoryLabel === returnLane) || matching[0];
    (target || root?.querySelector("[data-video-analysis-timeline-lane-select]"))?.focus({ preventScroll: true });
  }

  function requestClose() {
    if (!dialog || pending) return;
    const dirty = playlist ? reviewPlaylistDirty(review, playlist) : review?.hasDrafts();
    if (!dirty) { close(); return; }
    drawing?.dismiss();
    preview?.setBusy(true);
    const confirmation = dialog.querySelector("[data-clip-review-close-confirm]");
    confirmation.hidden = false;
    confirmation.scrollIntoView({ block: "nearest" });
    confirmation.querySelector("[data-clip-review-keep]").focus({ preventScroll: true });
  }

  function refreshReviewNav() {
    if (!dialog) return;
    const panel = dialog.querySelector("[data-review-playlist]");
    if (panel) {
      panel.outerHTML = renderReviewPlaylist(review, playlist, activeClip.id);
      dialog.querySelector("[data-playlist-identity]").innerHTML =
        renderReviewPlaylistIdentity(review, playlist, getState().canEdit, presenting);
      dialog.querySelector(".video-analysis-review-playlist__tools").innerHTML =
        renderReviewPlaylistTools(review, playlist, getState().canEdit, presenting);
    } else dialog.querySelector("[data-clip-review-nav]").outerHTML = renderClipReview(review, activeClip.id, activeClip);
    rememberDraft();
    dialog.querySelector('[data-clip-review-select][aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function renderCurrentClip(clip) {
    drawing?.dispose();
    drawing = null;
    playerPair?.dispose();
    preview?.dispose();
    editDialog()?.close();
    principlesDialog()?.close();
    clearDraft();
    activeClip = structuredClone(clip);
    dialog.setAttribute("data-video-analysis-clip-editor", clip.id);
    const state = getState();
    const canEdit = canEditClip();
    const canShare = state.canEdit && playerClipRepository && (playerClipRecipients(clip, state.players).length > 0
      || playerUnitClipRecipients(clip, state.players).length > 0);
    stage.innerHTML = renderClipEditor(clip, { laneMode: state.timeline?.laneMode, canEdit, canShare, title: editorTitle, review, playlist,
      canUpdateEvent: directEvent && canEdit && !playlist?.saved && canChangeTag(state, clip),
      returnToLibrary: Boolean(returnPlaylistKey), returnToClipLibrary: Boolean(returnLibraryTrigger), presenting });
    captureBaseline();
    dialog.querySelector("[data-fs-side-list]")?.setAttribute("aria-pressed", String(dialog.classList.contains("fs-side-list")));
    restoreDraft(review?.entries.find(entry => entry.clip.id === clip.id)?.draft);
    bindClipPrincipleSearch(dialog);
    for (const panel of [editDialog(), principlesDialog()]) {
      panel.addEventListener("cancel", event => {
        event.preventDefault();
        event.stopPropagation();
        setEditingOpen(false, true, panel === principlesDialog());
      });
      panel.addEventListener("keydown", event => {
        if (event.key !== "Tab") return;
        const focusable = [...panel.querySelectorAll("button, input, select, textarea, summary, [tabindex]")]
          .filter(element => !element.matches(":disabled") && element.tabIndex >= 0 && element.getClientRects().length);
        const first = focusable[0], last = focusable.at(-1);
        const active = dialog.ownerDocument.activeElement;
        if ((event.shiftKey && active === first) || (!event.shiftKey && active === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      });
    }
    rememberDraft();
    const sources = reviewSources ||= createClipReviewSources(dialog.ownerDocument.defaultView, getState, getContext);
    const getPlaybackState = () => sources.playbackState(getState(), clip, Boolean(playlist?.saved || returnLibraryTrigger));
    const element = dialog.querySelector("[data-video-analysis-clip-preview]");
    const isCurrent = () => Boolean(dialog?.contains(element));
    preview = createClipPreview({
      dialog, getState, getPlaybackState, subscribe,
      reconnect: input => sources.pick(clip, isCurrent, input),
      selectFile: file => sources.connect(file, clip, isCurrent),
      disconnectedMessage: "Video not connected",
      canReconnect: () => sources.canConnect(clip),
      getRange: previewTiming,
      onContextChange: close,
      nextPausePoint: (from, to) => drawing?.nextPausePoint(from, to),
      onFinish: advancePresentation,
    });
    playerPair = createPlayerPairController({
      dialog, clipId: clip.id, getState: getPlaybackState, getContext, cache: playerPairCache, bodyCache: bodyMotionCache,
      getRange: previewTiming, visionSource: () => drawing?.replaySource(),
    });
    const currentEntry = () => review.entries.find(entry => entry.clip.id === clip.id);
    drawing = returnLibraryTrigger ? null : createClipDrawing({
      dialog,
      getSourceId() {
        // A drawing belongs to the registered original, not an alternate angle or a replay/proxy URL.
        const original = sources.playbackState(getState(), clip, true).videoRef;
        return original?.objectUrl === element.currentSrc ? original.localVideoIdentifier : "";
      },
      getRange: preview.range,
      getDrawings: () => currentEntry().clip.playlistEdits?.drawings || [],
      changeDrawings(drawings) {
        const entry = currentEntry();
        entry.clip.playlistEdits = normalizePlaylistEdits({ ...entry.clip.playlistEdits, drawings });
        updateReviewPlaylistStatus(dialog, review, playlist);
      },
      canDraw: () => getState().canEdit && !pending && !presenting && !editorOpen()
        && dialog.querySelector("[data-clip-review-close-confirm]").hidden,
      onStart: disablePairOverlay,
      pause: preview.pause,
      seekTo: preview.seekTo,
    });
    for (const toggle of dialog.querySelectorAll("[data-player-pair-toggle], [data-body-motion-toggle]")) {
      toggle.addEventListener("click", () => drawing?.dismiss());
    }
    sources.restore(clip, isCurrent).then(() => {
      if (isCurrent()) preview.refresh();
    }).catch(() => { /* An unavailable saved file can be reconnected from the picker. */ });
  }

  function selectReviewClip(id, focus = true) {
    if (pending || editorOpen() || !review || id === activeClip.id) return;
    const entry = review.entries.find(item => item.clip.id === id);
    if (!entry) return;
    rememberDraft();
    renderCurrentClip(entry.clip);
    const button = [...dialog.querySelectorAll("[data-clip-review-select]")].find(item => item.dataset.clipReviewSelect === id);
    if (focus) button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function setPresenting(value) {
    if (presenting === value || pending || editorOpen() || (value && (!playlist.saved || reviewPlaylistDirty(review, playlist)))) return;
    drawing?.dismiss();
    if (value) disablePairOverlay();
    presenting = value;
    dialog.classList.toggle("is-presenting", value);
    if (value) {
      presentationFullscreen.enter();
      const first = review.entries[0].clip.id;
      if (first === activeClip.id) preview.restart();
      else selectReviewClip(first, false);
    } else {
      presentationFullscreen.exit();
      preview.pause();
    }
    refreshReviewNav();
    dialog.querySelector(value ? ".video-analysis-clip-editor__media" : "[data-playlist-present]")?.focus({ preventScroll: true });
  }

  function advancePresentation() {
    if (!presenting && !returnLibraryTrigger?.matches("[data-video-analysis-clip-library-play-selected]")) return;
    const index = review.entries.findIndex(entry => entry.clip.id === activeClip.id);
    const next = review.entries[index + 1]?.clip.id;
    if (next) {
      selectReviewClip(next, false);
      dialog.querySelector(".video-analysis-clip-editor__media")?.focus({ preventScroll: true });
    } else setPresenting(false);
  }

  function applyReviewDrafts() {
    const versions = validatedDrafts();
    versions.forEach(clip => review.saved(clip));
    activeClip = structuredClone(review.entries.find(entry => entry.clip.id === activeClip.id)?.clip || activeClip);
    field("subPhase").innerHTML = clipEditorSubPhaseOptions(field("phase").value, field("subPhase").value, activeClip);
    captureBaseline();
  }

  function shareClipWithPlayer(trigger) {
    const state = getState();
    const recipients = playerClipRecipients(activeClip, state.players);
    const unitRecipients = playerUnitClipRecipients(activeClip, state.players);
    if (!state.canEdit || !playerClipRepository || (!recipients.length && !unitRecipients.length)) return;
    // Use the verified original source, also when the preview shows an alternate angle.
    const videoRef = reviewSources?.playbackState(state, activeClip, true).videoRef;
    const sourceId = playerClipSourceId(state, activeClip, videoRef);
    const video = dialog.querySelector("[data-video-analysis-clip-preview]");
    const sourceDurationMs = videoRef?.objectUrl === video?.currentSrc && Number.isFinite(video?.duration)
      ? Math.floor(video.duration * 1000) : clipSourceDuration(state, activeClip);
    preview?.pause();
    const entry = review.entries.find(item => item.clip.id === activeClip.id);
    const clip = entry?.clip || activeClip;
    const context = { clip, trigger, repository: playerClipRepository, getState: readState, getContext };
    const source = canRenderPlayerClip(videoRef) && sourceId ? { videoRef, sourceId, sourceDurationMs }
      : createClipShareSource(context);
    openPlayerClipShare({ ...context, ...source, recipients, unitRecipients });
  }

  function open(clip, trigger, rowClips = null, savedPlaylist = null) {
    if (!clip?.id || dialog) return false;
    restoreViewport = preserveTimelineViewport(getRoot());
    pause();
    originalContext = contextKey();
    const openBench = createBenchQueue({ getState, repository: benchRepository });
    returnLane = trigger?.closest(".video-analysis-lane")?.querySelector("[data-video-analysis-timeline-category-label]")?.dataset.videoAnalysisTimelineCategoryLabel || "";
    returnToRow = Boolean(trigger?.matches("[data-video-analysis-timeline-category]"));
    returnPlaylistKey = trigger?.dataset.playlistLibraryOpen || "";
    const libraryQueue = trigger?.matches("[data-video-analysis-clip-library-play-selected]");
    returnLibraryTrigger = libraryQueue || trigger?.matches("[data-clip-library-open-clip], [data-bench-open]") ? trigger : null;
    returnClipId = clip.id;
    const doc = getRoot().ownerDocument;
    dialog = doc.createElement("dialog");
    stage = doc.createElement("div");
    stage.className = "video-analysis-clip-editor__stage";
    dialog.appendChild(stage);
    presentationFullscreen = createClipPresentationFullscreen(stage, () => setPresenting(false));
    const reviewSelection = trigger?.matches("[data-fs-review-selection], [data-fs-history-open]");
    const selectedClips = returnLibraryTrigger || savedPlaylist || reviewSelection
      ? rowClips || [clip] : timelineReviewSelection(getState(), rowClips || [clip]);
    const row = savedPlaylist || playlistRowFromTrigger(getState(), trigger);
    directEvent = Boolean(updateEvent && !row && !rowClips && selectedClips.length === 1
      && trigger?.matches("[data-video-analysis-seek]") && clip.metadata?.source === "sportscode-xml");
    const exactPlaylist = row && row.clipIds.length === selectedClips.length && row.clipIds.every(id => selectedClips.some(item => item.id === id));
    review = createClipReview(exactPlaylist ? row.clipIds.map(id => playlistClipVersion(selectedClips.find(item => item.id === id), row.query.clipEdits?.[id])) : selectedClips, "Clips", { preserveOrder: Boolean(exactPlaylist || libraryQueue) });
    dialog.className = `video-analysis-clip-editor${rowClips || selectedClips.length > 1 ? " is-row-review" : ""}`;
    dialog.setAttribute("aria-labelledby", "video-analysis-clip-editor-title");
    const libraryTitle = returnLibraryTrigger?.dataset.clipLibraryOpenClip && returnLibraryTrigger.title;
    editorTitle = returnLibraryTrigger?.dataset.benchOpen || libraryTitle || returnLibraryTrigger?.textContent.trim() || savedPlaylist?.label
      || trigger?.closest(".video-analysis-lane")?.querySelector(".video-analysis-lane__name")?.textContent || "";
    if (libraryQueue || (reviewSelection && selectedClips.length > 1) || selectedClips.length > (rowClips?.length || 1)) editorTitle = "Selected clips";
    editorTitle ||= getClipPrimaryLabel(clip, getState().timeline?.laneMode || "all") || "Selected clip";
    review.title = editorTitle || "Clips";
    playlist = returnLibraryTrigger ? null : createReviewPlaylist(review, exactPlaylist ? row : null, getState());
    if (playlist && savedPlaylist?.sharedReview) playlist.sharedReview = true;
    function setPending(value) {
      pending = value;
      if (value) {
        for (const control of dialog.querySelectorAll("button, input, select, textarea, fieldset")) {
          disabledControls.set(control, control.disabled);
          control.disabled = true;
        }
      } else {
        for (const [control, disabled] of disabledControls) control.disabled = disabled;
        disabledControls.clear();
      }
      preview?.setBusy(value || editorOpen());
      if (value) drawing?.dismiss();
      else drawing?.refresh();
      if (!value && contextKey() !== originalContext) close();
    }
    saveReview = playlist ? bindReviewPlaylist({ dialog, review, playlist, getState, save: savePlaylist, applyDrafts: applyReviewDrafts,
      pause: () => preview?.pause(),
      refreshClip: () => renderCurrentClip(review.entries.find(entry => entry.clip.id === activeClip.id).clip),
      busy: () => pending || editorOpen(), presenting: () => presenting, refresh: refreshReviewNav, setPending,
    }) : null;
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      if (event.target !== dialog) return;
      if (presenting) setPresenting(false);
      else requestClose();
    });
    dialog.addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (editorOpen()) setEditingOpen(false, true, principlesDialog().open);
      else if (drawing?.dismiss()) dialog.querySelector("[data-clip-drawing-toggle]")?.focus();
      else if (presenting) setPresenting(false);
      else requestClose();
    });
    dialog.addEventListener("input", timingChanged);
    dialog.addEventListener("submit", submit);
    dialog.addEventListener("click", async event => {
      if (event.target.closest("[data-video-analysis-timeline-edit-cancel]")) { requestClose(); return; }
      if (pending) return;
      if (event.target.closest("[data-match-bench]") && canEditClip() && !presenting) {
        preview?.pause();
        openBench(dialog, activeClip, review.entries, id => {
          if (contextKey() !== originalContext) return;
          if (id === activeClip.id) preview?.restart();
          else selectReviewClip(id);
        }, !row && !savedPlaylist && !review.hasDrafts());
        return;
      }
      const shareTrigger = event.target.closest("[data-player-clip-share]");
      const sideList = event.target.closest("[data-fs-side-list]");
      if (sideList) {
        sideList.setAttribute("aria-pressed", String(dialog.classList.toggle("fs-side-list")));
        dialog.querySelector('[data-clip-review-select][aria-pressed="true"]')?.scrollIntoView({ block:"nearest", inline:"nearest" });
        return;
      }
      if (shareTrigger) { shareClipWithPlayer(shareTrigger); return; }
      if (event.target.closest("[data-playlist-present]")) { setPresenting(true); return; }
      if (event.target.closest("[data-playlist-end-presentation]")) { setPresenting(false); return; }
      if (event.target.closest("[data-clip-review-save-close]")) {
        if (await saveReview()) close();
        return;
      }
      if (event.target.closest("[data-clip-principles-open]")) { setEditingOpen(true, true, true); return; }
      if (event.target.closest("[data-clip-principles-cancel]")) { setEditingOpen(false, true, true); return; }
      if (event.target.closest("[data-clip-edit-open], [data-clip-details-open]")) { setEditingOpen(true, true); return; }
      if (event.target.closest("[data-clip-edit-back]")) { setEditingOpen(false, true); return; }
      if (event.target.closest("[data-update-imported-event]") && directEvent && !playlist?.saved && editDialog()?.open) {
        try {
          const [draft] = validatedDrafts();
          if (!draft) { setEditingOpen(false, true); return; }
          setPending(true);
          const saved = await updateEvent(draft);
          setPending(false);
          if (!dialog) return;
          review.saved(saved);
          renderCurrentClip(saved);
          dialog.querySelector("[data-clip-review-notice]").textContent = "Timeline updated.";
          dialog.querySelector("[data-clip-edit-open]")?.focus();
        } catch (error) {
          if (pending) setPending(false);
          if (dialog) showError(error.message);
        }
        return;
      }
      if (event.target.closest("[data-clip-review-discard]")) { close(); return; }
      if (event.target.closest("[data-clip-review-keep]")) {
        dialog.querySelector("[data-clip-review-close-confirm]").hidden = true;
        preview?.setBusy(false);
        drawing?.refresh();
      }
      const clipButton = event.target.closest("[data-clip-review-select]");
      if (clipButton) selectReviewClip(clipButton.dataset.clipReviewSelect);
      const step = event.target.closest("[data-clip-review-step]");
      if (step && review) {
        const index = review.entries.findIndex(entry => entry.clip.id === activeClip.id);
        const direction = Number(step.dataset.clipReviewStep);
        selectReviewClip(review.entries[index + direction]?.clip.id, !presenting);
        if (presenting) {
          (dialog.querySelector(`[data-clip-review-step="${direction}"]:not(:disabled)`)
            || dialog.querySelector("[data-playlist-end-presentation]"))?.focus({ preventScroll: true });
        }
      }
      if (event.target.closest("[data-video-analysis-clip-editor-delete]") && !pending && getState().canEdit) {
        dialog.querySelector("[data-video-analysis-clip-editor-confirm]").hidden = false;
        dialog.querySelector("[data-video-analysis-clip-editor-keep]").focus();
      }
      if (event.target.closest("[data-video-analysis-clip-editor-keep]")) {
        dialog.querySelector("[data-video-analysis-clip-editor-confirm]").hidden = true;
      }
      if (event.target.closest("[data-video-analysis-clip-editor-delete-confirm]") && !pending && getState().canEdit) {
        if (review.entries.length === 1) { showError("Keep at least one clip in the playlist."); return; }
        const next = review.remove(activeClip.id);
        if (next) renderCurrentClip(next);
      }
    });
    // Outside the repainted workspace: background state updates must not erase an unsaved draft.
    doc.body.appendChild(dialog);
    renderCurrentClip(rowClips ? review.entries[0].clip : review.entries.find(entry => entry.clip.id === clip.id)?.clip || review.entries[0].clip);
    dialog.showModal();
    dialog.querySelector(".video-analysis-clip-editor__media")?.focus({ preventScroll: true });
    return true;
  }

  function isDoubleClick(event, key) {
    if (!key || !event.detail || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
      lastClick = null;
      return false;
    }
    // A first click repaints both clip and row buttons; native dblclick alone is unreliable.
    const doubleClick = lastClick?.key === key && event.timeStamp - lastClick.at >= 0 && event.timeStamp - lastClick.at < 450;
    lastClick = { key, at: event.timeStamp };
    return doubleClick;
  }

  return {
    open,
    openRow: (clips, trigger) => open(clips[0], trigger, clips),
    close,
    isOpen: () => Boolean(dialog?.open),
    handleClipClick(event, clip, trigger) {
      return isDoubleClick(event, clip?.id ? `clip:${clip.id}` : "") ? open(clip, trigger) : false;
    },
    handleRowClick(event, clips, trigger) {
      const key = `row:${trigger.dataset.videoAnalysisTimelineCategoryMode}:${trigger.dataset.videoAnalysisTimelineCategoryLabel}`;
      return isDoubleClick(event, clips.length ? key : "") ? open(clips[0], trigger, clips) : false;
    },
  };
}
