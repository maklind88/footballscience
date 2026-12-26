import { isSpecializedLibraryExercise } from "./exercise-library-state.mjs";
import { getLibraryEditDrawing } from "./exercise-library-edit-draft.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createExerciseLibraryStorageController } from "./exercise-library-storage-controller.mjs";
import { createExerciseLibraryFilters } from "./exercise-library-filters.mjs";

function defaultNoop() {}

export function createExerciseLibraryRuntimeController(options = {}) {
  const stateAdapter = options.stateAdapter;
  const selectors = options.selectors;
  const getActions = typeof options.getActions === "function" ? options.getActions : () => null;
  const getRenderer = typeof options.getRenderer === "function" ? options.getRenderer : () => null;
  const getUi = typeof options.getUi === "function" ? options.getUi : () => ({});
  const getUiState = typeof options.getUiState === "function" ? options.getUiState : () => ({});
  const setUiState = typeof options.setUiState === "function" ? options.setUiState : defaultNoop;
  const getExerciseLibrary = typeof options.getExerciseLibrary === "function" ? options.getExerciseLibrary : () => null;
  const setExerciseLibrary = typeof options.setExerciseLibrary === "function" ? options.setExerciseLibrary : defaultNoop;
  const getExerciseFolders = typeof options.getExerciseFolders === "function" ? options.getExerciseFolders : () => null;
  const setExerciseFolders = typeof options.setExerciseFolders === "function" ? options.setExerciseFolders : defaultNoop;
  const win = options.win || globalThis;
  const logEvent = typeof options.logEvent === "function" ? options.logEvent : defaultNoop;
  const saveDataSafetySnapshot =
    typeof options.saveDataSafetySnapshot === "function" ? options.saveDataSafetySnapshot : null;
  const openDataSafetyDatabase =
    typeof options.openDataSafetyDatabase === "function" ? options.openDataSafetyDatabase : null;
  const renderWorkspace = typeof options.renderWorkspace === "function" ? options.renderWorkspace : defaultNoop;
  const showToast = typeof options.showToast === "function" ? options.showToast : defaultNoop;
  const getActiveWorkspaceId = typeof options.getActiveWorkspaceId === "function" ? options.getActiveWorkspaceId : () => "";
  const getLibraryUserId = typeof options.getLibraryUserId === "function" ? options.getLibraryUserId : () => "";
  const getSelectedBlock = typeof options.getSelectedBlock === "function" ? options.getSelectedBlock : () => null;
  const updateSelectedBlockField =
    typeof options.updateSelectedBlockField === "function" ? options.updateSelectedBlockField : defaultNoop;
  const getReviewNotes = typeof options.getReviewNotes === "function" ? options.getReviewNotes : () => [];
  const canEdit = typeof options.canEdit === "function" ? options.canEdit : () => false;
  const canManageWarmUp = typeof options.canManageWarmUp === "function" ? options.canManageWarmUp : canEdit;
  const isWarmUpBlock = typeof options.isWarmUpBlock === "function" ? options.isWarmUpBlock : () => false;
  const periodizationOptionLibrary = options.periodizationOptionLibrary || {};
  const sessionPlannerMultiSelectFields = options.sessionPlannerMultiSelectFields || new Set();
  const setMultiSelectOpenField =
    typeof options.setMultiSelectOpenField === "function" ? options.setMultiSelectOpenField : defaultNoop;
  const observedLibraryValues = new Map();
  let retainedLibraryEdit = null;

  function actions() {
    return getActions() || {};
  }

  function renderer() {
    return getRenderer() || {};
  }

  function state() {
    return {
      archiveView: "active",
      editExerciseId: "",
      filterOpen: "",
      isWarmUpLibrary: false,
      phaseFilter: "all",
      phaseFilters: [],
      searchQuery: "",
      selectedFolderId: "all",
      sortMode: "updated",
      subPhaseFilter: "all",
      subPhaseFilters: [],
      viewExerciseId: "",
      ...getUiState(),
    };
  }

  function getSessionPlannerLibraryExerciseById(exerciseId) {
    const targetId = String(exerciseId || "").trim();
    if (!targetId) return null;
    return getSessionPlannerExerciseLibrary().find((exercise) => exercise.id === targetId) || null;
  }

  function getSessionPlannerLibraryEditExercise() {
    const currentId = state().editExerciseId;
    if (!currentId) return null;
    const exercise = getSessionPlannerLibraryExerciseById(currentId);
    const retained = retainedLibraryEdit?.id === currentId ? retainedLibraryEdit : null;
    if (!exercise || isSpecializedLibraryExercise(exercise) || isSessionPlannerLibraryExerciseArchived(exercise)
      || (retained && retained.scope !== win.footballScienceCentralState?.getReadScope?.())) {
      setUiState({ editExerciseId: "" });
      return null;
    }
    return retained?.view ?? exercise;
  }

  function getSessionPlannerLibraryViewExercise() {
    const currentId = state().viewExerciseId;
    if (!currentId) return null;
    const exercise = getSessionPlannerLibraryExerciseById(currentId);
    if (!exercise || isSpecializedLibraryExercise(exercise)) {
      setUiState({ viewExerciseId: "" });
      return null;
    }
    return exercise;
  }

  function startSessionPlannerLibraryExerciseView(exerciseId) {
    const exercise = getSessionPlannerLibraryExerciseById(exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise)) return;
    setUiState({ viewExerciseId: exercise.id, editExerciseId: "", filterOpen: "" });
    renderWorkspace({ preserveDateStripScroll: true });
  }

  function closeSessionPlannerLibraryExerciseView() {
    setUiState({ viewExerciseId: "" });
    renderWorkspace({ preserveDateStripScroll: true });
  }

  function startSessionPlannerLibraryExerciseEdit(exerciseId) {
    if (!canEdit()) return;
    const exercise = getSessionPlannerLibraryExerciseById(exerciseId);
    if (!exercise || isSpecializedLibraryExercise(exercise)) return;
    if (isSessionPlannerLibraryExerciseArchived(exercise)) {
      showToast("Restore the exercise before editing it.", "warning");
      return;
    }
    const observed = observedLibraryValues.get(storageKeys.exercises);
    const raw = observed && JSON.parse(observed.value).find(row => row.id === exercise.id);
    retainedLibraryEdit = raw ? { id: exercise.id, scope: observed.scope, raw: structuredClone(raw), view: structuredClone(exercise) } : null;
    setUiState({ editExerciseId: exercise.id, viewExerciseId: "", filterOpen: "" });
    renderWorkspace({ preserveDateStripScroll: true });
  }

  async function cancelSessionPlannerLibraryExerciseEdit() {
    const exercise = getSessionPlannerLibraryEditExercise();
    if (
      exercise &&
      hasSessionPlannerLibraryExerciseEditChanges(exercise) &&
      !(await confirmPlatformAction({
        eyebrow: "Exercise Library",
        title: "Discard edits?",
        message: "Discard unsaved exercise edits?",
        confirmLabel: "Discard",
        tone: "warning",
        win,
      }))
    ) {
      return;
    }
    setUiState({ editExerciseId: "", viewExerciseId: "" });
    renderSessionPlannerLibraryResults();
  }

  function getSessionPlannerLibraryExerciseEditFields() {
    const workspace = getUi().sessionPlannerWorkspace;
    const dialog = workspace?.querySelector?.("[data-session-library-edit-dialog]");
    const fields = {};
    (dialog || workspace)?.querySelectorAll("[data-session-library-edit-field]").forEach((field) => {
      const key = field.dataset.sessionLibraryEditField;
      if (key) fields[key] = field.value ?? "";
    });
    return { ...fields, ...getLibraryEditDrawing(dialog) };
  }

  function hasSessionPlannerLibraryExerciseEditChanges(exercise = {}, editFields = getSessionPlannerLibraryExerciseEditFields()) {
    return actions().hasExerciseEditChanges?.(exercise, editFields);
  }

  function getRetainedLibraryEdit() {
    return retainedLibraryEdit;
  }
  const {
    storageKeys, createSessionPlannerLibraryExercise, cloneSessionPlannerLibraryExercise,
    normalizeSessionPlannerExerciseLibraryList, normalizeSessionPlannerLibraryVersions,
    createSessionPlannerLibraryVersionSnapshot, appendSessionPlannerLibraryVersion,
    isSessionPlannerLibraryExerciseArchived, getSessionPlannerLibraryExercisesByArchiveState,
    getSessionPlannerActiveExerciseLibrary, getSessionPlannerLibraryArchiveCounts,
    parseSessionPlannerExerciseLibraryPayload, readSessionPlannerExerciseLibraryFromStorage,
    createSessionPlannerExerciseLibraryBackupEnvelope, writeSessionPlannerExerciseLibraryToStorage,
    findSessionPlannerExerciseLibraryInSnapshots, queueSessionPlannerExerciseLibrarySnapshotRecovery,
    readSessionPlannerExerciseLibrary, getSessionPlannerExerciseLibrary,
    normalizeSessionPlannerLibraryFolderVisibility, normalizeSessionPlannerLibraryFolderExerciseIds,
    createSessionPlannerLibraryFolder, createSessionPlannerDefaultExerciseLibraryFolders,
    normalizeSessionPlannerExerciseLibraryFolders, isSessionPlannerLibraryFolderArchived,
    parseSessionPlannerExerciseLibraryFoldersPayload,
    readSessionPlannerExerciseLibraryFoldersFromStorage,
    createSessionPlannerExerciseLibraryFoldersBackupEnvelope,
    writeSessionPlannerExerciseLibraryFoldersToStorage, readSessionPlannerExerciseLibraryFolders,
    getSessionPlannerExerciseLibraryFolders, writeSessionPlannerExerciseLibrary,
  } = createExerciseLibraryStorageController({
    options, stateAdapter, getExerciseLibrary, setExerciseLibrary, getExerciseFolders,
    setExerciseFolders, win, logEvent, saveDataSafetySnapshot, openDataSafetyDatabase, renderWorkspace,
    showToast, getActiveWorkspaceId, observedLibraryValues, getRetainedLibraryEdit, state,
  });
  const {
    normalizeSessionPlannerMultiValue, formatSessionPlannerMultiValue,
    normalizeSessionPlannerLibraryTags, formatSessionPlannerLibraryTags,
    getSessionPlannerMultiValueSummary, getSessionPlannerMultiSelectFieldConfig,
    refreshSessionPlannerMultiSelectFields, toggleSessionPlannerMultiSelectValue,
    clearSessionPlannerMultiSelectValue, normalizeSessionPlannerLibraryFilterValues,
    getSessionPlannerLibraryFilterValues, setSessionPlannerLibraryFilterValues,
    toggleSessionPlannerLibraryFilterOpen, toggleSessionPlannerLibraryFilterValue,
    clearSessionPlannerLibraryFilter, exerciseMatchesSessionPlannerLibraryFilterValue,
    getSessionPlannerVisibleLibraryFolders, getSessionPlannerArchivedLibraryFolders,
    getSessionPlannerLibraryFolderById, getSessionPlannerLibraryFolderExerciseIdSet,
    exerciseMatchesSessionPlannerLibraryFolder, getSessionPlannerLibraryFolderCount,
    getSessionPlannerLibraryFolderName, normalizeSessionPlannerLibraryTitle,
    getUniqueSessionPlannerLibraryFolderName, selectSessionPlannerLibraryFolder,
    getSessionPlannerLibraryOptionValues, normalizeSessionPlannerLibrarySortMode,
    compareSessionPlannerLibraryExercises, getFilteredSessionPlannerExerciseLibrary,
    updateSessionPlannerLibraryFilter, updateSessionPlannerLibraryArchiveView,
    updateSessionPlannerLibrarySortMode, renderSessionPlannerLibraryResults,
    updateSessionPlannerLibrarySearch, resetSessionPlannerLibrarySearchSettings,
  } = createExerciseLibraryFilters({
    options, stateAdapter, selectors, getUi, setUiState, renderWorkspace, getLibraryUserId,
    getSelectedBlock, updateSelectedBlockField, getReviewNotes, canEdit, canManageWarmUp, isWarmUpBlock,
    periodizationOptionLibrary, sessionPlannerMultiSelectFields, setMultiSelectOpenField, renderer,
    state, getSessionPlannerLibraryExercisesByArchiveState, getSessionPlannerExerciseLibrary,
    normalizeSessionPlannerLibraryFolderExerciseIds, isSessionPlannerLibraryFolderArchived,
    getSessionPlannerExerciseLibraryFolders,
  });

  return {
    addSessionPlannerExerciseToLibraryFolder: (exerciseId, folderId) => actions().addExerciseToFolder?.(exerciseId, folderId),
    appendSessionPlannerLibraryVersion,
    archiveSessionPlannerExerciseLibraryFolder: (folderId) => actions().archiveFolder?.(folderId),
    cancelSessionPlannerExerciseLibraryFolderEdit: () => actions().cancelFolderEdit?.(),
    cancelSessionPlannerLibraryExerciseEdit,
    clearSessionPlannerLibraryFilter,
    clearSessionPlannerMultiSelectValue,
    cloneSessionPlannerLibraryExercise,
    closeSessionPlannerLibraryExerciseView,
    compareSessionPlannerLibraryExercises,
    createSessionPlannerDefaultExerciseLibraryFolders,
    createSessionPlannerExerciseLibraryBackupEnvelope,
    createSessionPlannerExerciseLibraryFoldersBackupEnvelope,
    createSessionPlannerExerciseLibraryFolderFromForm: (form) => actions().createFolderFromForm?.(form),
    createSessionPlannerLibraryExercise,
    createSessionPlannerLibraryFolder,
    createSessionPlannerLibraryVersionSnapshot,
    duplicateSessionPlannerLibraryExercise: (exerciseId) => actions().duplicateExercise?.(exerciseId),
    exerciseMatchesSessionPlannerLibraryFilterValue,
    exerciseMatchesSessionPlannerLibraryFolder,
    findSessionPlannerExerciseLibraryInSnapshots,
    formatSessionPlannerLibraryTags,
    formatSessionPlannerMultiValue,
    getFilteredSessionPlannerExerciseLibrary,
    getSessionPlannerActiveExerciseLibrary,
    getSessionPlannerArchivedLibraryFolders,
    getSessionPlannerExerciseLibrary,
    getSessionPlannerExerciseLibraryFolders,
    getSessionPlannerLibraryArchiveCounts,
    getSessionPlannerLibraryEditExercise,
    getSessionPlannerLibraryExerciseById,
    getSessionPlannerLibraryExerciseEditFields,
    getSessionPlannerLibraryExercisesByArchiveState,
    getSessionPlannerLibraryFilterValues,
    getSessionPlannerLibraryFolderById,
    getSessionPlannerLibraryFolderCount,
    getSessionPlannerLibraryFolderExerciseIdSet,
    getSessionPlannerLibraryFolderName,
    getSessionPlannerLibraryOptionValues,
    getSessionPlannerLibraryViewExercise,
    getSessionPlannerMultiSelectFieldConfig,
    getSessionPlannerMultiValueSummary,
    getSessionPlannerVisibleLibraryFolders,
    getUniqueSessionPlannerLibraryFolderName,
    hasSessionPlannerLibraryExerciseEditChanges,
    isSessionPlannerLibraryExerciseArchived,
    isSessionPlannerLibraryFolderArchived,
    normalizeSessionPlannerExerciseLibraryFolders,
    normalizeSessionPlannerExerciseLibraryList,
    normalizeSessionPlannerLibraryFilterValues,
    normalizeSessionPlannerLibraryFolderExerciseIds,
    normalizeSessionPlannerLibraryFolderVisibility,
    normalizeSessionPlannerLibrarySortMode,
    normalizeSessionPlannerLibraryTags,
    normalizeSessionPlannerLibraryTitle,
    normalizeSessionPlannerLibraryVersions,
    normalizeSessionPlannerMultiValue,
    parseSessionPlannerExerciseLibraryFoldersPayload,
    parseSessionPlannerExerciseLibraryPayload,
    queueSessionPlannerExerciseLibrarySnapshotRecovery,
    readSessionPlannerExerciseLibrary,
    readSessionPlannerExerciseLibraryFolders,
    readSessionPlannerExerciseLibraryFoldersFromStorage,
    readSessionPlannerExerciseLibraryFromStorage,
    refreshSessionPlannerMultiSelectFields,
    removeSessionPlannerExerciseFromLibraryFolder: (exerciseId, folderId = state().selectedFolderId) =>
      actions().removeExerciseFromFolder?.(exerciseId, folderId),
    renderSessionPlannerLibraryResults,
    restoreSessionPlannerExerciseLibraryFolder: (folderId) => actions().restoreFolder?.(folderId),
    saveSessionPlannerLibraryExerciseEditAsCopy: (exerciseId) => actions().saveExerciseEditAsCopy?.(exerciseId),
    saveSelectedWarmUpTemplate: () => actions().saveSelectedWarmUpTemplate?.(),
    selectSessionPlannerLibraryFolder,
    setSessionPlannerLibraryFilterValues,
    startSessionPlannerExerciseLibraryFolderEdit: (folderId) => actions().startFolderEdit?.(folderId),
    startSessionPlannerLibraryExerciseEdit,
    startSessionPlannerLibraryExerciseView,
    toggleSessionPlannerLibraryFilterOpen,
    toggleSessionPlannerLibraryFilterValue,
    toggleSessionPlannerMultiSelectValue,
    updateSessionPlannerExerciseLibraryFolderFromForm: (form) => actions().updateFolderFromForm?.(form),
    updateSessionPlannerLibraryArchiveView,
    updateSessionPlannerLibraryExerciseFromEdit: (exerciseId) => actions().updateExerciseFromEdit?.(exerciseId),
    updateSessionPlannerLibraryFilter,
    updateSessionPlannerLibrarySearch,
    resetSessionPlannerLibrarySearchSettings,
    updateSessionPlannerLibrarySortMode,
    writeSessionPlannerExerciseLibrary,
    writeSessionPlannerExerciseLibraryFoldersToStorage,
    writeSessionPlannerExerciseLibraryToStorage,
  };
}
