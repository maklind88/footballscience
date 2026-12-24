import { prepareLibraryViewChange } from "./library-view-changes.mjs";
import { reuseUnchangedLibraryBackup } from "./exercise-library-backup-value.mjs";
import { isSpecializedLibraryExercise } from "./exercise-library-state.mjs";

function createSafeStorageResult(kind, items, error = null) {
  const key = kind === "folders" ? "folders" : "exercises";
  return {
    saved: false,
    backupSaved: false,
    [key]: items,
    error,
  };
}

export function createExerciseLibraryStorageController({
  options, stateAdapter, getExerciseLibrary, setExerciseLibrary, getExerciseFolders,
  setExerciseFolders, win, logEvent, saveDataSafetySnapshot, openDataSafetyDatabase, renderWorkspace,
  showToast, getActiveWorkspaceId, observedLibraryValues, getRetainedLibraryEdit, state,
}) {
  const storageKeys = {
    exercises: options.exerciseLibraryStorageKey,
    exercisesBackup: options.exerciseLibraryBackupStorageKey,
    folders: options.exerciseLibraryFoldersStorageKey,
    foldersBackup: options.exerciseLibraryFoldersBackupStorageKey,
  };
  let snapshotRecoveryQueued = false;

  function canAutoRestoreLocalCopy(key) {
    // A pending legacy generation can temporarily bypass the journal. Reading
    // its fallback must not overwrite that generation or undo a deletion.
    const bridge = win.footballScienceCentralState;
    return !bridge?.isCentralKey?.(key) || bridge.getStatus?.()?.localDev === true;
  }

  function createSessionPlannerLibraryExercise(source = {}) {
    return stateAdapter.createExercise(source);
  }

  function cloneSessionPlannerLibraryExercise(exercise = {}) {
    return stateAdapter.cloneExercise(exercise);
  }

  function normalizeSessionPlannerExerciseLibraryList(sourceLibrary = []) {
    return stateAdapter.normalizeExercises(sourceLibrary);
  }

  function normalizeSessionPlannerLibraryVersions(sourceVersions = []) {
    return stateAdapter.normalizeVersions(sourceVersions);
  }

  function createSessionPlannerLibraryVersionSnapshot(exercise = {}, reason = "Updated") {
    return stateAdapter.createVersionSnapshot(exercise, reason);
  }

  function appendSessionPlannerLibraryVersion(exercise = {}, reason = "Updated") {
    return stateAdapter.appendVersion(exercise, reason);
  }

  function isSessionPlannerLibraryExerciseArchived(exercise = {}) {
    return stateAdapter.isExerciseArchived(exercise);
  }

  function getSessionPlannerLibraryExercisesByArchiveState(archiveView = state().archiveView) {
    return stateAdapter.getExercisesByArchiveState(getRegularLibraryExercises(), archiveView);
  }

  function getRegularLibraryExercises() {
    return getSessionPlannerExerciseLibrary().filter((exercise) => !isSpecializedLibraryExercise(exercise));
  }

  function getSessionPlannerActiveExerciseLibrary() {
    return getSessionPlannerLibraryExercisesByArchiveState("active");
  }

  function getSessionPlannerLibraryArchiveCounts() {
    return stateAdapter.getArchiveCounts(getRegularLibraryExercises());
  }

  function parseSessionPlannerExerciseLibraryPayload(rawLibrary) {
    return stateAdapter.parseExercisePayload(rawLibrary);
  }

  function readSessionPlannerExerciseLibraryFromStorage(storageKey) {
    try {
      const rawLibrary = win.localStorage.getItem(storageKey);
      if (rawLibrary === null) return null;
      const exercises = parseSessionPlannerExerciseLibraryPayload(rawLibrary);
      return exercises ? { storageKey, exercises } : null;
    } catch {
      return null;
    }
  }

  function createSessionPlannerExerciseLibraryBackupEnvelope(exercises = []) {
    return stateAdapter.createExerciseBackupEnvelope(exercises);
  }

  function writeSessionPlannerExerciseLibraryToStorage(exercises = [], { warmUpTemplate = false, goalkeeperTemplate = false } = {}) {
    const normalizedLibrary = normalizeSessionPlannerExerciseLibraryList(exercises);
    const bridge = win.footballScienceCentralState;
    const usesJournal = bridge?.usesLibraryStorage?.(storageKeys.exercises);
    if ((warmUpTemplate || goalkeeperTemplate) && bridge?.saveLibrary && !win.platformAuthStore?.isDevMode?.() && !usesJournal) {
      return Promise.resolve(createSafeStorageResult("exercises", normalizedLibrary,
        new Error("An earlier local library version is still pending. Review local library saves first.")));
    }
    if (usesJournal) {
      const beforeView = getExerciseLibrary() || readSessionPlannerExerciseLibrary();
      const observed = observedLibraryValues.get(storageKeys.exercises);
      if (!observed || observed.scope !== bridge.getReadScope?.()) return Promise.resolve(createSafeStorageResult("exercises", normalizedLibrary, new Error("Reload this library before editing.")));
      const retainedLibraryEdit = getRetainedLibraryEdit();
      const change = prepareLibraryViewChange(storageKeys.exercises, observed.value, beforeView, normalizedLibrary,
        retainedLibraryEdit?.scope === observed.scope && retainedLibraryEdit.id === state().editExerciseId ? retainedLibraryEdit : null);
      return bridge.saveLibrary(storageKeys.exercises, change.before, change.after).then(result => {
        if (result.saved && observed.scope === bridge.getReadScope?.()) observedLibraryValues.set(storageKeys.exercises, { scope: observed.scope, value: result.value });
        return {
          ...result, backupSaved: Boolean(result.centrallySaved || result.locallySaved),
          exercises: result.saved ? normalizeSessionPlannerExerciseLibraryList(JSON.parse(result.value)) : normalizedLibrary,
          error: result.saved ? null : new Error(result.reason),
        };
      });
    }
    try {
      win.localStorage.setItem(storageKeys.exercises, JSON.stringify(normalizedLibrary));
    } catch (error) {
      logEvent(error?.message || "Exercise library could not be saved centrally.");
      return createSafeStorageResult("exercises", normalizedLibrary, error);
    }
    let backupSaved = true;
    try {
      win.localStorage.setItem(
        storageKeys.exercisesBackup,
        reuseUnchangedLibraryBackup(
          win.localStorage.getItem(storageKeys.exercisesBackup),
          createSessionPlannerExerciseLibraryBackupEnvelope(normalizedLibrary), "exercises"
        )
      );
    } catch (error) {
      backupSaved = false;
      logEvent(error?.message || "Exercise library backup could not be saved centrally.");
    }
    saveDataSafetySnapshot?.("exercise-library-save");
    return { saved: true, backupSaved, exercises: normalizedLibrary, error: null };
  }

  async function findSessionPlannerExerciseLibraryInSnapshots() {
    if (!openDataSafetyDatabase || !options.dataSafetySnapshotStoreName) return null;
    const expectedScope = win.footballScienceCentralState?.getReadScope?.() || "";
    try {
      const database = await openDataSafetyDatabase();
      const snapshots = await new Promise((resolve, reject) => {
        const transaction = database.transaction(options.dataSafetySnapshotStoreName, "readonly");
        const request = transaction.objectStore(options.dataSafetySnapshotStoreName).getAll();
        request.onsuccess = () => resolve(Array.from(request.result || []));
        request.onerror = () => reject(request.error);
      });
      const orderedSnapshots = snapshots.sort((a, b) =>
        String(b?.createdAt || b?.id || "").localeCompare(String(a?.createdAt || a?.id || ""))
      );
      for (const snapshot of orderedSnapshots) {
        if (expectedScope && (win.footballScienceCentralState?.getReadScope?.() !== expectedScope || snapshot.saveContext?.scope !== expectedScope)) continue;
        const storage = snapshot?.storage && typeof snapshot.storage === "object" ? snapshot.storage : {};
        const candidates = [storage[storageKeys.exercises], storage[storageKeys.exercisesBackup]];
        for (const rawLibrary of candidates) {
          const exercises = parseSessionPlannerExerciseLibraryPayload(rawLibrary);
          if (exercises) return exercises;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function queueSessionPlannerExerciseLibrarySnapshotRecovery() {
    if (snapshotRecoveryQueued || !canAutoRestoreLocalCopy(storageKeys.exercises)) return;
    snapshotRecoveryQueued = true;
    findSessionPlannerExerciseLibraryInSnapshots().then((recoveredExercises) => {
      snapshotRecoveryQueued = false;
      if (!recoveredExercises || !canAutoRestoreLocalCopy(storageKeys.exercises) ||
          readSessionPlannerExerciseLibraryFromStorage(storageKeys.exercises)) return;
      const writeResult = writeSessionPlannerExerciseLibraryToStorage(recoveredExercises);
      if (!writeResult.saved) return;
      setExerciseLibrary(writeResult.exercises);
      if (getActiveWorkspaceId() === "session-planner") {
        renderWorkspace({ preserveDateStripScroll: true });
        showToast("Exercise Library restored from local backup.");
      }
    });
  }

  function readSessionPlannerExerciseLibrary() {
    const bridge = win.footballScienceCentralState;
    if (bridge?.usesLibraryStorage?.(storageKeys.exercises)) {
      const value = bridge.getCachedValue?.(storageKeys.exercises);
      if (typeof value === "string") observedLibraryValues.set(storageKeys.exercises, { scope: bridge.getReadScope?.(), value });
      try { return normalizeSessionPlannerExerciseLibraryList(typeof value === "string" ? JSON.parse(value) : []); }
      catch { return []; }
    }
    const mainLibrary = readSessionPlannerExerciseLibraryFromStorage(storageKeys.exercises);
    if (mainLibrary) return mainLibrary.exercises;
    const backupLibrary = readSessionPlannerExerciseLibraryFromStorage(storageKeys.exercisesBackup);
    if (backupLibrary) {
      if (canAutoRestoreLocalCopy(storageKeys.exercises)) writeSessionPlannerExerciseLibraryToStorage(backupLibrary.exercises);
      return backupLibrary.exercises;
    }
    queueSessionPlannerExerciseLibrarySnapshotRecovery();
    return normalizeSessionPlannerExerciseLibraryList(options.defaultExerciseLibrary || []);
  }

  function getSessionPlannerExerciseLibrary() {
    const currentLibrary = getExerciseLibrary();
    if (Array.isArray(currentLibrary)) return currentLibrary;
    const nextLibrary = readSessionPlannerExerciseLibrary();
    setExerciseLibrary(nextLibrary);
    return nextLibrary;
  }

  function normalizeSessionPlannerLibraryFolderVisibility(value) {
    return stateAdapter.normalizeFolderVisibility(value);
  }

  function normalizeSessionPlannerLibraryFolderExerciseIds(sourceIds = []) {
    return stateAdapter.normalizeFolderExerciseIds(sourceIds);
  }

  function createSessionPlannerLibraryFolder(source = {}) {
    return stateAdapter.createFolder(source);
  }

  function createSessionPlannerDefaultExerciseLibraryFolders() {
    return stateAdapter.createDefaultFolders();
  }

  function normalizeSessionPlannerExerciseLibraryFolders(sourceFolders = []) {
    return stateAdapter.normalizeFolders(sourceFolders);
  }

  function isSessionPlannerLibraryFolderArchived(folder = {}) {
    return stateAdapter.isFolderArchived(folder);
  }

  function parseSessionPlannerExerciseLibraryFoldersPayload(rawFolders) {
    return stateAdapter.parseFoldersPayload(rawFolders);
  }

  function readSessionPlannerExerciseLibraryFoldersFromStorage(storageKey) {
    try {
      const rawFolders = win.localStorage.getItem(storageKey);
      if (rawFolders === null) return null;
      const folders = parseSessionPlannerExerciseLibraryFoldersPayload(rawFolders);
      return folders ? { storageKey, folders } : null;
    } catch {
      return null;
    }
  }

  function createSessionPlannerExerciseLibraryFoldersBackupEnvelope(folders = []) {
    return stateAdapter.createFoldersBackupEnvelope(folders);
  }

  function writeSessionPlannerExerciseLibraryFoldersToStorage(folders = []) {
    const normalizedFolders = normalizeSessionPlannerExerciseLibraryFolders(folders);
    const bridge = win.footballScienceCentralState;
    if (bridge?.usesLibraryStorage?.(storageKeys.folders)) {
      const beforeView = getExerciseFolders() || readSessionPlannerExerciseLibraryFolders();
      const observed = observedLibraryValues.get(storageKeys.folders);
      if (!observed || observed.scope !== bridge.getReadScope?.()) return Promise.resolve(createSafeStorageResult("folders", normalizedFolders, new Error("Reload this library before editing.")));
      const change = prepareLibraryViewChange(storageKeys.folders, observed.value, beforeView, normalizedFolders);
      return bridge.saveLibrary(storageKeys.folders, change.before, change.after).then(result => {
        if (result.saved && observed.scope === bridge.getReadScope?.()) observedLibraryValues.set(storageKeys.folders, { scope: observed.scope, value: result.value });
        return {
          ...result, backupSaved: Boolean(result.centrallySaved || result.locallySaved),
          folders: result.saved ? normalizeSessionPlannerExerciseLibraryFolders(JSON.parse(result.value)) : normalizedFolders,
          error: result.saved ? null : new Error(result.reason),
        };
      });
    }
    try {
      win.localStorage.setItem(storageKeys.folders, JSON.stringify(normalizedFolders));
    } catch (error) {
      logEvent(error?.message || "Exercise library folders could not be saved centrally.");
      return createSafeStorageResult("folders", normalizedFolders, error);
    }
    let backupSaved = true;
    try {
      win.localStorage.setItem(
        storageKeys.foldersBackup,
        reuseUnchangedLibraryBackup(
          win.localStorage.getItem(storageKeys.foldersBackup),
          createSessionPlannerExerciseLibraryFoldersBackupEnvelope(normalizedFolders), "folders"
        )
      );
    } catch (error) {
      backupSaved = false;
      logEvent(error?.message || "Exercise library folders backup could not be saved centrally.");
    }
    saveDataSafetySnapshot?.("exercise-library-folders-save");
    return { saved: true, backupSaved, folders: normalizedFolders, error: null };
  }

  function readSessionPlannerExerciseLibraryFolders() {
    const bridge = win.footballScienceCentralState;
    if (bridge?.usesLibraryStorage?.(storageKeys.folders)) {
      const value = bridge.getCachedValue?.(storageKeys.folders);
      if (typeof value === "string") observedLibraryValues.set(storageKeys.folders, { scope: bridge.getReadScope?.(), value });
      try { return normalizeSessionPlannerExerciseLibraryFolders(typeof value === "string" ? JSON.parse(value) : []); }
      catch { return []; }
    }
    const mainFolders = readSessionPlannerExerciseLibraryFoldersFromStorage(storageKeys.folders);
    if (mainFolders) return mainFolders.folders;
    const backupFolders = readSessionPlannerExerciseLibraryFoldersFromStorage(storageKeys.foldersBackup);
    if (backupFolders) {
      if (canAutoRestoreLocalCopy(storageKeys.folders)) writeSessionPlannerExerciseLibraryFoldersToStorage(backupFolders.folders);
      return backupFolders.folders;
    }
    return normalizeSessionPlannerExerciseLibraryFolders(createSessionPlannerDefaultExerciseLibraryFolders());
  }

  function getSessionPlannerExerciseLibraryFolders() {
    const currentFolders = getExerciseFolders();
    if (Array.isArray(currentFolders)) return currentFolders;
    const nextFolders = readSessionPlannerExerciseLibraryFolders();
    setExerciseFolders(nextFolders);
    return nextFolders;
  }

  function writeSessionPlannerExerciseLibrary() {
    const currentLibrary = getExerciseLibrary();
    if (!Array.isArray(currentLibrary)) return false;
    const result = writeSessionPlannerExerciseLibraryToStorage(currentLibrary);
    if (result?.then) return result.then(saved => { if (saved.saved) setExerciseLibrary(saved.exercises); return saved.saved; });
    if (result.saved) setExerciseLibrary(result.exercises);
    return result.saved;
  }

  return {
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
  };
}
