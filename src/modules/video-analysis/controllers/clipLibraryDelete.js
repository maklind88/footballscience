import { confirmPlatformAction } from "../../../core/platform-confirm-dialog.mjs";
import { clipsForClipLibrary, clipSourceLine, clipStartMs } from "../services/clipLibraryService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { canChangeTag } from "../timeline/timeline.staff.js";
import { afterLibraryArchive } from "../video-analysis.timeline-edits.js";

function editableClip(state, id) {
  if (!state.canEdit || state.activeAnalysisRoomTab !== "match-report" || state.clipLibrary.deletingId) return null;
  return clipsForClipLibrary(state).find(clip => clip.id === id && canChangeTag(state, clip));
}

export async function deleteLibraryClip(trigger, run, isCurrent) {
  const state = run.store.getState();
  const clip = editableClip(state, trigger.dataset.clipLibraryDelete);
  if (!clip) return;
  const { id, revision } = clip;
  const label = trigger.closest("article").querySelector("[data-clip-library-open-clip]").title;
  const confirmed = await confirmPlatformAction({
    win: trigger.ownerDocument.defaultView,
    tone: "danger",
    eyebrow: clipSourceLine(clip, state),
    title: "Delete clip?",
    message: `Remove "${label}" at ${formatVideoTime(clipStartMs(clip))} from the library and timeline? The original video and other clips will be kept.`,
    confirmLabel: "Delete clip",
  });
  if (!confirmed || !isCurrent()) return;
  const current = editableClip(run.store.getState(), id);
  if (!current) return;
  const patch = changes => run.store.update(value => ({ ...value, clipLibrary: { ...value.clipLibrary, ...changes } }));
  if (current.revision !== revision) {
    patch({ deleteError: "This clip has changed. Check it before deleting." });
    return;
  }
  patch({ deletingId: id, deleteError: "" });
  try {
    const result = await run.clips.archive(id, revision);
    if (!isCurrent()) return;
    if (result.clip?.id !== id) throw new Error("Could not verify clip deletion. Refresh the library.");
    const loading = run.store.getState().clipLibrary.browse?.status === "loading-more";
    if (loading) run.clipBrowser.cancel();
    run.store.update(value => afterLibraryArchive(value, id));
    if (loading) run.clipBrowser.load();
  } catch (error) {
    if (isCurrent()) patch({ deletingId: "", deleteError: error.message || "Could not delete clip." });
  }
}
