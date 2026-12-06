import { normalizeClipInstance } from "../domain/clipInstance.model.js";
import { clipHasTag, clipMatchesOwner } from "../services/tagPanelStateService.js";
import { clipLibraryBrowseFilters, clipLibraryQueryFilters, normalizedClipLibraryFilters, clipLibraryScopeParams } from "../services/clipLibraryService.js";

const pageSize = 200;
const maxPagesPerLoad = 5;
const scanLimit = 10000; // The clips endpoint bounds offsets at 10,000.

export function createClipLibraryBrowseController({ store, listClips, canLoad, getWindow }) {
  let request;
  let timeout;

  function update(patch, selectedClipIds) {
    store.update(state => ({
      ...state,
      clipLibrary: {
        ...state.clipLibrary,
        browse: { ...state.clipLibrary?.browse, ...patch },
        ...(selectedClipIds ? { selectedClipIds } : {}),
      },
    }));
  }

  function cancel() {
    request?.abort();
    getWindow()?.clearTimeout(timeout);
  }

  async function fetchResults(filters, signal, previous) {
    if (signal.aborted) return;
    const state = store.getState();
    if (!canLoad(state)) {
      update({ status: "error", clips: [], offset: 0, hasMore: false });
      return;
    }
    const { scope, tag, ownerId, ...query } = filters;
    const queryFilters = clipLibraryQueryFilters(query);
    const source = clipLibraryScopeParams(scope, state);
    const byId = new Map((previous?.clips || []).map(clip => [clip.id, clip]));
    let offset = previous?.offset || 0;
    let hasMore = true;
    try {
      for (let page = 0; page < maxPagesPerLoad && offset < scanLimit; page += 1) {
        const payload = await listClips({ ...queryFilters, ...source, searchMode: "words", limit: pageSize, offset }, { signal });
        if (signal.aborted) return;
        for (const row of payload.clips || []) {
          const clip = normalizeClipInstance(row);
          if (clip.id && (!tag || clipHasTag(clip, tag)) && (!ownerId || clipMatchesOwner(clip, ownerId))) byId.set(clip.id, clip);
        }
        const read = Number(payload.pageSize ?? payload.clips?.length ?? 0);
        hasMore = read >= pageSize;
        offset += hasMore ? pageSize : Number.isFinite(read) ? read : 0;
        if (!hasMore || byId.size - (previous?.clips?.length || 0) >= 100) break;
      }
      const current = store.getState();
      const currentSource = clipLibraryScopeParams(scope, current);
      if (source.videoId !== currentSource.videoId || source.matchId !== currentSource.matchId) {
        update({ status: "idle" });
        return;
      }
      const archived = new Set(current.timeline?.pendingArchiveClipIds || []);
      const clips = [...byId.values()].filter(clip => !archived.has(clip.id));
      const selected = current.clipLibrary?.selectedClipIds || [];
      const allowed = new Set(clips.map(clip => clip.id));
      update({ clips, status: "ready", offset, hasMore: hasMore && offset < scanLimit, truncated: hasMore && offset >= scanLimit },
        current.clipLibrary?.analysisResults ? undefined : selected.filter(id => allowed.has(id)));
    } catch {
      if (!signal.aborted) update({ status: previous ? "more-error" : "error" });
    }
  }

  function load(patch = {}, { replace = false, debounce = false, more = false } = {}) {
    const state = store.getState();
    const previous = more ? state.clipLibrary?.browse : null;
    if (more && (!previous?.hasMore || previous.status === "loading-more")) return;
    const filters = normalizedClipLibraryFilters({ ...(replace ? {} : clipLibraryBrowseFilters(state)), ...patch }, state);
    cancel();
    request = new AbortController();
    const { signal } = request;
    if (more) update({ status: "loading-more" });
    else update({ filters, clips: [], status: "loading", hasMore: false, truncated: false, offset: 0 });
    if (debounce && filters.search.trim()) timeout = getWindow().setTimeout(() => fetchResults(filters, signal, previous), 220);
    else void fetchResults(filters, signal, previous);
  }

  return { load, cancel };
}
