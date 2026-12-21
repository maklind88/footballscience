import {
  isWarmUpLibraryExercise, warmUpExerciseKind, warmUpTemplateLimits,
} from "./exercise-library-state.mjs";
import { newWarmUpTitle, warmUpTemplateFields } from "../session-planner/session-planner-warm-up-write.mjs";
import { createExerciseLibraryFolderActions } from "./exercise-library-folder-actions.mjs";
import { createExerciseLibraryEditActions } from "./exercise-library-edit-actions.mjs";
import { createExerciseLibraryArchiveActions } from "./exercise-library-archive-actions.mjs";

function defaultNoop() {}

function defaultWriteExercises(exercises = []) {
  return { saved: true, backupSaved: true, exercises };
}

function defaultWriteFolders(folders = []) {
  return { saved: true, backupSaved: true, folders };
}

function defaultCreateFolder(source = {}) {
  return { ...source };
}

function defaultCloneExercise(exercise = {}) {
  return JSON.parse(JSON.stringify(exercise || {}));
}

function defaultNormalizeTitle(title = "") {
  return String(title || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function defaultNormalizeMultiValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || "").trim()).filter(Boolean);
  }
  return String(value || "")
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function defaultFormatMultiValue(value) {
  return defaultNormalizeMultiValue(value).join(", ");
}

function defaultNormalizeTags(value) {
  return defaultNormalizeMultiValue(value);
}

function defaultClamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function defaultGetUiState() {
  return {
    selectedFolderId: "all",
    editExerciseId: "",
    archiveView: "active",
    filterOpen: "",
    pendingSave: null,
  };
}

