import { readTimelinePlaylist } from "../services/savedPlaylistSource.js";
import { canDeletePlaylist, playlistLibraryEntries } from "../services/playlistLibraryService.js";
import { normalizeClipInstance } from "../domain/clipInstance.model.js";
import { confirmPlatformAction } from "../../../core/platform-confirm-dialog.mjs";
import { buildLocalVideoHandleIdentity } from "../services/localVideoSessionService.js";
import { removePlaylist } from "../services/playlistRemoval.js";

const PAGE_SIZE = 40;

export function createPlaylistLibraryController({ getRuntime, openMatch, openEditor, shouldLoadMetadata = () => true }) {
  let loading = false;
  let opening = false;
  let removing = false;
  let inboxRequest = 0;
  const update = patch => getRuntime().store.update(state => ({ ...state, playlistLibrary: { ...state.playlistLibrary, ...patch } }));

  async function loadInbox(run) {
    const request = ++inboxRequest;
    const scope = () => {
      const { userId, teamId, organizationId } = buildLocalVideoHandleIdentity({}, run.context);
      return JSON.stringify([userId, teamId, organizationId]);
    };
    const original = scope();
    const current = () => request === inboxRequest && run === getRuntime() && original === scope();
    try {
      const { shares } = await run.presentations.playlistInbox();
      if (!Array.isArray(shares)) throw new Error("Invalid playlist inbox.");
      if (current()) update({ shares, inboxError: "" });
    } catch {
      if (current()) update({ shares: [], inboxError: "Could not refresh shared playlists." });
    }
  }

  async function load() {
    if (loading || removing) return;
    const run = getRuntime();
    if (!shouldLoadMetadata(run.context, run.store.getState())) return;
    loading = true;
    update({ status: "loading", error: "" });
    if (run.presentations.playlistInbox) void loadInbox(run);
    try {
      const timelines = [];
      const presentations = [];
      for (const [items, read, property] of [
        [timelines, offset => run.timelineWorkspaceRuntime.repository.list("", PAGE_SIZE, offset), "timelines"],
        [presentations, offset => run.presentations.list(PAGE_SIZE, offset), "presentations"],
      ]) {
        for (let offset = 0; offset <= 10000; offset += PAGE_SIZE) {
          const payload = await read(offset);
          const page = payload[property] || [];
          if (page.some(item => items.some(previous => previous.id === item.id))) throw new Error("Playlists changed while loading. Please retry.");
          items.push(...page);
          if (page.length < PAGE_SIZE) break;
          if (offset === 10000) throw new Error("Too many playlists to load. Narrow the match selection.");
        }
      }
      run.store.update(state => ({ ...state,
        playlistLibrary: { ...state.playlistLibrary, timelines, status: "ready", error: "" },
        presentation: { ...state.presentation, presentations },
      }));
    } catch (error) { update({ status: "error", error: error.message || "Could not load playlists." }); }
    finally { loading = false; }
  }

  async function open(key, trigger) {
    if (opening || removing) return false;
    const run = getRuntime();
    if (!shouldLoadMetadata(run.context, run.store.getState())) return false;
    const entry = playlistLibraryEntries(run.store.getState()).find(item => item.key === key);
    if (!entry || entry.kind === "presentation") return false;
    opening = true;
    update({ openingKey: key, error: "" });
    try {
      let state = run.store.getState();
      if (entry.kind === "review") {
        const identity = () => {
          const { userId, teamId, organizationId } = buildLocalVideoHandleIdentity({}, run.context);
          return JSON.stringify([userId, teamId, organizationId]);
        };
        const viewer = identity();
        const { clips, title } = await run.presentations.playlistReview(entry.share.reviewId);
        if (run !== getRuntime() || identity() !== viewer || run.store.getState().activeAnalysisRoomTab !== "presentation") return false;
        if (!clips?.length) throw new Error("Shared playlist unavailable.");
        // A presentation can contain multiple excerpts of the same clip. Keep each
        // instance in the review dialog only, never in the recipient's own timeline.
        const ordered = clips.map((clip, index) => ({ ...normalizeClipInstance(clip), id: clip.id + ":" + index }));
        const clipEdits = Object.fromEntries(ordered.map(({ id }, index) => [id, { drawings: clips[index].drawings }]));
        return openEditor(ordered[0], trigger, ordered, { label: title, sharedReview: true,
          clipIds: ordered.map(clip => clip.id), query: { playlistKey: key, clipEdits } });
      }
      if (state.timelineWorkspace?.dirtyTimelineIds?.length || state.timelineWorkspace?.saveStatus === "saving") {
        throw new Error("Save the pending timeline changes before opening this playlist.");
      }
      if (state.match?.id !== entry.timeline.matchId) {
        const payload = await run.videos.listMatches({ matchId: entry.timeline.matchId, limit: 1 });
        const match = payload.matches?.find(item => item.id === entry.timeline.matchId);
        if (!match) throw new Error("The source match is unavailable. Your playlist is still saved.");
        run.store.update(current => ({ ...current, library: { ...current.library,
          matches: [match, ...(current.library?.matches || []).filter(item => item.id !== match.id)] } }));
        if (!await openMatch(`match:${match.id}`)) throw new Error("Could not open the playlist's match.");
      }
      const matchId = entry.timeline.matchId;
      const workspaceBefore = JSON.stringify(run.store.getState().timelineWorkspace);
      const { timeline, row, clips } = await readTimelinePlaylist(run, entry);
      if (run.store.getState().match?.id !== matchId) throw new Error("The selected match changed. Reopen the playlist.");
      if (run.store.getState().activeAnalysisRoomTab !== "presentation"
        || JSON.stringify(run.store.getState().timelineWorkspace) !== workspaceBefore) {
        throw new Error("The workspace changed while loading. Reopen the playlist.");
      }
      run.store.update(current => ({ ...current,
        allClips: [...new Map([...(current.allClips || []), ...clips.values()].map(clip => [clip.id, clip])).values()],
        timelineWorkspace: { ...current.timelineWorkspace, activeTimelineId: timeline.id,
          timelines: [timeline, ...(current.timelineWorkspace?.timelines || []).filter(item => item.id !== timeline.id)],
          loadedMatchId: matchId, loadStatus: "ready" },
      }));
      const ordered = row.clipIds.map(id => clips.get(id));
      return openEditor(ordered[0], trigger, ordered, row);
    } catch (error) { update({ error: error.message || "Could not open playlist." }); return false; }
    finally { opening = false; update({ openingKey: "" }); }
  }

  async function remove(trigger, canEdit) {
    if (loading || opening || removing || !canEdit()) return;
    const run = getRuntime();
    const state = run.store.getState();
    const key = trigger.dataset.playlistDelete;
    const lookup = current => playlistLibraryEntries(current).find(item => item.key === key);
    const entry = lookup(state);
    if (!canDeletePlaylist(state, entry) || !shouldLoadMetadata(run.context, state)) return;
    const scope = () => {
      const { userId, teamId, organizationId } = buildLocalVideoHandleIdentity({}, run.context);
      return JSON.stringify([userId, teamId, organizationId]);
    };
    const original = scope();
    const stillCurrent = () => canEdit() && original === scope();
    const count = entry.clipCount;
    const description = [entry.matchTitle, count == null ? "" : `${count} ${count === 1 ? "clip" : "clips"}`].filter(Boolean);
    removing = true;
    try {
      const confirmed = await confirmPlatformAction({
        win: trigger.ownerDocument.defaultView, tone: "danger", eyebrow: description.join(" · ") || "Playlists",
        title: entry.draft ? `Discard "${entry.title}"?` : `Delete "${entry.title}"?`,
        message: entry.draft ? "Original clips and tags will be kept." :
          "This removes the playlist for the team. Original clips and tags will be kept.",
        confirmLabel: entry.draft ? "Discard draft" : "Delete playlist",
      });
      if (!confirmed || !stillCurrent()) return;
      const latest = run.store.getState();
      const item = lookup(latest);
      if (!canDeletePlaylist(latest, item) || latest.activeAnalysisRoomTab !== "presentation") return;
      if (item.title !== entry.title || item.clipCount !== count || (item.draft && item.presentation !== entry.presentation)) {
        update({ error: "This playlist has changed. Check the list before deleting it." });
        return;
      }
      update({ openingKey: key, error: "" });
      await removePlaylist(run, entry, stillCurrent);
    } catch (error) {
      if (stillCurrent()) update({ error: error.status === 409 ? "Timeline changed. Reload playlists and try again."
        : error.message || "Could not delete playlist." });
    } finally {
      removing = false;
      if (run.store.getState().playlistLibrary?.openingKey === key) update({ openingKey: "" });
    }
  }

  return { load, open, remove };
}
