import { visibleAnalysisState } from "./services/squadVisibility.mjs";
import { runtime, videoElement, syncPlaybackControls, isFsPlayerInteractionActive } from "./video-analysis.context.js";
import { connectMatchAnalysis } from "./services/matchVision/playbackAnalysis.js";
import { preserveTagPanelEditor } from "./controllers/tagPanelEditorFocus.js";
import { preservePlayerRoster } from "./components/PlayerRoster.js";
import { preserveVideoLibrarySearch } from "./controllers/videoLibrarySearchOverlay.js";
import { preserveClipLibrarySearchOverlay } from "./controllers/clipLibrarySearchOverlay.js";
import { preserveClipLibraryFacet } from "./controllers/clipLibraryFacetControls.js";
import { preserveClipBrowserFocus } from "./services/clipBrowserFocus.js";
import {
  activeAnalysisRoomTab, renderAnalysisRoomHeader, analysisRoomTabLabel,
  renderTeamPerformanceWorkspace, renderPresentationWorkspace, renderClipLibraryWorkspace,
} from "./components/AnalysisRoomShell.js";
import { clipsForClipLibrary } from "./services/clipLibraryService.js";
import { syncFsPlayerGestureContainment } from "./video-analysis.fullscreen.js";
import { escapeHtml } from "./components/renderHelpers.js";
import { canPreparePlayableCopy } from "./video-analysis.media-access.js";
import { renderVideoLibrary, renderLibraryDayLink } from "./components/VideoLibrary.js";
import { renderFsPlayerWorkspace } from "./components/FsPlayerWorkspace.js";
import { bindPaintedVideoControls } from "./video-analysis.dom-events.js";
import {
  handleFileSelection, libraryController, openLocalVideoPicker, restoreLocalVideoHandle, thumbnails,
} from "./video-analysis.runtime.js";
import { handleWheel } from "./video-analysis.pointer.js";
import {
  preparePlayableCopy, togglePlayback, applyPlaybackRate, bindVideoRuntimeHandlers,
  markNativePlaybackReady,
} from "./video-analysis.playback.js";
import { bindVideoLibraryDatePicker } from "./controllers/videoLibraryDatePicker.js";
import { bindCalendarIdp } from "./controllers/calendarIdp.js";
import { withVideoLibraryDate } from "./video-analysis.clip-list.js";
import { setupClipLibraryPreview } from "./video-analysis.clip-preview.js";
import { bindClipComparison } from "./controllers/clipComparison.js";
import { activeMediaReference } from "./services/mediaProductionService.js";

