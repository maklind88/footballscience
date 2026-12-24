import { normalizeAnalysisTimeline } from "../domain/timelineWorkspace.model.js";
import { normalizeClipInstance } from "../domain/clipInstance.model.js";
import { isPlaylistRow } from "../timeline/timeline.playlist-rows.js";
import { normalizePresentation, presentationQueue } from "./presentationService.js";

const unavailable = "Some source clips are unavailable. The saved playlist has been kept unchanged.";

async function readClips(run, matchId, ids) {
  const clips = new Map();
  for (let offset = 0; offset <= 10000; offset += 200) {
    const result = await run.clips.list({ matchId, limit: 200, offset });
    for (const value of result.clips || []) {
      const clip = normalizeClipInstance(value);
      if (clip.matchId === matchId && !["archived", "deleted"].includes(value.status)) clips.set(clip.id, clip);
    }
    if (ids.every(id => clips.has(id)) || (result.pageSize ?? result.clips?.length ?? 0) < 200) break;
  }
  if (ids.some(id => !clips.has(id))) throw new Error(unavailable);
  return clips;
}

export async function readTimelinePlaylist(run, entry) {
  const { matchId, id } = entry.timeline;
  const payload = await run.timelineWorkspaceRuntime.repository.list(matchId, 1, 0, id);
  const raw = payload.timelines?.find(item => item.id === id);
  if (!raw) throw new Error("The playlist is unavailable. Reload Playlists before retrying.");
  const timeline = normalizeAnalysisTimeline(raw);
  const row = timeline.rows.find(item => item.id === entry.row.id && isPlaylistRow(item)
    && item.query.playlistKey === entry.row.query.playlistKey);
  if (timeline.matchId !== matchId || !row?.clipIds.length) throw new Error("This playlist has no available clips. Its saved data has not changed.");
  return { timeline, row, clips: await readClips(run, matchId, row.clipIds) };
}

// Sharing reads the saved version without changing the coach's open match or editor.
export async function readSavedPlaylist(run, entry) {
  if (entry.kind === "timeline") {
    const { row, clips } = await readTimelinePlaylist(run, entry);
    return { title: row.label, items: row.clipIds.map(id => ({ clip: clips.get(id), edits: row.query.clipEdits?.[id] })) };
  }
  const { presentation } = await run.presentations.get(entry.presentation.id);
  if (!presentation || presentation.id !== entry.presentation.id) throw new Error(unavailable);
  const queue = presentationQueue(normalizePresentation(presentation));
  if (!queue.length) throw new Error("This saved playlist has no clips.");
  const matches = new Map();
  for (const item of queue) {
    const id = item.clip?.matchId || item.clip?.match_id;
    if (!id || item.clip.id !== item.clipId) throw new Error(unavailable);
    if (!matches.has(id)) matches.set(id, []);
    matches.get(id).push(item.clipId);
  }
  const clips = new Map();
  for (const [matchId, ids] of matches) {
    const sources = await readClips(run, matchId, ids);
    for (const id of ids) clips.set(id, sources.get(id));
  }
  return { title: presentation.title, items: queue.map(item => ({ clip: clips.get(item.clipId), edits: item })) };
}
