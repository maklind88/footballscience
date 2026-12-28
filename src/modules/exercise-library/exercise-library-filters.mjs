import { isPlannerFolder } from "./individual-training.mjs";
import { isWarmUpLibraryExercise, normalizeExerciseLibraryTitle as normalizeSessionPlannerLibraryTitle } from "./exercise-library-state.mjs";

export function createExerciseLibraryFilters({
  options, stateAdapter, selectors, getUi, setUiState, renderWorkspace, getLibraryUserId,
  getSelectedBlock, updateSelectedBlockField, getReviewNotes, canEdit, canManageWarmUp, isWarmUpBlock,
  periodizationOptionLibrary, sessionPlannerMultiSelectFields, setMultiSelectOpenField, renderer,
  state, getSessionPlannerLibraryExercisesByArchiveState, getSessionPlannerExerciseLibrary,
  normalizeSessionPlannerLibraryFolderExerciseIds, isSessionPlannerLibraryFolderArchived,
  getSessionPlannerExerciseLibraryFolders,
}) {
  function normalizeSessionPlannerMultiValue(value) {
    return selectors.normalizeMultiValue(value);
  }

  function formatSessionPlannerMultiValue(value) {
    return selectors.formatMultiValue(value);
  }

  function normalizeSessionPlannerLibraryTags(value) {
    return stateAdapter.normalizeTags(value);
  }

  function formatSessionPlannerLibraryTags(value) {
    return normalizeSessionPlannerLibraryTags(value).join(", ");
  }

  function getSessionPlannerMultiValueSummary(value, fallback) {
    return selectors.getMultiValueSummary(value, fallback);
  }

  function getSessionPlannerMultiSelectFieldConfig(field) {
    const configs = {
      phase: { label: "Phase", listOptions: periodizationOptionLibrary.matchPhases },
      subPhase: { label: "Sub Phase", listOptions: periodizationOptionLibrary.subPhases },
    };
    return configs[field] ?? null;
  }

  function refreshSessionPlannerMultiSelectFields(fields = []) {
    const block = getSelectedBlock();
    const fieldList = Array.from(new Set((Array.isArray(fields) ? fields : [fields]).filter(Boolean)));
    if (!block || !fieldList.length) return;
    let refreshedAnyField = false;
    fieldList.forEach((field) => {
      const config = getSessionPlannerMultiSelectFieldConfig(field);
      const fieldElement = getUi().sessionPlannerWorkspace?.querySelector(`[data-session-multiselect="${field}"]`);
      if (!config || !fieldElement) return;
      fieldElement.outerHTML = options.sessionPlannerRenderer.renderMultiSelectField(block, field, config.label, {
        editable: isWarmUpBlock(block) ? canManageWarmUp() : canEdit(),
        long: false,
        listOptions: config.listOptions,
      });
      refreshedAnyField = true;
    });
    if (!refreshedAnyField) renderWorkspace({ preserveDateStripScroll: true });
  }

  function toggleSessionPlannerMultiSelectValue(field, value) {
    if (!sessionPlannerMultiSelectFields.has(field) || !value) return;
    const block = getSelectedBlock();
    if (!block) return;
    const values = normalizeSessionPlannerMultiValue(block[field]);
    const nextValues = values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
    updateSelectedBlockField(field, nextValues.join(", "));
    setMultiSelectOpenField(field);
    refreshSessionPlannerMultiSelectFields([field]);
  }

  function clearSessionPlannerMultiSelectValue(field) {
    if (!sessionPlannerMultiSelectFields.has(field)) return;
    updateSelectedBlockField(field, "");
    setMultiSelectOpenField(field);
    refreshSessionPlannerMultiSelectFields([field]);
  }

  function normalizeSessionPlannerLibraryFilterValues(value) {
    return selectors.normalizeFilterValues(value);
  }

  function getSessionPlannerLibraryFilterValues(filterKey) {
    const current = state();
    if (filterKey === "phase") {
      return normalizeSessionPlannerLibraryFilterValues(
        current.phaseFilters.length ? current.phaseFilters : current.phaseFilter
      );
    }
    if (filterKey === "subPhase") {
      return normalizeSessionPlannerLibraryFilterValues(
        current.subPhaseFilters.length ? current.subPhaseFilters : current.subPhaseFilter
      );
    }
    return [];
  }

  function setSessionPlannerLibraryFilterValues(filterKey, values = []) {
    const normalizedValues = normalizeSessionPlannerLibraryFilterValues(values);
    if (filterKey === "phase") {
      setUiState({ phaseFilters: normalizedValues, phaseFilter: normalizedValues[0] || "all" });
    }
    if (filterKey === "subPhase") {
      setUiState({ subPhaseFilters: normalizedValues, subPhaseFilter: normalizedValues[0] || "all" });
    }
  }

  function renderLibraryFilterChange(filterKey, optionValue) {
    const workspace = getUi()?.sessionPlannerWorkspace;
    const modalSelector = "[data-session-library-overlay] > .session-library-modal";
    const triggerSelector = `[data-session-library-filter-toggle="${filterKey}"]`;
    const modal = workspace?.querySelector?.(modalSelector);
    const menuSelector = `#session-library-filter-${filterKey}-options`;
    const modalScroll = modal?.scrollTop ?? 0;
    const menuScroll = modal?.querySelector(menuSelector)?.scrollTop ?? 0;

    renderWorkspace({ preserveDateStripScroll: true });

    const nextModal = workspace?.querySelector?.(modalSelector);
    if (!nextModal) return;
    nextModal.scrollTop = modalScroll;
    const nextMenu = nextModal.querySelector(menuSelector);
    if (nextMenu) nextMenu.scrollTop = menuScroll;
    const options = Array.from(nextMenu?.querySelectorAll("[data-session-library-filter-value]") ?? []);
    const option = options.find((button) => button.dataset.sessionLibraryFilterValue === optionValue);
    (option ?? nextModal.querySelector(triggerSelector))?.focus({ preventScroll: true });
  }

  function toggleSessionPlannerLibraryFilterOpen(filterKey) {
    setUiState({ filterOpen: state().filterOpen === filterKey ? "" : filterKey });
    renderLibraryFilterChange(filterKey);
  }

  function toggleSessionPlannerLibraryFilterValue(filterKey, value) {
    const cleanValue = String(value || "").trim();
    if (!cleanValue) return;
    const currentValues = getSessionPlannerLibraryFilterValues(filterKey);
    const nextValues = currentValues.includes(cleanValue)
      ? currentValues.filter((item) => item !== cleanValue)
      : [...currentValues, cleanValue];
    setSessionPlannerLibraryFilterValues(filterKey, nextValues);
    setUiState({ filterOpen: filterKey, editExerciseId: "" });
    renderLibraryFilterChange(filterKey, cleanValue);
  }

  function clearSessionPlannerLibraryFilter(filterKey) {
    setSessionPlannerLibraryFilterValues(filterKey, []);
    setUiState({ filterOpen: filterKey, editExerciseId: "" });
    renderLibraryFilterChange(filterKey);
  }

  function exerciseMatchesSessionPlannerLibraryFilterValue(exerciseValue, selectedValues = []) {
    return selectors.exerciseMatchesFilterValue(exerciseValue, selectedValues);
  }

  function getSessionPlannerVisibleLibraryFolders() {
    return getSessionPlannerExerciseLibraryFolders()
      .filter((folder) => isPlannerFolder(folder) && !isSessionPlannerLibraryFolderArchived(folder))
      .sort((a, b) => a.visibility.localeCompare(b.visibility) || a.name.localeCompare(b.name));
  }

  function getSessionPlannerArchivedLibraryFolders() {
    return getSessionPlannerExerciseLibraryFolders()
      .filter((folder) => isPlannerFolder(folder) && isSessionPlannerLibraryFolderArchived(folder))
      .sort((a, b) => String(b.archivedAt || "").localeCompare(String(a.archivedAt || "")) || a.name.localeCompare(b.name));
  }

  function getSessionPlannerLibraryFolderById(folderId) {
    const targetId = String(folderId || "").trim();
    if (!targetId) return null;
    return getSessionPlannerExerciseLibraryFolders().find((folder) => folder.id === targetId && isPlannerFolder(folder)) || null;
  }

  function getSessionPlannerLibraryFolderExerciseIdSet(folderId = state().selectedFolderId) {
    const targetFolderId = String(folderId || "all");
    const currentUserId = getLibraryUserId();
    const visibleFolders = getSessionPlannerVisibleLibraryFolders();
    if (targetFolderId === "all") return null;
    if (targetFolderId === "team") {
      return new Set(
        visibleFolders
          .filter((folder) => folder.visibility === "team")
          .flatMap((folder) => normalizeSessionPlannerLibraryFolderExerciseIds(folder.exerciseIds))
      );
    }
    if (targetFolderId === "mine") {
      return new Set(
        visibleFolders
          .filter((folder) => folder.visibility === "personal" && (!folder.createdBy || folder.createdBy === currentUserId))
          .flatMap((folder) => normalizeSessionPlannerLibraryFolderExerciseIds(folder.exerciseIds))
      );
    }
    return new Set(normalizeSessionPlannerLibraryFolderExerciseIds(getSessionPlannerLibraryFolderById(targetFolderId)?.exerciseIds));
  }

  function exerciseMatchesSessionPlannerLibraryFolder(exercise = {}) {
    const folderExerciseIds = getSessionPlannerLibraryFolderExerciseIdSet();
    return !folderExerciseIds || folderExerciseIds.has(exercise.id);
  }

  function getSessionPlannerLibraryFolderCount(folderId, archiveView = state().archiveView) {
    const folderExerciseIds = getSessionPlannerLibraryFolderExerciseIdSet(folderId);
    return getSessionPlannerLibraryExercisesByArchiveState(archiveView).filter(
      (exercise) => !folderExerciseIds || folderExerciseIds.has(exercise.id)
    ).length;
  }

  function getSessionPlannerLibraryFolderName(folderId = state().selectedFolderId) {
    if (folderId === "all") return "All Exercises";
    if (folderId === "team") return "Team";
    if (folderId === "mine") return "Mine";
    return getSessionPlannerLibraryFolderById(folderId)?.name || "Folder";
  }

  function getUniqueSessionPlannerLibraryFolderName(baseName = "Untitled Folder", excludeFolderId = "") {
    const cleanBaseName = String(baseName || "Untitled Folder").trim().replace(/\s+/g, " ") || "Untitled Folder";
    const existingFolderNames = new Set(
      getSessionPlannerExerciseLibraryFolders()
        .filter((folder) => folder.id !== excludeFolderId && isPlannerFolder(folder) && !isSessionPlannerLibraryFolderArchived(folder))
        .map((folder) => normalizeSessionPlannerLibraryTitle(folder.name))
        .filter(Boolean)
    );
    let candidate = cleanBaseName;
    let suffix = 2;
    while (existingFolderNames.has(normalizeSessionPlannerLibraryTitle(candidate))) {
      candidate = `${cleanBaseName} ${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  function selectSessionPlannerLibraryFolder(folderId = "all") {
    const normalizedFolderId = String(folderId || "all").trim() || "all";
    const isVirtualFolder = ["all", "team", "mine"].includes(normalizedFolderId);
    const targetFolder = getSessionPlannerLibraryFolderById(normalizedFolderId);
    setUiState({
      selectedFolderId: isVirtualFolder || (targetFolder && !isSessionPlannerLibraryFolderArchived(targetFolder))
        ? normalizedFolderId
        : "all",
      editExerciseId: "",
      editingFolderId: "",
      filterOpen: "",
    });
    renderWorkspace({ preserveDateStripScroll: true });
  }

  function getSessionPlannerLibraryOptionValues(key) {
    const values = getSessionPlannerLibraryExercisesByArchiveState()
      .flatMap((exercise) => normalizeSessionPlannerMultiValue(exercise[key]))
      .filter(Boolean);
    return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
  }

  function normalizeSessionPlannerLibrarySortMode(value) {
    return selectors.normalizeSortMode(value);
  }

  function compareSessionPlannerLibraryExercises(a = {}, b = {}) {
    return selectors.compareExercises(a, b, state().sortMode);
  }

  function getFilteredSessionPlannerExerciseLibrary() {
    const current = state();
    const searchQuery = String(current.searchQuery || "").trim().toLowerCase();
    if (current.isWarmUpLibrary) {
      return getSessionPlannerExerciseLibrary().filter((exercise) =>
        isWarmUpLibraryExercise(exercise) && [exercise.title, exercise.focus, exercise.material]
          .join(" ").toLowerCase().includes(searchQuery)
      ).sort(compareSessionPlannerLibraryExercises);
    }
    const phaseFilters = getSessionPlannerLibraryFilterValues("phase");
    const subPhaseFilters = getSessionPlannerLibraryFilterValues("subPhase");
    return getSessionPlannerLibraryExercisesByArchiveState()
      .filter((exercise) => {
        const searchableText = [
          exercise.title,
          exercise.focus,
          exercise.objective,
          exercise.phase,
          exercise.subPhase,
          formatSessionPlannerLibraryTags(exercise.tags),
          getReviewNotes(exercise).map((note) => note.notes).join(" "),
        ].filter(Boolean).join(" ").toLowerCase();
        return exerciseMatchesSessionPlannerLibraryFolder(exercise)
          && exerciseMatchesSessionPlannerLibraryFilterValue(exercise.phase, phaseFilters)
          && exerciseMatchesSessionPlannerLibraryFilterValue(exercise.subPhase, subPhaseFilters)
          && (!searchQuery || searchableText.includes(searchQuery));
      })
      .sort(compareSessionPlannerLibraryExercises);
  }

  function updateSessionPlannerLibraryFilter(filterKey, value) {
    setSessionPlannerLibraryFilterValues(filterKey, normalizeSessionPlannerLibraryFilterValues(value));
    setUiState({ editExerciseId: "" });
    renderWorkspace({ preserveDateStripScroll: true });
  }

  function updateSessionPlannerLibraryArchiveView(value) {
    setUiState({ archiveView: value === "archived" ? "archived" : "active", filterOpen: "", editExerciseId: "" });
    renderWorkspace({ preserveDateStripScroll: true });
  }

  function updateSessionPlannerLibrarySortMode(value) {
    setUiState({
      sortMode: normalizeSessionPlannerLibrarySortMode(value),
      filterOpen: "",
      editExerciseId: "",
      viewExerciseId: "",
    });
    renderWorkspace({ preserveDateStripScroll: true });
  }

  function renderSessionPlannerLibraryResults() {
    renderer().renderResults?.(getUi().sessionPlannerWorkspace);
  }

  function updateSessionPlannerLibrarySearch(value) {
    setUiState({ searchQuery: String(value || ""), editExerciseId: "", viewExerciseId: "" });
    renderSessionPlannerLibraryResults();
  }

  function resetSessionPlannerLibrarySearchSettings() {
    setUiState({
      searchQuery: "",
      phaseFilters: [],
      phaseFilter: "all",
      subPhaseFilters: [],
      subPhaseFilter: "all",
      sortMode: "updated",
      filterOpen: "",
      editExerciseId: "",
      viewExerciseId: "",
    });
    renderWorkspace({ preserveDateStripScroll: true });
    getUi()?.sessionPlannerWorkspace?.querySelector?.("[data-session-library-search]")?.focus();
  }

  return {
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
  };
}