export function paint(root, state) {
  const context = runtime?.context || {};
  const wasCoding = root.querySelector("[data-video-analysis-fs-player-workstation].is-code-mode");
  const hadCodeFocus = wasCoding?.contains(root.ownerDocument.activeElement);
  const restoreTagPanelEditor = preserveTagPanelEditor(root);
  const restorePlayerRoster = preservePlayerRoster(root);
  const restoreVideoLibrarySearch = preserveVideoLibrarySearch(root);
  const restoreClipLibrarySearch = preserveClipLibrarySearchOverlay(root);
  const restoreClipLibraryFacet = preserveClipLibraryFacet(root);
  const focusedSavedFilter = root.querySelector("[data-clip-library-saved-filter]:focus");
  const focusedAnalysisView = root.querySelector('[data-video-analysis-intelligence-action="view"]:focus');
  const cameraFocus = runtime?.mediaRuntime?.controller.camera.beforePaint();
  const restoreClipBrowserFocus = preserveClipBrowserFocus(root);
  state = visibleAnalysisState(state, runtime?.isArchived);
  state = runtime?.timelineRowOrder.prepare(state) || state;
  const previousFsPlayerVideo = root.querySelector(".video-analysis-fs-player-deck [data-video-analysis-video]");
  const secondaryFeeds = [...root.querySelectorAll("[data-video-analysis-media-secondary]")];
  const previousVideo = previousFsPlayerVideo || root.querySelector("[data-video-analysis-video]");
  const previousSrc = previousVideo?.currentSrc || previousVideo?.src || "";
  const previousTime = Number(previousVideo?.currentTime || 0);
  const wasPlaying = Boolean(previousVideo && !previousVideo.paused && !previousVideo.ended);
  const parkedFsPlayerVideo = parkPaintedVideoForPaint(root, previousFsPlayerVideo, state);
  const focusedDraft = root.querySelector("[data-video-analysis-draft]:focus")?.dataset.videoAnalysisDraft || "";
  const focusedFilter = root.querySelector("[data-video-analysis-filter]:focus")?.dataset.videoAnalysisFilter || "";
  const focusedLibraryFilter = root.querySelector("[data-video-analysis-library-filter]:focus")?.dataset.videoAnalysisLibraryFilter || "";
  const focusedIntelligenceQuery = Boolean(root.querySelector("[data-video-analysis-intelligence-query]:focus"));
  const focusedReviewNote = root.querySelector("[data-video-analysis-review-note]:focus")?.dataset.videoAnalysisReviewNote || "";
  const focusedMomentHotkey = root.querySelector("[data-video-analysis-moment-hotkey]:focus")?.dataset.videoAnalysisMomentHotkey || "";
  const focusedButtonField = root.querySelector("[data-video-analysis-button-field]:focus")?.dataset.videoAnalysisButtonField || "";
  const focusedButtonMsField = root.querySelector("[data-video-analysis-button-ms-field]:focus")?.dataset.videoAnalysisButtonMsField || "";
  const focusedTemplateField = root.querySelector("[data-video-analysis-template-field]:focus")?.dataset.videoAnalysisTemplateField || "";
  const focusedTemplateBuilderField = root.querySelector("[data-video-analysis-template-builder-field]:focus")?.dataset.videoAnalysisTemplateBuilderField || "";
  const focusedPresentationTitle = Boolean(root.querySelector("[data-video-analysis-presentation-title]:focus"));
  const focusedPresentationNotes = Boolean(root.querySelector("[data-video-analysis-presentation-notes]:focus"));
  const focusedPresentationLibrarySearch = Boolean(root.querySelector("[data-video-analysis-presentation-library-search]:focus"));
  const focusedPresentationFilter = root.querySelector("[data-video-analysis-presentation-filter]:focus")?.dataset.videoAnalysisPresentationFilter || "";
  const focusedPresentationSectionTitle = root.querySelector("[data-video-analysis-presentation-section-title]:focus")?.dataset.videoAnalysisPresentationSectionTitle || "";
  const focusedPresentationSectionNote = root.querySelector("[data-video-analysis-presentation-section-note]:focus")?.dataset.videoAnalysisPresentationSectionNote || "";
  const focusedPresentationItemTitle = root.querySelector("[data-video-analysis-presentation-item-title]:focus")?.dataset.videoAnalysisPresentationItemTitle || "";
  const focusedPresentationItemNote = root.querySelector("[data-video-analysis-presentation-item-note]:focus")?.dataset.videoAnalysisPresentationItemNote || "";
  const focusedSmartDraft = root.querySelector("[data-video-analysis-smart-draft]:focus")?.dataset.videoAnalysisSmartDraft || "";
  const focusedPresentationShareDraft = root.querySelector("[data-video-analysis-presentation-share-draft]:focus")?.dataset.videoAnalysisPresentationShareDraft || "";
  const focusedDrawingField = root.querySelector("[data-video-analysis-drawing-field]:focus")?.dataset.videoAnalysisDrawingField || "";
  const focusedMgPrincipleSearch = Boolean(root.querySelector("[data-video-analysis-mg-principle-search]:focus"));
  const { selectionStart, selectionEnd, selectionDirection } = root.ownerDocument?.activeElement || {};
  const activeTabId = activeAnalysisRoomTab(state);
  const sourceClips = activeTabId === "match-report" ? clipsForClipLibrary(state) : state.clips || [];
  const displayState = { ...state, clips: sourceClips, allClips: sourceClips };
  runtime?.disposeComparison?.();
  syncFsPlayerGestureContainment(context, state);
  root.innerHTML = `
    <section class="analysis-room-shell">
      ${renderAnalysisRoomHeader(context, activeTabId)}
      <section class="analysis-room-tab-panel" aria-label="${escapeHtml(analysisRoomTabLabel(activeTabId))}">
        <section class="video-analysis-shell">
          ${state.message || state.error ? `
            <div class="video-analysis-notifications" aria-live="polite">
              ${state.message ? `<p class="video-analysis-toast">${escapeHtml(state.message)}</p>` : ""}
              ${state.error ? `
                <div class="video-analysis-error" role="alert">
                  <span>${escapeHtml(state.error)}</span>
                  ${canPreparePlayableCopy(state) ? `<button type="button" data-video-analysis-prepare-playback>Prepare playable copy</button>` : ""}
                </div>
              ` : ""}
            </div>
          ` : ""}
          ${state.view === "library" ? renderVideoLibrary(displayState, context) : `
            ${activeTabId === "team-performance"
              ? renderTeamPerformanceWorkspace()
              : activeTabId === "presentation"
                ? renderPresentationWorkspace(state)
                : activeTabId === "match-report"
                  ? renderClipLibraryWorkspace(displayState)
                  : renderFsPlayerWorkspace(displayState)}
          `}
        </section>
      </section>
    </section>
  `;
  const timelineWorkspaceEditor = root.querySelector("[data-video-analysis-workspace-editor]");
  if (timelineWorkspaceEditor) root.appendChild(timelineWorkspaceEditor);
  bindPaintedVideoControls(root, {
    handleFileSelection,
    openLocalVideoPicker,
    handleWheel,
    preparePlayableCopy,
    restoreLocalVideoHandle,
    togglePlayback,
  });
  const video = preservePaintedVideoElement(root, parkedFsPlayerVideo || previousFsPlayerVideo) || root.querySelector("[data-video-analysis-video]");
  const nextFocus = focusedMomentHotkey
    ? root.querySelector(`[data-video-analysis-moment-hotkey="${focusedMomentHotkey}"]`)
    : focusedDraft
    ? root.querySelector(`[data-video-analysis-draft="${focusedDraft}"]`)
    : focusedFilter
      ? root.querySelector(`[data-video-analysis-filter="${focusedFilter}"]`)
      : focusedLibraryFilter
        ? root.querySelector(`[data-video-analysis-library-filter="${focusedLibraryFilter}"]`)
        : focusedIntelligenceQuery
          ? root.querySelector("[data-video-analysis-intelligence-query]")
          : focusedReviewNote
        ? root.querySelector(`[data-video-analysis-review-note="${focusedReviewNote}"]`)
        : focusedButtonField
          ? root.querySelector(`[data-video-analysis-button-field="${focusedButtonField}"]`)
          : focusedButtonMsField
            ? root.querySelector(`[data-video-analysis-button-ms-field="${focusedButtonMsField}"]`)
            : focusedTemplateField
              ? root.querySelector(`[data-video-analysis-template-field="${focusedTemplateField}"]`)
                : focusedTemplateBuilderField
                  ? root.querySelector(`[data-video-analysis-template-builder-field="${focusedTemplateBuilderField}"]`)
                  : focusedPresentationTitle
                    ? root.querySelector("[data-video-analysis-presentation-title]")
                  : focusedPresentationNotes
                    ? root.querySelector("[data-video-analysis-presentation-notes]")
                    : focusedPresentationLibrarySearch
                      ? root.querySelector("[data-video-analysis-presentation-library-search]")
                      : focusedPresentationFilter
                        ? root.querySelector(`[data-video-analysis-presentation-filter="${focusedPresentationFilter}"]`)
                        : focusedPresentationSectionTitle
                          ? root.querySelector(`[data-video-analysis-presentation-section-title="${focusedPresentationSectionTitle}"]`)
                          : focusedPresentationSectionNote
                            ? root.querySelector(`[data-video-analysis-presentation-section-note="${focusedPresentationSectionNote}"]`)
                            : focusedPresentationItemTitle
                              ? root.querySelector(`[data-video-analysis-presentation-item-title="${focusedPresentationItemTitle}"]`)
                              : focusedPresentationItemNote
                                ? root.querySelector(`[data-video-analysis-presentation-item-note="${focusedPresentationItemNote}"]`)
                                : focusedSmartDraft
                                  ? root.querySelector(`[data-video-analysis-smart-draft="${focusedSmartDraft}"]`)
                                  : focusedPresentationShareDraft
                                    ? root.querySelector(`[data-video-analysis-presentation-share-draft="${focusedPresentationShareDraft}"]`)
                                    : focusedDrawingField
                                      ? root.querySelector(`[data-video-analysis-drawing-field="${focusedDrawingField}"]`)
                                      : focusedMgPrincipleSearch
                                        ? root.querySelector("[data-video-analysis-mg-principle-search]")
                                        : null;
  if (nextFocus) {
    nextFocus.focus();
    if (Number.isFinite(selectionStart) && Number.isFinite(selectionEnd) && typeof nextFocus.setSelectionRange === "function") {
      nextFocus.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    }
  } else restoreClipBrowserFocus();
  restorePlayerRoster();
  restoreVideoLibrarySearch(matchId => renderLibraryDayLink(displayState, matchId));
  bindCalendarIdp(root, async (date, name, selection) => {
    const matchId = await libraryController().createIdpSession(date, name, !!selection, context);
    if (matchId && runtime?.store.getState().match?.id === matchId) {
      await handleFileSelection(selection.file, context, { handle: selection.handle });
    }
  });
  restoreClipLibrarySearch();
  restoreClipLibraryFacet();
  if (focusedSavedFilter) root.querySelector("[data-clip-library-saved-filter]")?.focus({ preventScroll: true });
  if (focusedAnalysisView) root.querySelector('[data-video-analysis-intelligence-action="view"][aria-pressed="true"]')?.focus({ preventScroll: true });
  bindVideoLibraryDatePicker(root, date => {
    runtime.store.update(state => withVideoLibraryDate(state, date.slice(0, 7), date));
  });
  restoreTagPanelEditor();
  if (video) {
    applyPlaybackRate(context, video);
    if (previousSrc && (video.currentSrc || video.src) === previousSrc && Number.isFinite(previousTime)) {
      try {
        video.currentTime = previousTime;
        if (wasPlaying) video.play?.().catch(() => {});
      } catch {
        // Metadata can still be loading for a newly recreated local video element.
      }
    }
    bindVideoRuntimeHandlers(video, context);
    // Keep decoded frames through tag and staff refreshes, including while paused.
    for (const feed of root.querySelectorAll("[data-video-analysis-media-secondary]")) {
      const previous = secondaryFeeds.find(old => old.readyState >= 2 && !old.seeking && !old.error && old.src === feed.src &&
        old.dataset.videoAnalysisMediaSecondary === feed.dataset.videoAnalysisMediaSecondary);
      if (previous) feed.replaceWith(previous);
      else feed.onloadedmetadata = () => {
        if (feed.isConnected) runtime?.mediaRuntime?.controller.syncSecondaryVideos(videoElement(runtime.context));
      };
    }
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
    syncPlaybackControls(context, video);
    if (video.readyState >= 1) markNativePlaybackReady(video);
  }
  setupClipLibraryPreview(root, displayState);
  const run = runtime;
  connectMatchAnalysis(run, video, () => runtime === run && isFsPlayerInteractionActive(context, run.store.getState()));
  if (runtime) runtime.disposeComparison = bindClipComparison(root, displayState,
    () => runtime?.store.getState() || {}, () => runtime?.context || context);
  runtime?.mediaRuntime?.controller.camera.afterPaint(cameraFocus);
  runtime?.staffSync?.paint();
  // Swapping the workspace removes the focused toggle. Keep keyboard input in
  // the player without taking focus from fields, menus or a dialog.
  const doc = root.ownerDocument;
  if (doc.activeElement === doc.body && doc.documentElement.classList.contains("is-video-analysis-fs-player-active")) {
    if (state.fsPlayer?.mode === "code" && (!wasCoding || hadCodeFocus)) {
      root.querySelector("[data-video-analysis-fs-player-workstation]")?.focus({ preventScroll: true });
    } else if (wasCoding && state.fsPlayer?.mode !== "code") {
      root.querySelector("[data-video-analysis-code-mode]")?.focus({ preventScroll: true });
    }
  }
  if (activeTabId === "presentation") thumbnails(context).ensureThumbnails();
}

