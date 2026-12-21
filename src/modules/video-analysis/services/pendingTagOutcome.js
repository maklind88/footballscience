import { isSameVideoSession } from "./localVideoSessionService.js";
import { codingClipsFromState } from "./codingInteractionService.js";
import { taggingExercise } from "./trainingSession.js";

export function sameTagSession(before, after) {
  return isSameVideoSession(before, after) && before.staff?.viewerId === after.staff?.viewerId;
}

// A hotkey can arrive before the server has assigned the new sub-phase an id.
// Bind it to that request, never to whatever sits under the playhead on return.
export function pendingOutcomeFor(run, state, playheadMs) {
  const pending = run.pendingOutcome;
  if (!pending || !sameTagSession(pending.state, state)
    || pending.state.draft.metadata !== state.draft?.metadata
    || taggingExercise(pending.state)?.id !== taggingExercise(state, playheadMs)?.id
    || (pending.state.selectedClipId !== state.selectedClipId && state.selectedClipId !== pending.savedId)) return null;
  const { startMs, endMs, metadata } = pending.state.draft;
  if (playheadMs < startMs - 250 || playheadMs > Math.max(endMs, metadata.taggedAtMs) + 250) return null;
  return pending;
}

export async function waitForPendingTag(run, pending, outcome) {
  const request = Symbol();
  pending.request = request;
  run.store.setState({ message: `Saving ${pending.state.draft.subPhase} · ${outcome}...` });
  const saved = await pending.promise;
  const current = run.store.getState();
  if (!saved?.id || pending.request !== request || !sameTagSession(pending.state, current)
    || current.canEdit === false || current.status === "error") return null;
  const clip = codingClipsFromState(current).find(item => item.id === saved.id);
  if (!clip || clip.matchId !== current.match.id || clip.videoId !== current.video.id
    || clip.revision !== saved.revision || current.timeline?.pendingArchiveClipIds?.includes(saved.id)) {
    run.store.setState({ message: "", error: "Tag changed. Select the clip and set its outcome again." });
    return null;
  }
  return clip;
}
