import { renderClipEditor, clipEditorSubPhaseOptions } from "./timeline.clip-editor.renderer.js";
import { canChangeTag } from "./timeline.staff.js";
import { clipTimingInMs, clipTimingIssue, formatClipSeconds, formatClipTiming } from "./timeline.clip-timing.js";
import { createClipPreview } from "./timeline.clip-preview.controller.js";
import { clipEditorClassificationEdits, clipEditorClassificationIssue } from "./timeline.clip-classification.js";
import { createClipReview, formatClipSourceRange, readClipEditorDraft, renderClipReview } from "./timeline.clip-review.js";
import { bindClipPrincipleSearch, restoreClipPrinciples, updateClipPrincipleCount } from "./timeline.clip-principles.js";
import { createReviewPlaylist, renderReviewPlaylist, renderReviewPlaylistIdentity, renderReviewPlaylistTools, bindReviewPlaylist, reviewPlaylistDirty, updateReviewPlaylistStatus } from "./timeline.playlist.controller.js";
import { getClipPrimaryLabel } from "./timeline.selectors.js";
import { normalizePlaylistEdits, playlistClipVersion } from "./timeline.playlist-clips.js";
import { playlistRowFromTrigger } from "./timeline.playlist-rows.js";
import { timelineReviewSelection } from "./timeline.selection.js";
import { createPlayerPairCache, createPlayerPairController } from "./timeline.player-pair.controller.js";
import { clipSourceDuration, createClipReviewSources } from "./timeline.clip-source.js";
import { createClipDrawing } from "./timeline.clip-drawing.controller.js";
import { createBenchQueue } from "./matchBench.js";
import { createClipPresentationFullscreen } from "./timeline.clip-presentation-fullscreen.js";
import { openPlayerClipShare } from "../controllers/playerClipShareController.js";
import { playerClipRecipients, playerClipSourceId, playerUnitClipRecipients } from "../services/playerClipDeliveryService.js";

export function preserveTimelineViewport(root) {
  const ancestors = [];
  for (let node = root; node; node = node.parentElement) {
    ancestors.push({ node, top: node.scrollTop, left: node.scrollLeft });
  }
  const selectors = [".video-analysis-fs-player-timeline", ".video-analysis-timeline-scroll"];
  const panes = selectors.map(selector => {
    const node = root?.querySelector(selector);
    return { selector, top: node?.scrollTop || 0, left: node?.scrollLeft || 0 };
  });
  return () => {
    // Repainting detaches the timeline and can reset scroll before the second click.
    for (const { selector, top, left } of panes) {
      const node = root?.querySelector(selector);
      if (node) { node.scrollTop = top; node.scrollLeft = left; }
    }
    for (const { node, top, left } of ancestors) { node.scrollTop = top; node.scrollLeft = left; }
  };
}