function videoSourceOf(video) {
  return String(video?.currentSrc || video?.src || video?.getAttribute?.("src") || "");
}

function shouldParkPaintedVideoForPaint(previousVideo, state = {}) {
  if (!previousVideo || previousVideo.error) return false;
  if (!previousVideo.classList?.contains("video-analysis-video")) return false;
  if (state.view !== "workspace" || activeAnalysisRoomTab(state) !== "fs-player") return false;
  if (state.fsPlayer?.mode !== "code" && state.fsPlayer?.fullscreen !== true) return false;
  const nextSrc = String(activeMediaReference(state)?.objectUrl || state.videoRef?.objectUrl || "");
  return Boolean(nextSrc && videoSourceOf(previousVideo) === nextSrc);
}

function videoParkingElement(root) {
  const doc = root?.ownerDocument || document;
  if (!doc?.body) return null;
  let parking = doc.querySelector("[data-video-analysis-video-parking]");
  if (!parking) {
    parking = doc.createElement("div");
    parking.dataset.videoAnalysisVideoParking = "1";
    parking.setAttribute("aria-hidden", "true");
    Object.assign(parking.style, {
      height: "1px",
      left: "-10000px",
      overflow: "hidden",
      pointerEvents: "none",
      position: "fixed",
      top: "-10000px",
      width: "1px",
    });
    doc.body.appendChild(parking);
  }
  return parking;
}

