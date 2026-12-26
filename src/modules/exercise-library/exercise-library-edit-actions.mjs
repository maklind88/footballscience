import { isSpecializedLibraryExercise } from "./exercise-library-state.mjs";
import { libraryDrawingFields } from "./exercise-library-edit-draft.mjs";
import { sameLibraryRecord } from "./library-save-protocol.mjs";

export function createExerciseLibraryEditActions({
  canEdit, showToast, renderResults, getNow, getUserId, createStableId, isExerciseArchived,
  normalizeTitle, formatMultiValue, normalizeTags, clamp, cloneExercise, createVersionSnapshot,
  appendVersion, getExercises, setExercises, writeExercises, getExerciseById, getEditFields,
  setUiState, completeWrite, rerenderWorkspace, getUniqueTitle,
}) {
  function getExerciseEditSnapshot(source = {}) {
    return {
      title: String(source.title || "").trim() || "Untitled Exercise",
      focus: String(source.focus || "").trim(),
      phase: formatMultiValue(source.phase),
      subPhase: formatMultiValue(source.subPhase),
      tags: normalizeTags(source.tags),
      minutes: Number.isFinite(Number(source.minutes)) ? Math.max(0, Number(source.minutes)) : 0,
      time: String(source.time || "").trim(),
      intensity: Number.isFinite(Number(source.intensity)) ? clamp(Number(source.intensity), 1, 5) : 3,
      pitchSize: String(source.pitchSize || "").trim(),
      material: String(source.material || "").trim(),
      objective: String(source.objective || "").trim(),
      why: String(source.why || "").trim(),
      organization: String(source.organization || "").trim(),
      principles: String(source.principles || "").trim(),
    };
  }

  function getExerciseComparableSnapshot(exercise = {}) {
    return getExerciseEditSnapshot({
      title: exercise.title,
      focus: exercise.focus,
      phase: exercise.phase,
      subPhase: exercise.subPhase,
      tags: exercise.tags,
      minutes: exercise.minutes,
      time: exercise.time,
      intensity: exercise.intensity,
      pitchSize: exercise.pitchSize,
      material: exercise.material,
      objective: exercise.objective,
      why: exercise.why,
      organization: exercise.organization,
      principles: exercise.principles,
    });
  }

  function hasExerciseEditChanges(exercise = {}, editFields = getEditFields()) {
    return JSON.stringify(getExerciseComparableSnapshot(exercise)) !== JSON.stringify(getExerciseEditSnapshot(editFields))
      || Object.entries(libraryDrawingFields(editFields)).some(([key, value]) => !sameLibraryRecord(value, exercise[key]));
  }

  function getExerciseChanges(fields) {
    return { ...getExerciseEditSnapshot(fields), ...libraryDrawingFields(fields) };
  }

  function duplicateExercise(exerciseId) {
    if (!canEdit()) {
      return;
    }
    const exercise = getExerciseById(exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise)) {
      return;
    }
    if (isExerciseArchived(exercise)) {
      showToast("Restore the exercise before duplicating it.", "warning");
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    const duplicateTitle = getUniqueTitle(`${exercise.title || "Untitled Exercise"} Copy`);
    const duplicate = cloneExercise({
      ...exercise,
      id: createStableId("exercise"),
      title: duplicateTitle,
      createdAt: now,
      createdBy: currentUserId,
      updatedAt: now,
      updatedBy: currentUserId,
      archivedAt: "",
      archivedBy: "",
      source: "duplicate",
      versions: [createVersionSnapshot(exercise, "Duplicated from original")],
    });
    const library = getExercises().map(cloneExercise);
    return completeWrite(writeExercises([duplicate, ...library]), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The duplicate could not be saved. The library was not changed.", "error");
      return;
    }
    setExercises(writeResult.exercises);
    setUiState({
      editExerciseId: "",
      archiveView: "active",
      filterOpen: "",
    });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Duplicated and saved: "${duplicate.title}".`
        : `Duplicated and saved: "${duplicate.title}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  function updateExerciseFromEdit(exerciseId) {
    if (!canEdit()) {
      return;
    }
    const exercise = getExerciseById(exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise) || isExerciseArchived(exercise)) {
      return;
    }
    const editFields = getEditFields();
    const nextSnapshot = getExerciseChanges(editFields);
    const nextTitle = nextSnapshot.title || "Untitled Exercise";
    const titleConflict = getExercises().some(
      (item) => item.id !== exercise.id && !isSpecializedLibraryExercise(item) && normalizeTitle(item.title) === normalizeTitle(nextTitle)
    );
    if (titleConflict) {
      showToast("Another library exercise already uses that title.", "warning");
      return;
    }
    if (!hasExerciseEditChanges(exercise, editFields)) {
      setUiState({ editExerciseId: "" });
      renderResults();
      showToast("No library changes to save.", "warning");
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    const nextExercise = cloneExercise({
      ...exercise,
      ...nextSnapshot,
      updatedAt: now,
      updatedBy: currentUserId,
      versions: appendVersion(exercise, "Edited"),
    });
    return completeWrite(writeExercises(getExercises().map((item) => (item.id === exercise.id ? nextExercise : item))), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The edit could not be saved. The original exercise stayed intact.", "error");
      return;
    }
    setExercises(writeResult.exercises);
    setUiState({ editExerciseId: "" });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Updated in library: "${nextExercise.title}".`
        : `Updated in library: "${nextExercise.title}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  function saveExerciseEditAsCopy(exerciseId) {
    if (!canEdit()) {
      return;
    }
    const exercise = getExerciseById(exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise) || isExerciseArchived(exercise)) {
      return;
    }
    const nextSnapshot = getExerciseChanges(getEditFields());
    const requestedTitle = nextSnapshot.title || exercise.title || "Untitled Exercise";
    const copyTitle = getUniqueTitle(
      normalizeTitle(requestedTitle) === normalizeTitle(exercise.title) ? `${requestedTitle} Copy` : requestedTitle
    );
    const now = getNow();
    const currentUserId = getUserId();
    const copiedExercise = cloneExercise({
      ...exercise,
      ...nextSnapshot,
      id: createStableId("exercise"),
      title: copyTitle,
      createdAt: now,
      createdBy: currentUserId,
      updatedAt: now,
      updatedBy: currentUserId,
      archivedAt: "",
      archivedBy: "",
      source: "edited-copy",
      versions: [createVersionSnapshot(exercise, "Copied before edit")],
    });
    return completeWrite(writeExercises([copiedExercise, ...getExercises()]), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The copy could not be saved. The original exercise stayed intact.", "error");
      return;
    }
    setExercises(writeResult.exercises);
    setUiState({
      editExerciseId: "",
      archiveView: "active",
    });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Saved copy: "${copiedExercise.title}".`
        : `Saved copy: "${copiedExercise.title}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  return {
    getExerciseEditSnapshot, getExerciseComparableSnapshot, hasExerciseEditChanges, duplicateExercise,
    updateExerciseFromEdit, saveExerciseEditAsCopy,
  };
}
