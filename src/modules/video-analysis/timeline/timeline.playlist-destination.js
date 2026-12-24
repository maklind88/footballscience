import { openPlaylistDestinationDialog } from "../controllers/clipLibraryPlaylistDialog.js";
import { savedPlaylistEntries } from "../services/playlistLibraryService.js";
import { playlistClipVersion } from "./timeline.playlist-clips.js";

const sourceClips = state => state.allClips?.length ? state.allClips : state.clips || [];

export function reviewDestinations(state, review) {
  const { timelineWorkspace, match } = state;
  const available = new Set(sourceClips(state).map(clip => clip.id));
  return savedPlaylistEntries({ timelineWorkspace, match })
    .filter(({ timeline, row }) => timeline.matchId === match?.id && row.query.playlistKey)
    .map(entry => {
      const { row } = entry;
      const existing = new Set(row.clipIds);
      const duplicates = review.entries.filter(({ clip }) => existing.has(clip.id));
      const addCount = review.entries.length - duplicates.length;
      const unavailable = row.locked ? "Locked"
        : !addCount ? "Already added"
        : existing.size + addCount > 1000 ? "Full"
        : row.clipIds.some(id => !available.has(id)) ? "Clips unavailable"
        : duplicates.some(({ clip, draft }) => draft || Object.keys(clip.playlistEdits || {}).length)
          ? "Edited clip already added" : "";
      return { ...entry, matchTitle: "", addCount, unavailable };
    })
    .sort((a, b) => Number(!!a.unavailable) - Number(!!b.unavailable)
      || String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

export function chooseReviewDestination({ dialog, review, playlist, getState }) {
  const { match } = getState();
  const clipCount = review.entries.length;
  return new Promise(resolve => {
    let choice = null;
    const opened = openPlaylistDestinationDialog({
      trigger: dialog.querySelector("[data-playlist-save]"),
      label: [`${clipCount} ${clipCount === 1 ? "clip" : "clips"}`, match?.title].filter(Boolean).join(" \u00b7 "),
      initialName: playlist.label, clipCount,
      loadEntries: async () => reviewDestinations(getState(), review),
      isCurrent: () => dialog.open && getState().match?.id === match?.id && getState().canEdit,
      onSave: destination => { choice = destination; },
      onClose: () => resolve(dialog.open && getState().match?.id === match?.id ? choice : null),
    });
    if (!opened) resolve(null);
  });
}

export function reviewSaveDraft(state, review, playlist, destination) {
  const { row, timeline } = destination || {};
  const originals = new Map(row ? sourceClips(state).map(clip => [clip.id, clip]) : []);
  const entries = new Map();
  // Keep the destination's order and versions. A later Save must include the whole list.
  for (const id of row?.clipIds || []) {
    if (!originals.has(id)) throw new Error("A playlist clip is unavailable. Reopen this match.");
    entries.set(id, { clip: playlistClipVersion(originals.get(id), row.query.clipEdits?.[id]), draft: null });
  }
  for (const entry of review.entries) {
    if (!entries.has(entry.clip.id)) entries.set(entry.clip.id, entry);
  }
  const draft = {
    key: row?.query.playlistKey || playlist.key, rowId: row?.id || playlist.rowId,
    timelineId: timeline?.id || playlist.timelineId, revision: timeline?.revision || playlist.revision,
    label: row?.label || playlist.label, clipIds: [...entries.keys()],
    clipEdits: Object.fromEntries([...entries].map(([id, { clip }]) => [id, clip.playlistEdits || {}])),
  };
  return { draft, entries: [...entries.values()] };
}
