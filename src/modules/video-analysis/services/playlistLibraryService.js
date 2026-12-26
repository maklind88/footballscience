import { normalizeAnalysisTimeline } from "../domain/timelineWorkspace.model.js";
import { presentationQueue } from "./presentationService.js";
import { isPlaylistRow } from "../timeline/timeline.playlist-rows.js";

export function savedPlaylistEntries(state = {}) {
  const timelines = new Map();
  for (const value of [...(state.playlistLibrary?.timelines || []), ...(state.timelineWorkspace?.timelines || [])]) {
    const timeline = normalizeAnalysisTimeline(value);
    const previous = timelines.get(timeline.id);
    if (timeline.status === "active" && (!previous || previous.revision <= timeline.revision)) timelines.set(timeline.id, timeline);
  }
  const matches = new Map((state.library?.matches || []).map(match => [match.id, match]));
  if (state.match?.id) matches.set(state.match.id, state.match);
  return [...timelines.values()].flatMap(timeline => timeline.rows.filter(isPlaylistRow).map(row => ({
    key: `timeline:${timeline.id}:${row.id}`, kind: "timeline", title: row.label,
    clipCount: row.clipIds.length, updatedAt: timeline.updatedAt, timeline, row,
    matchTitle: matches.get(timeline.matchId)?.title || timeline.title,
  })));
}

export function playlistLibraryEntries(state = {}) {
  const current = state.presentation?.current || {};
  const saved = state.presentation?.presentations || [];
  const presentations = !current.id && presentationQueue(current).length ? [current, ...saved] : saved;
  const entries = [...savedPlaylistEntries(state), ...presentations.map(value => {
    const item = value.id && value.id === current.id ? { ...value, ...current } : value;
    const queue = presentationQueue(item);
    const rawCount = queue.length || item.metadata?.clipCount || item.metadata?.clip_count;
    const count = Number(rawCount);
    return { key: `presentation:${item.id || "draft"}`, kind: "presentation", title: String(item.title || "Untitled playlist"),
      clipCount: rawCount == null ? null : Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0,
      updatedAt: item.updatedAt || item.createdAt, presentation: item,
      matchTitle: item.purpose || "", draft: !item.id };
  })];
  if (!state.playlistLibrary?.shares?.length) return entries;
  const shares = new Map(state.playlistLibrary.shares.map(item => [item.reference, item]));
  // A delivery must not replace an existing editable entry in All playlists.
  const receivedView = state.playlistLibrary.inboxOnly || state.playlistLibrary.sharedKey;
  const library = entries.flatMap(entry => {
    const share = shares.get(playlistReference(entry));
    if (share?.reviewId) {
      if (receivedView) return [];
      shares.delete(share.reference);
    }
    return share ? { ...entry, share } : entry;
  });
  for (const share of shares.values()) {
    if (!share.reviewId) continue;
    library.push({ key: "review:" + share.reviewId, kind: "review", title: share.title, share,
      clipCount: share.clipCount, updatedAt: share.sharedAt });
  }
  return library;
}

export function playlistReference(entry) {
  if (entry.draft) return "";
  if (entry.kind === "review") return entry.share.reference;
  return entry.kind === "timeline"
    ? `timeline:${entry.timeline.id}:${entry.row.query.playlistKey || entry.row.id}`
    : entry.key;
}

export function canDeletePlaylist(state, entry) {
  return Boolean(state.canEdit && entry && entry.kind !== "review" && !state.playlistLibrary?.sharedKey && !state.playlistLibrary?.inboxOnly && !entry.row?.locked);
}

export function playlistUrl(entry, location) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("workspace", "analysis-room");
  url.searchParams.set("playlist", playlistReference(entry));
  return url.href;
}

export function filteredPlaylistLibrary(state = {}, library = playlistLibraryEntries(state)) {
  const search = String(state.presentation?.librarySearch || "").trim().toLowerCase();
  const sort = state.presentation?.librarySort || "updated";
  const inbox = state.playlistLibrary?.inboxOnly;
  const date = item => String((inbox && item.share?.sharedAt) || item.updatedAt || "");
  const entries = library.filter(item => state.playlistLibrary?.sharedKey
    ? playlistReference(item) === state.playlistLibrary.sharedKey
    : (!inbox || item.share) && `${item.title} ${item.matchTitle} ${item.share?.sharedBy || ""}`.toLowerCase().includes(search));
  return entries.sort((a, b) => (sort === "name" ? a.title.localeCompare(b.title, "en", { numeric: true })
    : sort === "clips" ? b.clipCount - a.clipCount
      : date(b).localeCompare(date(a))) || a.key.localeCompare(b.key));
}
