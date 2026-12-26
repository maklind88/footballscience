import { getRoot, isFsPlayerInteractionActive, runtime } from "./video-analysis.context.js";
import { isSameVideoSession } from "./services/localVideoSessionService.js";
import { shouldLoadMetadata, shouldPreservePlaybackPreparation } from "./video-analysis.media-access.js";
import { isTraining, updateSetup } from "./services/trainingSession.js";
import { plannerPreview } from "./services/sessionPlannerImport.js";
import { plannedLineupForVideo } from "./services/matchLineup.js";
import { timelineClipLimit } from "./timeline/timeline.staff-sync.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import { clipHasTag, clipMatchesOwner } from "./services/tagPanelStateService.js";
import { preserveTimelineViewport } from "./timeline/timeline.viewport.js";

const CLIP_PAGE_LIMIT = 200;

export function withVideoLibraryDate(state, calendarMonth, date = "") {
  return {
    ...state,
    library: { ...state.library, searchLimit: 0, filters: { ...state.library?.filters, calendarMonth, date } },
  };
}

export function canRefreshStaff(run, query) {
  const state = run.store.getState();
  const root = getRoot(run.context);
  return state.match?.id === query.matchId && state.video?.id === query.videoId
    && isFsPlayerInteractionActive(run.context, state) && state.clipLoadStatus === "ready"
    && state.status === "ready" && !state.timeline?.pendingArchiveClipIds?.length
    && !run.timelineClipEditor?.isOpen() && !run.codePipInteraction && !run.trainingDrag
    && root && !root.ownerDocument.hidden
    && !root.querySelector(".video-analysis-template-overlay, #fs-timeline-staff:popover-open, input:focus:not(.fs-roster input), textarea:focus, [role=dialog]:not([popover])");
}

export async function loadClips(nextFilters = null, { background = false, expectedViewer } = {}) {
  const run = runtime;
  if (!run) return;
  const state = run.store.getState();
  if (!background) run.staffSync.stop();
  const request = run.clipLoadRequest = Symbol();
  const isCurrent = () => runtime === run && run.clipLoadRequest === request && isSameVideoSession(state, run.store.getState());
  const filters = nextFilters || state.filters;
  if (!shouldLoadMetadata(run.context, state)) {
    const preservePlaybackPreparation = shouldPreservePlaybackPreparation(state);
    run.store.setState({
      status: preservePlaybackPreparation ? state.status : "ready",
      filters,
      error: preservePlaybackPreparation ? state.error : "",
    });
    return;
  }
  const preservePlaybackPreparation = shouldPreservePlaybackPreparation(state);
  if (!background) run.store.setState({
    status: "loading-clips",
    clipLoadStatus: "loading",
    error: preservePlaybackPreparation ? state.error : "",
  });
  try {
    const timelineLoad = !background && run.timelineWorkspaceRuntime.load({ matchId: state.match?.id || state.videoRef?.matchId || "" });
    const query = {
      search: filters.search, phase: filters.phase, subPhase: filters.subPhase, outcome: filters.outcome,
      miniGamePrincipleId: filters.miniGamePrincipleId, unit: filters.unit, descriptorValue: filters.descriptorValue,
      matchId: state.match?.id || "", videoId: state.video?.id || "",
      ...(isTraining(state) ? { training: "1" } : { matchSetup: "1" }),
    };
    const versions = [];
    let trainingSetup;
    let viewerId = "";
    let clips = [];
    for (let offset = 0; offset < timelineClipLimit; offset += CLIP_PAGE_LIMIT) {
      if (!isCurrent()) return;
      const payload = await run.clips.list({
        ...query, timeline: query.matchId && query.videoId ? "load" : "",
        limit: CLIP_PAGE_LIMIT,
        offset,
      });
      if (expectedViewer && payload.viewerId !== expectedViewer) throw new Error("Staff account changed. Reopen the video.");
      if (payload.viewerId && Array.isArray(payload.versions)) {
        if (!offset) trainingSetup = payload.trainingSetup;
        if (viewerId && viewerId !== payload.viewerId) throw new Error("Staff account changed. Reopen the video.");
        viewerId = payload.viewerId;
        versions.push(...payload.versions);
      }
      const pageClips = (payload.clips || []).map(normalizeClipInstance);
      const pageSize = Math.max(0, Number(payload.pageSize ?? pageClips.length) || 0);
      clips = clips.concat(pageClips);
      if (pageSize < CLIP_PAGE_LIMIT) break;
    }
    if (!isCurrent() || (background && (!canRefreshStaff(run, query) || state.clips !== run.store.getState().clips))) return;
    clips = [...new Map(clips.map(clip => [clip.id, clip])).values()];
    if (filters.playerId) {
      clips = clips.filter((clip) => (clip.players || []).some((player) => (player.player_id || player.playerId) === filters.playerId));
    }
    if (filters.subPhase) {
      clips = clips.filter((clip) => String(clip.subPhase || clip.sub_phase || "") === filters.subPhase);
    }
    if (filters.tag) clips = clips.filter((clip) => clipHasTag(clip, filters.tag));
    if (filters.ownerId) clips = clips.filter((clip) => clipMatchesOwner(clip, filters.ownerId));
    const plan = await plannerPreview(run.store.getState(), run.context, trainingSetup);
    if (!isCurrent() || (background && (!canRefreshStaff(run, query) || state.clips !== run.store.getState().clips))) return;
    const restore = background && preserveTimelineViewport(getRoot(run.context));
    run.store.update((current) => {
      const preservePlaybackPreparation = shouldPreservePlaybackPreparation(current);
      const pendingArchiveIds = new Set(uniqueClipIds(current.timeline?.pendingArchiveClipIds || []));
      const visibleClips = pendingArchiveIds.size
        ? clips.filter((clip) => !pendingArchiveIds.has(String(clip.id || "")))
        : clips;
      return {
        ...updateSetup(current, query.videoId, trainingSetup),
        plannedLineup: plannedLineupForVideo(current, run.context),
        plannerPreview: plan,
        staff: viewerId ? { ...current.staff, viewerId } : current.staff,
        pendingTagVideo: query.videoId,
        pendingTagCount: run.recovery.list(viewerId ? { ...current, staff: { ...current.staff, viewerId } } : current).length,
        status: preservePlaybackPreparation ? current.status : "ready",
        clipLoadStatus: "ready",
        clips: visibleClips,
        filters,
        error: background || preservePlaybackPreparation ? current.error : "",
      };
    });
    if (restore) restore();
    if (isCurrent()) run.staffSync.watch(query, versions, viewerId);
    await timelineLoad;
  } catch (error) {
    if (!isCurrent()) return;
    if (background) throw error;
    run.store.setState({ status: "error", clipLoadStatus: "error", error: error.message || "Could not load clips." });
  }
}

export async function loadSavedSearches() {
  const run = runtime;
  if (!run) return;
  if (!shouldLoadMetadata(run.context, run.store.getState())) return;
  try {
    const payload = await run.clips.listSavedSearches(40);
    run.store.setState({ savedSearches: payload.savedSearches || [] });
  } catch {
    run.store.setState({ savedSearches: [] });
  }
}

export function uniqueClipIds(ids = []) {
  return Array.from(new Set(ids.map((id) => String(id || "").trim()).filter(Boolean)));
}
