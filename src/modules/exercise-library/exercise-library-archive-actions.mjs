import { isSpecializedLibraryExercise } from "./exercise-library-state.mjs";
import { deletedExerciseMarker, sameLibraryRecord } from "./library-save-protocol.mjs";

export function createExerciseLibraryArchiveActions({
  canEdit, confirmAction, showToast, getNow, getUserId, isExerciseArchived, getExercises,
  setExercises, writeExercises, completeWrite, rerenderWorkspace, getScope = () => "",
}) {
  async function archiveExercise(exerciseId) {
    if (!canEdit()) {
      return;
    }
    const library = getExercises();
    const exercise = library.find((item) => item.id === exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise)) {
      return;
    }
    if (isExerciseArchived(exercise)) {
      showToast(`"${exercise.title || "Exercise"}" is already archived.`, "warning");
      return;
    }
    const shouldArchive = await Promise.resolve(confirmAction({
      eyebrow: "Exercise Library",
      title: "Archive exercise?",
      message: `Archive "${exercise.title || "this exercise"}" from the library?\n\nIt will stay saved and can be restored from Archive.`,
      confirmLabel: "Archive",
      tone: "warning",
    }));
    if (!shouldArchive) {
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    return completeWrite(writeExercises(
      library.map((item) =>
        item.id === exerciseId
          ? {
              ...item,
              archivedAt: now,
              archivedBy: currentUserId,
              updatedAt: now,
              updatedBy: currentUserId,
            }
          : item
      )
    ), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The library could not be updated. The exercise stayed active.", "error");
      return;
    }
    setExercises(writeResult.exercises);
    rerenderWorkspace();
    showToast(`Archived in library: "${exercise.title || "Exercise"}".`);
    });
  }

  function restoreExercise(exerciseId) {
    if (!canEdit()) {
      return;
    }
    const library = getExercises();
    const exercise = library.find((item) => item.id === exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise)) {
      return;
    }
    if (!isExerciseArchived(exercise)) {
      showToast(`"${exercise.title || "Exercise"}" is already active.`, "warning");
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    return completeWrite(writeExercises(
      library.map((item) =>
        item.id === exerciseId
          ? {
              ...item,
              archivedAt: "",
              archivedBy: "",
              updatedAt: now,
              updatedBy: currentUserId,
            }
          : item
      )
    ), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The exercise could not be restored. It stayed archived.", "error");
      return;
    }
    setExercises(writeResult.exercises);
    rerenderWorkspace();
    showToast(`Restored to library: "${exercise.title || "Exercise"}".`);
    });
  }

  async function deleteArchivedExercise(exerciseId) {
    if (!canEdit() || !exerciseId) return;
    const exercise = getExercises().find(item => item.id === exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise) || !isExerciseArchived(exercise)) return;
    const scope = getScope();
    const userId = getUserId();
    const original = structuredClone(exercise);
    const confirmed = await confirmAction({
      eyebrow: "Exercise Library",
      title: "Delete archived exercise?",
      message: `Permanently delete “${original.title || "Untitled Exercise"}” and its saved versions from the library?\n\nExisting sessions will keep their copies. This cannot be undone.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!confirmed || !canEdit() || scope !== getScope() || userId !== getUserId()) return;
    const library = getExercises();
    const current = library.find(item => item.id === exerciseId);
    if (!current || !isExerciseArchived(current) || !sameLibraryRecord(current, original)) {
      showToast("This exercise changed. Check the archive and try again.", "warning");
      return;
    }
    const marker = deletedExerciseMarker(current, getNow());
    const next = library.map(item => item === current ? marker : item);
    return completeWrite(writeExercises(next, { deleteArchived: true }), result => {
      if (scope !== getScope() || userId !== getUserId()) return;
      if (!result.saved) {
        showToast("Deletion was not confirmed. Check the archive before retrying.", "error");
        return;
      }
      setExercises(result.exercises);
      rerenderWorkspace();
      showToast(`Deleted “${original.title || "Untitled Exercise"}” from the library.`);
    });
  }

  return { archiveExercise, restoreExercise, deleteArchivedExercise };
}
