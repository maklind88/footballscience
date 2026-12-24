import { isSpecializedLibraryExercise } from "./exercise-library-state.mjs";

export function createExerciseLibraryArchiveActions({
  canEdit, confirmAction, showToast, getNow, getUserId, isExerciseArchived, getExercises,
  setExercises, writeExercises, completeWrite, rerenderWorkspace,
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

  return { archiveExercise, restoreExercise };
}
