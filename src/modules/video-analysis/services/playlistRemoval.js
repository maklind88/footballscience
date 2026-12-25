import { normalizeAnalysisTimeline } from "../domain/timelineWorkspace.model.js";
import { isPlaylistRow } from "../timeline/timeline.playlist-rows.js";
import { createDefaultPresentation } from "./presentationService.js";
import { removeTimelineRows } from "./timelineWorkspaceService.js";

function pending(workspace, id) {
  return workspace?.dirtyTimelineIds?.includes(id) || workspace?.saveStatus === "saving";
}

function withoutPresentation(state, entry) {
  const workspace = state.presentation;
  const id = entry.presentation.id;
  const presentations = (workspace.presentations || []).filter(item => item.id !== id);
  if (id && workspace.current?.id !== id) {
    const activePresentationId = workspace.activePresentationId === id ? "" : workspace.activePresentationId;
    return { ...state, presentation: { ...workspace, presentations, activePresentationId } };
  }
  const current = createDefaultPresentation();
  return { ...state, presentation: {
    ...workspace, presentations, current, activePresentationId: "", activeSectionId: current.sections[0]?.id || "",
    selectedItemId: "", selectedClipId: "", drawingUndoStack: [], drawingRedoStack: [], presenterIndex: 0,
  } };
}

function withSavedTimeline(state, saved, rowId) {
  const workspace = state.timelineWorkspace;
  const refresh = timelines => timelines.map(item => item.id === saved.id && item.revision <= saved.revision ? saved : item);
  const playlistLibrary = { ...state.playlistLibrary, timelines: refresh(state.playlistLibrary.timelines || []) };
  if (!workspace?.timelines?.some(item => item.id === saved.id) || pending(workspace, saved.id)) {
    return { ...state, playlistLibrary };
  }
  return { ...state, playlistLibrary, timelineWorkspace: {
    ...workspace, timelines: refresh(workspace.timelines),
    selectedRowIds: (workspace.selectedRowIds || []).filter(id => id !== rowId),
  } };
}

export async function removePlaylist(run, entry, stillCurrent) {
  if (entry.kind === "presentation") {
    if (!entry.draft) {
      const { presentation } = await run.presentations.archive(entry.presentation.id);
      if (presentation?.id !== entry.presentation.id || presentation.status !== "archived") {
        throw new Error("Could not verify deletion. Reload playlists before retrying.");
      }
    }
    if (stillCurrent()) run.store.update(state => withoutPresentation(state, entry));
    return;
  }

  // Use the complete server timeline, not the filtered lanes visible in FS Player.
  const { timeline, row } = entry;
  const repository = run.timelineWorkspaceRuntime.repository;
  const { timelines } = await repository.list(timeline.matchId, 1, 0, timeline.id);
  const fresh = timelines?.find(item => item.id === timeline.id && item.matchId === timeline.matchId);
  const target = fresh?.rows?.find(item => item.id === row.id);
  if (!isPlaylistRow(target) || target.locked || fresh.revision !== timeline.revision ||
      target.label !== row.label || target.query.playlistKey !== row.query.playlistKey) {
    throw new Error("This playlist has changed. Reload playlists before deleting it.");
  }
  if (!stillCurrent()) return;
  if (pending(run.store.getState().timelineWorkspace, timeline.id)) {
    throw new Error("Save pending timeline changes before deleting this playlist.");
  }
  // The save operation rejects stale revisions and archives only omitted rows.
  const next = removeTimelineRows(fresh, [row.id]);
  const result = await repository.save(next);
  const saved = normalizeAnalysisTimeline({ ...fresh, ...result.timeline });
  if (saved.id !== timeline.id || saved.matchId !== timeline.matchId || saved.revision <= timeline.revision ||
      saved.rows.some(item => item.id === row.id) || saved.rows.length !== next.rows.length ||
      next.rows.some(item => !saved.rows.some(value => value.id === item.id))) {
    throw new Error("Could not verify deletion. Reload playlists before retrying.");
  }
  if (stillCurrent()) run.store.update(state => withSavedTimeline(state, saved, row.id));
}
