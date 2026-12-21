import {
  clipsForClipLibrary, clipStartMs, buildClipLibraryClipOrder, clipLibraryGroupBy,
  clipLibraryBrowseFilters, clipEndMs,
} from "./services/clipLibraryService.js";
import { createAnalysisReportPresentation } from "./services/analysisReportService.js";
import {
  createDefaultPresentation, updatePresentationSection, addClipToPresentation,
} from "./services/presentationService.js";
import { runtime } from "./video-analysis.context.js";

export function selectedClipFromPresentationSources(state = {}, clipId = "") {
  const sourceClips = Array.isArray(state.presentation?.sourceClips) ? state.presentation.sourceClips : [];
  const clips = Array.isArray(state.clips) ? state.clips : [];
  const allClips = Array.isArray(state.allClips) ? state.allClips : [];
  return sourceClips.find((clip) => clip.id === clipId)
    || clips.find((clip) => clip.id === clipId)
    || allClips.find((clip) => clip.id === clipId)
    || { id: clipId };
}

export function clipLibraryPreviewPatch(state = {}, clipIds = [], activeIndex = 0) {
  const queueIds = clipIds.map((id) => String(id || "")).filter(Boolean);
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, queueIds.length - 1));
  const clipId = queueIds[safeIndex] || queueIds[0] || "";
  const clip = clipsForClipLibrary(state).find(item => item.id === clipId);
  return {
    selectedClipId: clipId,
    clipLibrary: {
      ...(state.clipLibrary || {}),
      previewClipId: clipId,
      previewQueueIds: queueIds,
      previewActiveIndex: safeIndex,
    },
    timeline: {
      ...(state.timeline || {}),
      playheadMs: clipStartMs(clip),
    },
  };
}

function orderedSelectedClipLibraryClips(state = {}) {
  const selectedIds = new Set((Array.isArray(state.clipLibrary?.selectedClipIds) ? state.clipLibrary.selectedClipIds : [])
    .map((id) => String(id || ""))
    .filter(Boolean));
  const source = clipsForClipLibrary(state);
  const orderedIds = buildClipLibraryClipOrder(source, clipLibraryGroupBy(state));
  const byId = new Map(source.map((clip) => [String(clip.id || ""), clip]));
  const visible = orderedIds.filter((id) => selectedIds.has(id)).map((id) => byId.get(id)).filter(Boolean);
  const visibleIds = new Set(visible.map((clip) => String(clip.id || "")));
  return [
    ...visible,
    ...source.filter((clip) => selectedIds.has(String(clip.id || "")) && !visibleIds.has(String(clip.id || ""))),
  ];
}

export function presentationFromClipLibrarySelection(state = {}, kind = "playlist") {
  if (kind === "report") {
    return createAnalysisReportPresentation({ ...state, intelligence: {}, matrix: {} }, clipsForClipLibrary(state));
  }
  const clips = orderedSelectedClipLibraryClips(state);
  let current = createDefaultPresentation();
  current = {
    ...current,
    title: "FS Player Playlist",
    purpose: "clip-playlist",
    metadata: {
      source: "clip-library-selection",
      filters: clipLibraryBrowseFilters(state),
    },
  };
  current = updatePresentationSection(current, "opening", { title: "Playlist" });
  current = addClipsToPresentation(current, "opening", clips);
  return { current, activeSectionId: "opening", clips };
}

export function setupClipLibraryPreview(root, state = {}) {
  const previewClipId = String(state.clipLibrary?.previewClipId || "");
  const video = root?.querySelector?.("[data-video-analysis-clip-library-video]");
  if (!previewClipId || !video || video.dataset.videoAnalysisPreviewStarted === "1") return;
  const clip = clipsForClipLibrary(state).find(item => item.id === previewClipId);
  if (!clip?.id) return;
  const startSeconds = clipStartMs(clip) / 1000;
  const endSeconds = Math.max(startSeconds + 0.1, clipEndMs(clip) / 1000);
  video.dataset.videoAnalysisPreviewStarted = "1";
  video.dataset.videoAnalysisPreviewEnd = String(endSeconds);
  const startPlayback = () => {
    try {
      video.currentTime = startSeconds;
    } catch {
      // The browser may reject seeking before metadata is ready for a local object URL.
    }
    video.play?.().catch(() => {});
  };
  video.addEventListener("timeupdate", () => {
    const limit = Number(video.dataset.videoAnalysisPreviewEnd || endSeconds);
    if (Number.isFinite(limit) && Number(video.currentTime || 0) >= limit) {
      const queueIds = (Array.isArray(state.clipLibrary?.previewQueueIds) ? state.clipLibrary.previewQueueIds : [])
        .map((id) => String(id || ""))
        .filter(Boolean);
      const activeIndex = Math.max(0, Number(state.clipLibrary?.previewActiveIndex || 0));
      const nextIndex = activeIndex + 1;
      if (queueIds.length > 1 && nextIndex < queueIds.length && video.dataset.videoAnalysisPreviewAdvancing !== "1") {
        video.dataset.videoAnalysisPreviewAdvancing = "1";
        runtime?.store?.update((current) => ({
          ...current,
          ...clipLibraryPreviewPatch(current, queueIds, nextIndex),
        }));
        return;
      }
      video.pause?.();
      video.currentTime = limit;
    }
  });
  if (video.readyState >= 1) startPlayback();
  else video.addEventListener("loadedmetadata", startPlayback, { once: true });
}

export function addClipsToPresentation(presentation = {}, sectionId = "", clips = []) {
  return clips.reduce((current, clip) => addClipToPresentation(current, sectionId, clip), presentation || createDefaultPresentation());
}