export function createTimelineClipEditor({ getState, getRoot, getContext, savePlaylist, playerClipRepository, benchRepository, pause, subscribe }) {
  let dialog = null;
  let activeClip = null;
  let pending = false;
  let lastClick = null;
  let returnLane = "";
  let returnToRow = false;
  let returnPlaylistKey = "";
  let returnLibraryTrigger = null;
  let returnClipId = "";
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
  let saveReview = null;
  const disabledControls = new Map();
  let baseline = null;
  let principlesAtOpen = null;
  let editorTitle = "";
  let restoreViewport = null;
  const contextKey = () => `${getState().match?.id || ""}:${getState().video?.id || ""}`;
  const canEditClip = () => getState().canEdit && !returnLibraryTrigger && (Boolean(playlist) || canChangeTag(getState(), activeClip));
  const field = name => dialog?.querySelector(`[data-video-analysis-timeline-edit-field="${name}"]`);
  const disablePairOverlay = () => dialog?.querySelector(':is([data-player-pair-toggle], [data-body-motion-toggle])[aria-pressed="true"]')?.click();
  const readTiming = (originalClip = activeClip) => clipTimingInMs({
    startMs: field("startMs").value,
    endMs: field("endMs").value,
    duration: field("duration").value,
  }, originalClip);
  const previewTiming = () => {
    const timing = readTiming();
    return clipTimingIssue(timing) ? { startMs: NaN, endMs: NaN } : timing;
  };

  function showError(message = "") {
    for (const error of dialog?.querySelectorAll(".video-analysis-clip-editor__edit-dialog > [role=alert]") || []) {
      const visible = error.closest("dialog").open;
      error.textContent = visible ? message : "";
      error.hidden = !visible || !message;
    }
  }

  const editDialog = () => dialog?.querySelector("#video-analysis-clip-edit-dialog");
  const principlesDialog = () => dialog?.querySelector("#video-analysis-clip-principles-dialog");
  const editorOpen = () => editDialog()?.open || principlesDialog()?.open;

  function setEditingOpen(open, focus = false, principles = false) {
    const button = dialog?.querySelector(principles ? "[data-clip-principles-open]" : "[data-clip-edit-open], [data-clip-details-open]");
    if (!button || pending) return;
    const panel = principles ? principlesDialog() : editDialog();
    button.setAttribute("aria-expanded", String(open));
    if (open) {
      if (principles ? editDialog().open : principlesDialog().open) setEditingOpen(false, false, !principles);
      drawing?.dismiss();
      preview?.setBusy(true);
      dialog.querySelector("[data-clip-review-close-confirm]").hidden = true;
      if (!panel.open) {
        if (principles) principlesAtOpen = readClipEditorDraft(dialog).principles;
        panel.showModal();
      }
    } else {
      if (principles && principlesAtOpen) {
        restoreClipPrinciples(dialog, principlesAtOpen);
        principlesAtOpen = null;
      }
      panel.close();
      preview?.setBusy(false);
    }
    const focusTarget = principles ? panel.querySelector("[data-clip-principles-search]")
      : canEditClip() ? field("startMs") : panel.querySelector("[data-clip-edit-back]");
    if (focus) (open ? focusTarget : button).focus({ preventScroll: !open });
  }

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
    baseline = null;
    principlesAtOpen = null;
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

  function rememberDraft() {
    dialog.querySelector("[data-fs-side-list]")?.setAttribute("aria-pressed", String(dialog.classList.contains("fs-side-list")));
    const draft = readClipEditorDraft(dialog);
    const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
    review?.remember(activeClip.id, draft, baseline);
    if (playlist) updateReviewPlaylistStatus(dialog, review, playlist);
    const range = dialog.querySelector("[data-clip-review-range]");
    if (range) {
      const { startMs, endMs } = previewTiming();
      range.textContent = formatClipSourceRange(startMs, endMs);
    }
    const button = [...dialog.querySelectorAll("[data-clip-review-select]")].find(item => item.dataset.clipReviewSelect === activeClip.id);
    if (button) {
      button.querySelector("[data-clip-review-dirty]").hidden = !dirty;
      button.setAttribute("aria-description", dirty ? "Unsaved changes" : "");
    }
  }

  function restoreDraft(draft) {
    if (!draft) return;
    field("subPhase").innerHTML = clipEditorSubPhaseOptions(draft.fields.phase, draft.fields.subPhase, activeClip);
    for (const [name, value] of Object.entries(draft.fields)) if (field(name)) field(name).value = value;
    restoreClipPrinciples(dialog, draft.principles);
  }

  function renderCurrentClip(clip) {
    drawing?.dispose();
    drawing = null;
    playerPair?.dispose();
    preview?.dispose();
    editDialog()?.close();
    principlesDialog()?.close();
    principlesAtOpen = null;
    activeClip = structuredClone(clip);
    dialog.setAttribute("data-video-analysis-clip-editor", clip.id);
    const state = getState();
    const canEdit = canEditClip();
    const canShare = state.canEdit && playerClipRepository && (playerClipRecipients(clip, state.players).length > 0
      || playerUnitClipRecipients(clip, state.players).length > 0);
    stage.innerHTML = renderClipEditor(clip, { laneMode: state.timeline?.laneMode, canEdit, canShare, title: editorTitle, review, playlist,
      returnToLibrary: Boolean(returnPlaylistKey), returnToClipLibrary: Boolean(returnLibraryTrigger), presenting });
    baseline = readClipEditorDraft(dialog);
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
      nextPausePoint: (from, to) => presenting ? drawing?.nextPausePoint(from, to) : undefined,
      onFinish: advancePresentation,
    });
    playerPair = createPlayerPairController({
      dialog, clipId: clip.id, getState: getPlaybackState, getContext, cache: playerPairCache, bodyCache: bodyMotionCache,
      getRange: previewTiming,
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
      if (first === activeClip.id) { drawing?.resetPresentation(); preview.restart(); }
      else selectReviewClip(first, false);
    } else {
      presentationFullscreen.exit();
      preview.pause();
    }
    refreshReviewNav();
    dialog.querySelector(value ? ".video-analysis-clip-editor__media" : "[data-playlist-present]")?.focus({ preventScroll: true });
  }

  function advancePresentation() {
    if (!presenting) return;
    const index = review.entries.findIndex(entry => entry.clip.id === activeClip.id);
    const next = review.entries[index + 1]?.clip.id;
    if (next) {
      selectReviewClip(next, false);
      dialog.querySelector(".video-analysis-clip-editor__media")?.focus({ preventScroll: true });
    } else setPresenting(false);
  }

  function timingChanged(event) {
    const name = event.target.dataset.videoAnalysisTimelineEditField;
    if (event.target.hasAttribute("data-video-analysis-timeline-edit-principle")) {
      updateClipPrincipleCount(dialog);
      return;
    }
    if (!name) return;
    if (["startMs", "endMs", "duration"].includes(name)) {
      const { startMs, endMs, durationMs } = readTiming(null);
      if (name === "duration") {
        if (durationMs > 0 && Number.isSafeInteger(startMs + durationMs)) field("endMs").value = formatClipSeconds(startMs + durationMs);
      } else {
        const span = endMs - startMs;
        field("duration").value = span > 0 ? formatClipSeconds(span) : "";
      }
      preview?.updateRange();
    }
    if (name === "phase") {
      const current = field("subPhase").value;
      field("subPhase").innerHTML = clipEditorSubPhaseOptions(field("phase").value, current, activeClip);
    }
    rememberDraft();
    showError();
  }

  function validateActiveClip() {
    const timing = readTiming();
    const state = getState();
    if (contextKey() !== originalContext) throw new Error("The selected video has changed. Reopen this clip.");
    const totalMs = clipSourceDuration(state, activeClip);
    const issue = clipTimingIssue(timing, totalMs);
    if (issue) {
      setEditingOpen(true);
      field(issue.field).focus();
      throw new Error(issue.message);
    }
    const classificationIssue = clipEditorClassificationIssue(activeClip, { phase: field("phase").value, subPhase: field("subPhase").value });
    if (classificationIssue) {
      setEditingOpen(true);
      field("subPhase").focus();
      throw new Error(`${classificationIssue}.`);
    }
    for (const [name, value] of Object.entries(formatClipTiming(timing))) field(name).value = value;
  }

  function applyReviewDrafts() {
    rememberDraft();
    // Validate every draft before replacing any local clip version.
    const versions = review.entries.filter(entry => entry.draft).map(entry => {
      const { phase, subPhase, ...fields } = entry.draft.fields;
      const classification = { phase, subPhase };
      const timing = clipTimingInMs(fields, entry.clip);
      const { startMs, endMs } = timing;
      const total = clipSourceDuration(getState(), entry.clip);
      if (clipTimingIssue(timing, total)) {
        throw new Error("Check the start and end times of the edited clips before saving.");
      }
      const classificationIssue = clipEditorClassificationIssue(entry.clip, classification);
      if (classificationIssue) throw new Error(`${classificationIssue} before saving the playlist.`);
      return playlistClipVersion(entry.clip, {
        ...fields, ...clipEditorClassificationEdits(entry.clip, classification),
        startMs, endMs, miniGamePrincipleIds: entry.draft.principles,
      });
    });
    versions.forEach(clip => review.saved(clip));
    activeClip = structuredClone(review.entries.find(entry => entry.clip.id === activeClip.id)?.clip || activeClip);
    field("subPhase").innerHTML = clipEditorSubPhaseOptions(field("phase").value, field("subPhase").value, activeClip);
    baseline = readClipEditorDraft(dialog);
  }

  function submit(event) {
    event.preventDefault();
    if (pending || !editorOpen() || !canEditClip()) return;
    const principles = principlesDialog().open;
    if (!principles) {
      try { validateActiveClip(); } catch (error) { showError(error.message); return; }
    } else principlesAtOpen = null;
    rememberDraft();
    setEditingOpen(false, true, principles);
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
    openPlayerClipShare({
      clip: activeClip, recipients, unitRecipients, videoRef, sourceId, sourceDurationMs, trigger, repository: playerClipRepository,
      onShared: (name) => {
        const notice = dialog?.querySelector("[data-clip-review-notice]");
        if (notice) notice.textContent = `Shared with ${name}.`;
      },
    });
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
    returnLibraryTrigger = trigger?.matches("[data-clip-library-open-clip], [data-bench-open]") ? trigger : null;
    returnClipId = clip.id;
    const doc = getRoot().ownerDocument;
    dialog = doc.createElement("dialog");
    stage = doc.createElement("div");
    stage.className = "video-analysis-clip-editor__stage";
    dialog.appendChild(stage);
    presentationFullscreen = createClipPresentationFullscreen(stage, () => setPresenting(false));
    const reviewSelection = trigger?.matches("[data-fs-review-selection], [data-fs-history-open]");
    const selectedClips = returnLibraryTrigger ? [clip] : savedPlaylist || reviewSelection
      ? rowClips || [clip] : timelineReviewSelection(getState(), rowClips || [clip]);
    const row = savedPlaylist || playlistRowFromTrigger(getState(), trigger);
    const exactPlaylist = row && row.clipIds.length === selectedClips.length && row.clipIds.every(id => selectedClips.some(item => item.id === id));
    review = createClipReview(exactPlaylist ? row.clipIds.map(id => playlistClipVersion(selectedClips.find(item => item.id === id), row.query.clipEdits?.[id])) : selectedClips, "Clips", { preserveOrder: Boolean(exactPlaylist) });
    dialog.className = `video-analysis-clip-editor${rowClips || selectedClips.length > 1 ? " is-row-review" : ""}`;
    dialog.setAttribute("aria-labelledby", "video-analysis-clip-editor-title");
    editorTitle = returnLibraryTrigger?.dataset.benchOpen || returnLibraryTrigger?.textContent.trim() || savedPlaylist?.label
      || trigger?.closest(".video-analysis-lane")?.querySelector(".video-analysis-lane__name")?.textContent || "";
    if ((reviewSelection && selectedClips.length > 1) || selectedClips.length > (rowClips?.length || 1)) editorTitle = "Selected clips";
    editorTitle ||= getClipPrimaryLabel(clip, getState().timeline?.laneMode || "all") || "Selected clip";
    review.title = editorTitle || "Clips";
    playlist = returnLibraryTrigger ? null : createReviewPlaylist(review, exactPlaylist ? row : null, getState());
    saveReview = playlist ? bindReviewPlaylist({ dialog, review, playlist, getState, save: savePlaylist, applyDrafts: applyReviewDrafts,
      busy: () => pending || editorOpen(), presenting: () => presenting, refresh: refreshReviewNav,
      setPending(value) {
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
      },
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
