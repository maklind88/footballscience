import { normalizeAnalysisTimeline } from "../domain/timelineWorkspace.model.js";
import { filteredPlaylistLibrary } from "./playlistLibraryService.js";
import { normalizePresentationItem, presentationQueue } from "./presentationService.js";

function unavailableReason(entry, clip) {
  if (entry.kind !== "timeline") return "";
  if (entry.timeline.matchId !== (clip.matchId || clip.match_id)) return "Different match or training";
  if (entry.row.locked) return "Locked";
  if (entry.row.clipIds.includes(clip.id)) return "Already added";
  if (entry.clipCount >= 1000) return "Full";
  return "";
}

export function clipPlaylistDestinations(state, clip) {
  // Only use server snapshots, never unsaved edits or the Playlists tab's search/filter.
  const saved = filteredPlaylistLibrary({
    library: state.library, match: state.match,
    playlistLibrary: { timelines: state.playlistLibrary.timelines },
    presentation: { presentations: state.presentation.presentations },
  });
  return saved.filter(entry => !entry.draft).map(entry => ({
    ...entry, unavailable: unavailableReason(entry, clip),
  })).sort((a, b) => Number(!!a.unavailable) - Number(!!b.unavailable));
}

function pending(workspace, id) {
  return workspace?.dirtyTimelineIds?.includes(id) || workspace?.saveStatus === "saving";
}

async function appendTimelineClip(run, entry, clip, isCurrent) {
  const { timeline, row } = entry;
  const reason = unavailableReason(entry, clip);
  if (reason) throw new Error(reason);
  if (pending(run.store.getState().timelineWorkspace, timeline.id)) {
    throw new Error("Save the pending timeline changes first.");
  }
  const clipIds = [...row.clipIds, clip.id];
  // The save RPC checks this snapshot's revision. Do not switch the active match.
  const result = await run.timelineWorkspaceRuntime.repository.save({
    ...timeline, rows: timeline.rows.map(item => item.id === row.id ? { ...item, clipIds } : item),
  });
  const saved = normalizeAnalysisTimeline(result.timeline || {});
  const updated = saved.rows.find(item => item.id === row.id || (row.query.playlistKey && item.query.playlistKey === row.query.playlistKey));
  if (saved.id !== timeline.id || saved.matchId !== timeline.matchId || JSON.stringify(updated?.clipIds) !== JSON.stringify(clipIds)) {
    throw new Error("Save could not be verified. Check Playlists before retrying.");
  }
  if (!isCurrent()) return;
  const refresh = values => values.map(item => item.id === saved.id && item.revision <= saved.revision ? saved : item);
  run.store.update(state => {
    const workspace = state.timelineWorkspace;
    return { ...state, message: `Clip added to "${updated.label}".`,
      playlistLibrary: { ...state.playlistLibrary, timelines: refresh(state.playlistLibrary.timelines) },
      timelineWorkspace: !workspace?.timelines || pending(workspace, saved.id) ? workspace
        : { ...workspace, timelines: refresh(workspace.timelines) },
    };
  });
}

export async function saveClipDestination({ run, clip, entry, title, isCurrent }) {
  if (!isCurrent() || !run.store.getState().canEdit) throw new Error("Reopen Clip Library to continue.");
  if (entry?.kind === "timeline") return appendTimelineClip(run, entry, clip, isCurrent);
  if (!entry?.presentation?.id && !title) throw new Error("Choose a playlist or enter a new name.");
  const { presentation } = await run.presentations.addClip(clip.id, entry ? { presentationId: entry.presentation.id } : { title });
  const item = presentationQueue(presentation).find(value => value.clipId === clip.id);
  if (!presentation?.id || (entry && presentation.id !== entry.presentation.id) || !item) {
    throw new Error("Save could not be verified. Check Playlists before retrying.");
  }
  if (!isCurrent()) return;
  run.store.update(state => {
    const workspace = state.presentation;
    let current = workspace.current;
    if (current?.id === presentation.id && !presentationQueue(current).some(value => value.clipId === clip.id)) {
      const addition = normalizePresentationItem({ ...item, clip: item.clip || clip });
      current = { ...current, sections: current.sections.map(section => section.id === item.sectionId
        ? { ...section, items: [...section.items, addition] } : section) };
    }
    return { ...state, message: `Clip added to "${presentation.title}".`,
      presentation: { ...workspace, current,
        presentations: [presentation, ...workspace.presentations.filter(value => value.id !== presentation.id)] },
    };
  });
}
