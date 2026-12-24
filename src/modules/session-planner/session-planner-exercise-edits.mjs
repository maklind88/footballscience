import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import { isGoalkeeperLibraryExercise, isSpecializedLibraryExercise } from "../exercise-library/exercise-library-state.mjs";
import {
  newWarmUpTitle,
  unsetWarmUpMinutes,
  warmUpTemplateFields,
  warmUpEditableFields,
  warmUpFieldValue,
} from "./session-planner-warm-up-write.mjs";

export function createSessionPlannerExerciseEdits({
  addSessionPlannerBlock, canEditWarmUp, confirmSessionPlannerAction, deps, getSessionPlannerSelectedBlock,
  getSessionPlannerSelectedSession, local, renderSessionPlannerWorkspace, writeWarmUpBlock,
}) {
  const {
    areSessionPlannerBlockFieldValuesEqual = Object.is, assignSessionPlannerBlockFieldValue,
    canEditSessionPlanner, cloneSessionPlannerLibraryExercise, cloneSessionPlannerTacticalElement,
    createSessionPlannerReviewNoteFromBlock, createSessionPlannerReviewNoteId,
    createSessionPlannerVisualUploadHelpers, getSessionPlannerExerciseLibrary,
    getSessionPlannerExerciseReviewNotes, getSessionPlannerLibraryNow, getSessionPlannerLibraryUserId,
    isSessionPlannerLibraryExerciseArchived, markSessionPlannerBlockFieldsUpdated,
    normalizeSessionPlannerPlayerBoardColors, normalizeSessionPlannerPlayerBoardCustomPeople,
    normalizeSessionPlannerPlayerBoardPositions, normalizeSessionPlannerTacticalFrames,
    sessionPlannerBlockMergeFields, setSessionPlannerExerciseLibrary = () => {}, showSessionPlannerToast,
    writeSessionPlannerExerciseLibraryToStorage, writeSessionPlannerState,
  } = deps;

  const sessionPlannerVisualUploadHelpers = createSessionPlannerVisualUploadHelpers();
  function findSessionPlannerBlockById(blockId) {
    const sessions = local.sessionPlannerState?.sessions || {};
    for (const session of Object.values(sessions)) {
      const block = Array.isArray(session?.blocks)
        ? session.blocks.find((candidate) => candidate.id === blockId)
        : null;
      if (block) {
        return block;
      }
    }
    return null;
  }
  async function normalizeSessionPlannerVisualUpload(file) {
    return sessionPlannerVisualUploadHelpers.normalizeVisualUpload(file);
  }
  async function handleSessionPlannerVisualUpload(file) {
    if (!canEditSessionPlanner() || !file) {
      return;
    }
    if (!file.type.startsWith("image/")) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    const blockId = block.id;
    const previousVisualImage = block.visualImage || "";
    try {
      const visualImage = await normalizeSessionPlannerVisualUpload(file);
      const targetBlock = findSessionPlannerBlockById(blockId);
      if (!targetBlock) {
        return;
      }
      targetBlock.visualImage = visualImage;
      markSessionPlannerBlockFieldsUpdated(targetBlock, ["visualImage"]);
      if (!writeSessionPlannerState()) {
        targetBlock.visualImage = previousVisualImage;
        markSessionPlannerBlockFieldsUpdated(targetBlock, ["visualImage"]);
        writeSessionPlannerState();
        showSessionPlannerToast("The image could not be saved. Try a smaller file.", "error");
        return;
      }
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
      showSessionPlannerToast("Uploaded image saved.");
    } catch {
      showSessionPlannerToast("The image could not be uploaded.", "error");
    }
  }
  function syncSessionPlannerPostSessionNotesToLibrary(block = getSessionPlannerSelectedBlock()) {
    if (!block?.libraryExerciseId || !canEditSessionPlanner()) {
      return false;
    }
    const library = getSessionPlannerExerciseLibrary().map(cloneSessionPlannerLibraryExercise);
    const exerciseIndex = library.findIndex((exercise) => exercise.id === block.libraryExerciseId);
    if (exerciseIndex < 0) {
      return false;
    }
    const exercise = library[exerciseIndex];
    if (isSpecializedLibraryExercise(exercise)) return false;
    const noteId = createSessionPlannerReviewNoteId(local.sessionPlannerState?.selectedDate || "", block.id || "");
    const existingReviewNotes = getSessionPlannerExerciseReviewNotes(exercise);
    const existingNote = existingReviewNotes.find((note) => note.id === noteId) || null;
    const nextNote = createSessionPlannerReviewNoteFromBlock(block, { existingNote });
    const nextReviewNotes = nextNote
      ? [nextNote, ...existingReviewNotes.filter((note) => note.id !== noteId)]
      : existingReviewNotes.filter((note) => note.id !== noteId);
    if (JSON.stringify(existingReviewNotes) === JSON.stringify(nextReviewNotes)) {
      return true;
    }
    const now = getSessionPlannerLibraryNow();
    const nextExercise = cloneSessionPlannerLibraryExercise({
      ...exercise,
      reviewNotes: nextReviewNotes,
      updatedAt: now,
      updatedBy: getSessionPlannerLibraryUserId(),
    });
    library[exerciseIndex] = nextExercise;
    const writeResult = writeSessionPlannerExerciseLibraryToStorage(library);
    if (writeResult?.then) return writeResult.then(result => {
      if (!result.saved) { showSessionPlannerToast("Post-session note saved on the block, but not in the exercise library.", "warning"); return false; }
      setSessionPlannerExerciseLibrary(result.exercises); return true;
    });
    if (!writeResult.saved) {
      showSessionPlannerToast("Post-session note saved on the block, but not in the exercise library.", "warning");
      return false;
    }
    setSessionPlannerExerciseLibrary(writeResult.exercises);
    return true;
  }
  async function applySessionPlannerExercise(exerciseId) {
    const exercise = getSessionPlannerExerciseLibrary().find((item) => item.id === exerciseId);
    if (!exercise || isGoalkeeperLibraryExercise(exercise)) return;
    if (exercise.exerciseKind === "warm-up") {
      if (!local.sessionPlannerWarmUpLibraryOpen || !canEditWarmUp()) return;
      const session = getSessionPlannerSelectedSession();
      const warmUp = session.blocks.find(isSessionPlannerWarmUpBlock);
      const hasContent = warmUp && (
        ![newWarmUpTitle, "Warm Up"].includes(warmUp.title) || warmUp.minutes !== unsetWarmUpMinutes ||
    warmUpTemplateFields.some((field) => field !== "title" && field !== "minutes" && Boolean(warmUp[field]))
      );
      const changesContent = hasContent && warmUpTemplateFields.some((field) => Object.hasOwn(exercise, field) && warmUp[field] !== exercise[field]);
      if (changesContent) {
        const confirmed = await confirmSessionPlannerAction({
          title: "Replace Warm Up?",
          message: `Use "${exercise.title}" for this session? This replaces the current planning fields included in the template.`,
          confirmLabel: "Use template",
          tone: "warning",
        });
        const latest = getSessionPlannerSelectedSession();
        if (!confirmed || latest.date !== session.date || latest.blocks.find(isSessionPlannerWarmUpBlock) !== warmUp ||
      !local.sessionPlannerWarmUpLibraryOpen || !canEditWarmUp()) return;
      }
      return addSessionPlannerBlock({ warmUp: true, template: exercise });
    }
    const block = getSessionPlannerSelectedBlock();
    if (!canEditSessionPlanner() || !block || isSessionPlannerWarmUpBlock(block) || local.sessionPlannerWarmUpLibraryOpen) return;
    if (isSessionPlannerLibraryExerciseArchived(exercise)) {
      showSessionPlannerToast("Restore the exercise before using it in a session.", "warning");
      return;
    }
    const {
      archivedAt,
      archivedBy,
      createdAt,
      createdBy,
      source,
      tags,
      updatedAt,
      updatedBy,
      versions,
      reviewNotes,
      postSessionNotes,
      ...exerciseContent
    } = exercise;
    Object.assign(block, {
      ...exerciseContent,
      id: block.id,
      label: block.label,
      libraryExerciseId: exercise.id,
      postSessionNotes: block.postSessionNotes || "",
      visualImage: exercise.visualImage || "",
      playerBoardPositions: normalizeSessionPlannerPlayerBoardPositions(exercise.playerBoardPositions),
      playerBoardColors: normalizeSessionPlannerPlayerBoardColors(exercise.playerBoardColors),
      playerBoardCustomPeople: normalizeSessionPlannerPlayerBoardCustomPeople(exercise.playerBoardCustomPeople),
      tacticalFrames: normalizeSessionPlannerTacticalFrames(exercise.tacticalFrames),
      tacticalActiveFrameId: exercise.tacticalActiveFrameId || "",
      tacticalElements: Array.isArray(exercise.tacticalElements)
        ? exercise.tacticalElements.map(cloneSessionPlannerTacticalElement)
        : [],
    });
    markSessionPlannerBlockFieldsUpdated(block, sessionPlannerBlockMergeFields);
    local.sessionPlannerLibraryOpen = false;
    local.sessionPlannerAddMenuOpen = false;
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function updateSelectedSessionPlannerBlockField(field, rawValue, options = {}) {
    const block = getSessionPlannerSelectedBlock();
    const warmUp = isSessionPlannerWarmUpBlock(block);
    if (warmUp ? !canEditWarmUp() || !warmUpEditableFields.includes(field) : !canEditSessionPlanner()) return;
    if (warmUp) {
      rawValue = warmUpFieldValue(field, rawValue);
      if (rawValue === undefined) {
        showSessionPlannerToast(field === "minutes" ? "Enter whole minutes from 0 to 180." : "This Warm Up field is too long.", "warning");
        return false;
      }
    }
    const syncReview = !warmUp && field === "postSessionNotes" && options.syncExerciseReview;
    const previousValue = block?.[field];
    if (!assignSessionPlannerBlockFieldValue(block, field, rawValue)) {
      return;
    }
    if (areSessionPlannerBlockFieldValuesEqual(previousValue, block[field])) {
      if (syncReview) {
        return syncSessionPlannerPostSessionNotesToLibrary(block);
      }
      return false;
    }
    markSessionPlannerBlockFieldsUpdated(block, [field]);
    const saved = warmUp ? writeWarmUpBlock(block, [field]) : writeSessionPlannerState();
    if (saved && syncReview) {
      syncSessionPlannerPostSessionNotesToLibrary(block);
    }
    return saved;
  }

  return {
    applySessionPlannerExercise, findSessionPlannerBlockById, handleSessionPlannerVisualUpload,
    normalizeSessionPlannerVisualUpload, syncSessionPlannerPostSessionNotesToLibrary,
    updateSelectedSessionPlannerBlockField,
  };
}