export function createExerciseLibraryActions(options = {}) {
  const canEdit = typeof options.canEdit === "function" ? options.canEdit : () => false;
  const canManageWarmUp = typeof options.canManageWarmUp === "function" ? options.canManageWarmUp : () => false;
  const isWarmUpBlock = typeof options.isWarmUpBlock === "function" ? options.isWarmUpBlock : () => false;
  const confirmAction = typeof options.confirm === "function" ? options.confirm : () => true;
  const showToast = typeof options.showToast === "function" ? options.showToast : defaultNoop;
  const renderWorkspace = typeof options.renderWorkspace === "function" ? options.renderWorkspace : defaultNoop;
  const renderResults = typeof options.renderResults === "function" ? options.renderResults : defaultNoop;
  const getNow = typeof options.getNow === "function" ? options.getNow : () => new Date().toISOString();
  const getUserId = typeof options.getUserId === "function" ? options.getUserId : () => "";
  const createStableId =
    typeof options.createStableId === "function" ? options.createStableId : (prefix = "item") => `${prefix}-${Date.now()}`;
  const createFolder = typeof options.createFolder === "function" ? options.createFolder : defaultCreateFolder;
  const normalizeFolderVisibility =
    typeof options.normalizeFolderVisibility === "function" ? options.normalizeFolderVisibility : (value) => value || "team";
  const normalizeFolderExerciseIds =
    typeof options.normalizeFolderExerciseIds === "function" ? options.normalizeFolderExerciseIds : defaultNormalizeMultiValue;
  const isFolderArchived = typeof options.isFolderArchived === "function" ? options.isFolderArchived : () => false;
  const isExerciseArchived = typeof options.isExerciseArchived === "function" ? options.isExerciseArchived : () => false;
  const normalizeTitle = typeof options.normalizeTitle === "function" ? options.normalizeTitle : defaultNormalizeTitle;
  const normalizeMultiValue =
    typeof options.normalizeMultiValue === "function" ? options.normalizeMultiValue : defaultNormalizeMultiValue;
  const formatMultiValue = typeof options.formatMultiValue === "function" ? options.formatMultiValue : defaultFormatMultiValue;
  const normalizeTags = typeof options.normalizeTags === "function" ? options.normalizeTags : defaultNormalizeTags;
  const clamp = typeof options.clamp === "function" ? options.clamp : defaultClamp;
  const cloneExercise = typeof options.cloneExercise === "function" ? options.cloneExercise : defaultCloneExercise;
  const createVersionSnapshot =
    typeof options.createVersionSnapshot === "function" ? options.createVersionSnapshot : (exercise) => cloneExercise(exercise);
  const appendVersion =
    typeof options.appendVersion === "function" ? options.appendVersion : (exercise) => [createVersionSnapshot(exercise)];
  const normalizeVersions =
    typeof options.normalizeVersions === "function" ? options.normalizeVersions : (versions = []) => (Array.isArray(versions) ? versions : []);
  const getExercises = typeof options.getExercises === "function" ? options.getExercises : () => [];
  const setExercises = typeof options.setExercises === "function" ? options.setExercises : defaultNoop;
  const writeExercises = typeof options.writeExercises === "function" ? options.writeExercises : defaultWriteExercises;
  const getFolders = typeof options.getFolders === "function" ? options.getFolders : () => [];
  const setFolders = typeof options.setFolders === "function" ? options.setFolders : defaultNoop;
  const writeFolders = typeof options.writeFolders === "function" ? options.writeFolders : defaultWriteFolders;
  const getExerciseById = typeof options.getExerciseById === "function" ? options.getExerciseById : () => null;
  const getFolderById = typeof options.getFolderById === "function" ? options.getFolderById : () => null;
  const getUniqueFolderName =
    typeof options.getUniqueFolderName === "function" ? options.getUniqueFolderName : (name = "Untitled Folder") => name;
  const getEditFields = typeof options.getEditFields === "function" ? options.getEditFields : () => ({});
  const syncSelectedBlockFields =
    typeof options.syncSelectedBlockFields === "function" ? options.syncSelectedBlockFields : defaultNoop;
  const getSelectedBlock = typeof options.getSelectedBlock === "function" ? options.getSelectedBlock : () => null;
  const buildExerciseFromBlock = typeof options.buildExerciseFromBlock === "function" ? options.buildExerciseFromBlock : () => null;
  const getUiState = typeof options.getUiState === "function" ? options.getUiState : defaultGetUiState;
  const setUiState = typeof options.setUiState === "function" ? options.setUiState : defaultNoop;
  let savingWarmUpTemplate = false;

  function completeWrite(result, apply) {
    if (!result?.then) return apply(result);
    return result.then(saved => {
      const outcome = apply(saved);
      if (saved.saved) showToast(saved.centrallySaved
        ? saved.cached ? "Saved centrally and available offline." : "Saved centrally. Offline copy unavailable."
        : "Saved on this device. Waiting for central sync.", saved.centrallySaved ? "success" : "warning");
      else if (saved.reason) showToast(saved.reason, "warning");
      return outcome;
    }).catch(() => { showToast("Saving failed. Keep this page open.", "error"); return false; });
  }

  function rerenderWorkspace() {
    renderWorkspace({ preserveDateStripScroll: true });
  }

  function getUniqueTitle(baseTitle = "Untitled Exercise", excludeExerciseId = "") {
    const cleanBaseTitle = String(baseTitle || "Untitled Exercise").trim() || "Untitled Exercise";
    const existingTitles = new Set(
      getExercises()
        .filter((exercise) => exercise.id !== excludeExerciseId && !isWarmUpLibraryExercise(exercise))
        .map((exercise) => normalizeTitle(exercise.title))
        .filter(Boolean)
    );
    let candidate = cleanBaseTitle;
    let suffix = 2;
    while (existingTitles.has(normalizeTitle(candidate))) {
      candidate = `${cleanBaseTitle} ${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  function findExerciseIndexByTitle(title = "", options = {}) {
    const normalizedTitle = normalizeTitle(title);
    if (!normalizedTitle) {
      return -1;
    }
    const includeArchived = options.includeArchived ?? false;
    return getExercises().findIndex(
      (item) => !isWarmUpLibraryExercise(item)
        && (includeArchived || !isExerciseArchived(item)) && normalizeTitle(item.title) === normalizedTitle
    );
  }

  function commitExercise(exercise, mode = "new", existingExerciseId = "") {
    if (!exercise || isWarmUpLibraryExercise(exercise)) {
      return false;
    }
    const library = getExercises().map(cloneExercise);
    if (mode === "replace" && existingExerciseId && library.some(
      (item) => item.id === existingExerciseId && isWarmUpLibraryExercise(item)
    )) return false;
    const now = getNow();
    const currentUserId = getUserId();
    const replaceIndex =
      mode === "replace"
        ? library.findIndex((item) =>
            !isWarmUpLibraryExercise(item) && (existingExerciseId
              ? item.id === existingExerciseId
              : normalizeTitle(item.title) === normalizeTitle(exercise.title))
          )
        : -1;
    let toastMessage = `Saved to library: "${exercise.title || "Untitled Exercise"}".`;
    if (replaceIndex >= 0) {
      const existingExercise = library[replaceIndex];
      exercise.id = library[replaceIndex].id;
      library[replaceIndex] = cloneExercise({
        ...exercise,
        createdAt: existingExercise.createdAt || exercise.createdAt || now,
        createdBy: existingExercise.createdBy || exercise.createdBy || currentUserId,
        updatedAt: now,
        updatedBy: currentUserId,
        archivedAt: "",
        archivedBy: "",
        source: existingExercise.source || exercise.source || "session",
        versions: appendVersion(existingExercise, "Replaced from session"),
      });
      toastMessage = `Updated in library: "${exercise.title || "Untitled Exercise"}".`;
    } else {
      const nextExerciseTitle =
        mode === "duplicate" ? getUniqueTitle(`${exercise.title || "Untitled Exercise"} Copy`, existingExerciseId) : exercise.title;
      library.unshift(
        cloneExercise({
          ...exercise,
          title: nextExerciseTitle,
          createdAt: exercise.createdAt || now,
          createdBy: exercise.createdBy || currentUserId,
          updatedAt: now,
          updatedBy: currentUserId,
          archivedAt: "",
          archivedBy: "",
          source: exercise.source || "session",
          versions:
            mode === "duplicate"
              ? [createVersionSnapshot(exercise, "Duplicated from session")]
              : normalizeVersions(exercise.versions),
        })
      );
      if (mode === "duplicate") {
        toastMessage = `Duplicated and saved: "${nextExerciseTitle || "Untitled Exercise"}".`;
      }
    }
    return completeWrite(writeExercises(library), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The library could not be saved. Nothing was overwritten.", "error");
      return false;
    }
    setExercises(writeResult.exercises);
    setUiState({
      phaseFilters: normalizeMultiValue(exercise.phase),
      subPhaseFilters: normalizeMultiValue(exercise.subPhase),
      searchQuery: "",
      open: true,
      editExerciseId: "",
      filterOpen: "",
      pendingSave: null,
    });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved ? toastMessage : `${toastMessage} Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    return true;
    });
  }

  function queueSaveConflict(exercise, existingExercise) {
    setUiState({
      pendingSave: {
        exercise: cloneExercise(exercise),
        existingExerciseId: existingExercise.id,
        existingTitle: existingExercise.title || exercise.title || "Untitled Exercise",
      },
      open: false,
    });
    rerenderWorkspace();
  }

  function resolveSaveConflict(action) {
    const pendingSave = getUiState().pendingSave;
    if (!pendingSave) {
      return;
    }
    const { exercise, existingExerciseId } = pendingSave;
    if (action === "replace" || action === "duplicate") {
      commitExercise(cloneExercise(exercise), action, existingExerciseId);
      return;
    }
    setUiState({ pendingSave: null });
    rerenderWorkspace();
  }

  function saveSelectedExercise() {
    if (!canEdit()) {
      return;
    }
    syncSelectedBlockFields();
    const block = getSelectedBlock();
    if (!block || isWarmUpBlock(block)) {
      return;
    }
    const exercise = buildExerciseFromBlock(block);
    const existingIndex = findExerciseIndexByTitle(exercise.title);
    if (existingIndex >= 0) {
      queueSaveConflict(exercise, getExercises()[existingIndex]);
      return;
    }
    commitExercise(exercise, "new");
  }

  async function saveSelectedWarmUpTemplate() {
    if (!canManageWarmUp() || savingWarmUpTemplate || !isWarmUpBlock(getSelectedBlock())) return false;
    syncSelectedBlockFields();
    const block = getSelectedBlock();
    if (!isWarmUpBlock(block)) return false;

    const { title, minutes, ...details } = Object.fromEntries(warmUpTemplateFields.map((field) =>
      [field, field === "minutes" ? Number(block.minutes ?? 0) : String(block[field] ?? "").trim()]));
    if (title.length > warmUpTemplateLimits.title ||
        Object.values(details).some((value) => value.length > warmUpTemplateLimits.text)) {
      showToast(`Use up to ${warmUpTemplateLimits.title} characters for the title and ${warmUpTemplateLimits.text} per planning field.`, "warning");
      return false;
    }
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > warmUpTemplateLimits.minutes) {
      showToast(`Enter whole minutes from 0 to ${warmUpTemplateLimits.minutes}.`, "warning");
      return false;
    }

    const now = getNow();
    const userId = getUserId();
    const template = cloneExercise({
      id: createStableId("exercise"),
      exerciseKind: warmUpExerciseKind,
      title: title || newWarmUpTitle,
      minutes,
      ...details,
      createdAt: now,
      createdBy: userId,
      updatedAt: now,
      updatedBy: userId,
    });
    savingWarmUpTemplate = true;
    try {
      const write = writeExercises([template, ...getExercises()], { warmUpTemplate: true });
      return await completeWrite(write, (result) => {
        if (!result.saved) {
          showToast(result.reason || result.error?.message || "The warm-up template could not be saved.", "error");
          return false;
        }
        setExercises(result.exercises);
        if (getUiState().isWarmUpLibrary) renderResults();
        if (!write?.then) showToast(`Saved to Warm Up Library: “${template.title}”.`, "success");
        return true;
      });
    } catch {
      showToast("Saving failed. Keep this page open.", "error");
      return false;
    } finally {
      savingWarmUpTemplate = false;
    }
  }

  const {
    startFolderEdit, cancelFolderEdit, createFolderFromForm, updateFolderFromForm, archiveFolder,
    restoreFolder, addExerciseToFolder, removeExerciseFromFolder,
  } = createExerciseLibraryFolderActions({
    canEdit, confirmAction, showToast, getNow, getUserId, createStableId, createFolder,
    normalizeFolderVisibility, normalizeFolderExerciseIds, isFolderArchived, isExerciseArchived,
    normalizeTitle, getFolders, setFolders, writeFolders, getExerciseById, getFolderById,
    getUniqueFolderName, getUiState, setUiState, completeWrite, rerenderWorkspace,
  });
  const {
    getExerciseEditSnapshot, getExerciseComparableSnapshot, hasExerciseEditChanges, duplicateExercise,
    updateExerciseFromEdit, saveExerciseEditAsCopy,
  } = createExerciseLibraryEditActions({
    canEdit, showToast, renderResults, getNow, getUserId, createStableId, isExerciseArchived,
    normalizeTitle, formatMultiValue, normalizeTags, clamp, cloneExercise, createVersionSnapshot,
    appendVersion, getExercises, setExercises, writeExercises, getExerciseById, getEditFields,
    setUiState, completeWrite, rerenderWorkspace, getUniqueTitle,
  });
  const { archiveExercise, restoreExercise } = createExerciseLibraryArchiveActions({
    canEdit, confirmAction, showToast, getNow, getUserId, isExerciseArchived, getExercises,
    setExercises, writeExercises, completeWrite, rerenderWorkspace,
  });

  return Object.freeze({
    addExerciseToFolder,
    archiveExercise,
    archiveFolder,
    cancelFolderEdit,
    commitExercise,
    createFolderFromForm,
    duplicateExercise,
    findExerciseIndexByTitle,
    getExerciseComparableSnapshot,
    getExerciseEditSnapshot,
    getUniqueTitle,
    hasExerciseEditChanges,
    removeExerciseFromFolder,
    resolveSaveConflict,
    restoreExercise,
    restoreFolder,
    saveExerciseEditAsCopy,
    saveSelectedExercise,
    saveSelectedWarmUpTemplate,
    queueSaveConflict,
    startFolderEdit,
    updateExerciseFromEdit,
    updateFolderFromForm,
  });
}
