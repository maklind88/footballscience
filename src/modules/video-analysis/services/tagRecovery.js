import { buildLocalVideoHandleIdentity } from "./localVideoSessionService.js";

function scope(state, context) {
  const { organizationId, teamId } = buildLocalVideoHandleIdentity(state, context);
  const viewer = state.staff?.viewerId;
  if (!viewer || !state.match?.id || !state.video?.id || !state.canEdit) return "";
  return "fs-tag-queue:" + JSON.stringify([organizationId, teamId, viewer, state.match.id, state.video.id]);
}

// Keep only unsent new tags in this tab. Never cache credentials, video or mutations to saved tags.
export function createTagRecovery(store, context) {
  const win = context.win || globalThis.window;
  const key = () => scope(store.getState(), context);
  let syncing = false;
  function read(id) {
    if (!id) return [];
    const rows = JSON.parse(win.sessionStorage.getItem(id) || "[]");
    return rows.filter(row => row.clip && !row.clip.id && row.clip.metadata?.recoveryKey);
  }
  function list(state) {
    try { return read(scope(state, context)); } catch { return []; }
  }
  function write(id, items) {
    if (items.length) win.sessionStorage.setItem(id, JSON.stringify(items));
    else win.sessionStorage.removeItem(id);
    if (key() === id) store.setState({ pendingTagCount: items.length, pendingTagVideo:store.getState().video.id });
  }
  async function send(clip, autoPhase, post) {
    const state = store.getState();
    const id = key();
    if (!id || clip.id || clip.videoId !== state.video.id || clip.matchId !== state.match.id || !win?.crypto?.randomUUID) return post(clip);
    const draft = { ...clip, metadata: { ...clip.metadata, recoveryKey: win.crypto.randomUUID() } };
    if (win.navigator.onLine !== false) {
      try { return await post(draft); }
      catch (error) { if (!(error instanceof TypeError)) throw error; }
    }
    try {
      write(id, [...read(id), { clip:draft, autoPhase }]);
    } catch {
      throw new Error("Tag not saved. Browser storage unavailable. Keep this tab open and retry.");
    }
    throw new Error("Tag pending in this tab. Open Save history to sync.");
  }
  async function sync(repository, reload) {
    const id = key();
    if (!id || syncing) return;
    syncing = true;
    try {
      for (const item of read(id)) {
        const state = store.getState();
        if (id !== key() || item.clip.matchId !== state.match.id || item.clip.videoId !== state.video.id) throw new Error("Session changed.");
        const saved = await repository.retryTag(item, state.staff.viewerId);
        if (!saved?.clip?.id) throw new Error("Sync not confirmed. Try again.");
        write(id, read(id).filter(row => row.clip.metadata.recoveryKey !== item.clip.metadata.recoveryKey));
      }
    } finally {
      syncing = false;
      if (id === key()) await reload();
    }
  }
  return { list, send, sync };
}