function parkPaintedVideoForPaint(root, previousVideo, state = {}) {
  if (!shouldParkPaintedVideoForPaint(previousVideo, state)) return null;
  const parking = videoParkingElement(root);
  if (!parking) return null;
  parking.appendChild(previousVideo);
  return previousVideo;
}

function shouldReusePaintedVideo(previousVideo, nextVideo) {
  if (!previousVideo || !nextVideo || previousVideo === nextVideo) return false;
  if (previousVideo.error) return false;
  if (!previousVideo.classList?.contains("video-analysis-video")) return false;
  if (!nextVideo.classList?.contains("video-analysis-video")) return false;
  const previousSrc = videoSourceOf(previousVideo);
  const nextSrc = videoSourceOf(nextVideo);
  return Boolean(previousSrc && nextSrc && previousSrc === nextSrc);
}

function copyRenderedVideoAttributes(fromVideo, toVideo) {
  if (!fromVideo || !toVideo) return;
  const nextNames = new Set(Array.from(fromVideo.attributes || []).map((attribute) => attribute.name));
  Array.from(toVideo.attributes || []).forEach((attribute) => {
    if (!nextNames.has(attribute.name)) toVideo.removeAttribute(attribute.name);
  });
  Array.from(fromVideo.attributes || []).forEach((attribute) => {
    if (attribute.name === "src" && videoSourceOf(toVideo) === attribute.value) return;
    toVideo.setAttribute(attribute.name, attribute.value);
  });
}

function preservePaintedVideoElement(root, previousVideo) {
  const nextVideo = root?.querySelector?.(".video-analysis-fs-player-deck [data-video-analysis-video]");
  if (!shouldReusePaintedVideo(previousVideo, nextVideo)) {
    if (previousVideo?.parentElement?.dataset?.videoAnalysisVideoParking === "1") previousVideo.remove();
    return nextVideo;
  }
  copyRenderedVideoAttributes(nextVideo, previousVideo);
  nextVideo.replaceWith(previousVideo);
  return previousVideo;
}
