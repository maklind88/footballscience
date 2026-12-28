import { isPlannerFolder } from "./individual-training.mjs";
import { isSpecializedLibraryExercise } from "./exercise-library-state.mjs";

export function createExerciseLibraryFolderActions({
  canEdit, confirmAction, showToast, getNow, getUserId, createStableId, createFolder,
  normalizeFolderVisibility, normalizeFolderExerciseIds, isFolderArchived, isExerciseArchived,
  normalizeTitle, getFolders, setFolders, writeFolders, getExerciseById, getFolderById,
  getUniqueFolderName, getUiState, setUiState, completeWrite, rerenderWorkspace,
}) {
  function startFolderEdit(folderId) {
    if (!canEdit()) {
      return;
    }
    const folder = getFolderById(folderId);
    if (!folder || isFolderArchived(folder)) {
      return;
    }
    setUiState({ editingFolderId: folder.id });
    rerenderWorkspace();
  }

  function cancelFolderEdit() {
    setUiState({ editingFolderId: "" });
    rerenderWorkspace();
  }

  function createFolderFromForm(form) {
    if (!canEdit() || !form) {
      return;
    }
    const nameField = form.querySelector("[data-session-library-folder-name]");
    const visibilityField = form.querySelector("[data-session-library-folder-visibility]");
    const folderName = String(nameField?.value || "").trim().replace(/\s+/g, " ");
    if (!folderName) {
      showToast("Add a folder name first.", "warning");
      return;
    }
    const folders = getFolders();
    const folderNameExists = folders.some(
      (folder) => isPlannerFolder(folder) && !isFolderArchived(folder) && normalizeTitle(folder.name) === normalizeTitle(folderName)
    );
    if (folderNameExists) {
      showToast("A folder with that name already exists.", "warning");
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    const newFolder = createFolder({
      id: createStableId("folder"),
      name: folderName,
      visibility: normalizeFolderVisibility(visibilityField?.value),
      exerciseIds: [],
      createdAt: now,
      createdBy: currentUserId,
      updatedAt: now,
      updatedBy: currentUserId,
      source: "user",
    });
    return completeWrite(writeFolders([newFolder, ...folders]), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The folder could not be saved. No exercises were changed.", "error");
      return;
    }
    setFolders(writeResult.folders);
    setUiState({
      selectedFolderId: newFolder.id,
      editExerciseId: "",
    });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Created folder: "${newFolder.name}".`
        : `Created folder: "${newFolder.name}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  function updateFolderFromForm(form) {
    if (!canEdit() || !form) {
      return;
    }
    const folder = getFolderById(form.dataset.sessionLibraryFolderEditForm);
    if (!folder || isFolderArchived(folder)) {
      return;
    }
    const nameField = form.querySelector("[data-session-library-folder-edit-name]");
    const visibilityField = form.querySelector("[data-session-library-folder-edit-visibility]");
    const folderName = String(nameField?.value || "").trim().replace(/\s+/g, " ");
    if (!folderName) {
      showToast("Folder name cannot be empty.", "warning");
      return;
    }
    const folderNameExists = getFolders().some(
      (item) => item.id !== folder.id && isPlannerFolder(item) && !isFolderArchived(item) && normalizeTitle(item.name) === normalizeTitle(folderName)
    );
    if (folderNameExists) {
      showToast("A folder with that name already exists.", "warning");
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    const nextFolder = createFolder({
      ...folder,
      name: folderName,
      visibility: normalizeFolderVisibility(visibilityField?.value),
      updatedAt: now,
      updatedBy: currentUserId,
    });
    return completeWrite(writeFolders(getFolders().map((item) => (item.id === folder.id ? nextFolder : item))), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The folder could not be updated. Exercises were not changed.", "error");
      return;
    }
    setFolders(writeResult.folders);
    setUiState({
      selectedFolderId: nextFolder.id,
      editingFolderId: "",
    });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Updated folder: "${nextFolder.name}".`
        : `Updated folder: "${nextFolder.name}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  async function archiveFolder(folderId) {
    if (!canEdit()) {
      return;
    }
    const folder = getFolderById(folderId);
    if (!folder || isFolderArchived(folder)) {
      return;
    }
    const shouldArchive = await Promise.resolve(confirmAction({
      eyebrow: "Exercise Library",
      title: "Archive folder?",
      message: `Archive folder "${folder.name}"?\n\nExercises inside it will stay in the library and remain available from All Exercises.`,
      confirmLabel: "Archive",
      tone: "warning",
    }));
    if (!shouldArchive) {
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    return completeWrite(writeFolders(
      getFolders().map((item) =>
        item.id === folder.id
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
      showToast("The folder could not be archived. Exercises were not changed.", "error");
      return;
    }
    const uiState = getUiState();
    setFolders(writeResult.folders);
    setUiState({
      selectedFolderId: uiState.selectedFolderId === folder.id ? "all" : uiState.selectedFolderId,
      editExerciseId: "",
      editingFolderId: "",
    });
    rerenderWorkspace();
    showToast(`Archived folder: "${folder.name}". Exercises stayed saved.`);
    });
  }

  function restoreFolder(folderId) {
    if (!canEdit()) {
      return;
    }
    const folder = getFolderById(folderId);
    if (!folder || !isFolderArchived(folder)) {
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    const restoredName = getUniqueFolderName(folder.name, folder.id);
    return completeWrite(writeFolders(
      getFolders().map((item) =>
        item.id === folder.id
          ? {
              ...item,
              name: restoredName,
              archivedAt: "",
              archivedBy: "",
              updatedAt: now,
              updatedBy: currentUserId,
            }
          : item
      )
    ), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The folder could not be restored. Exercises were not changed.", "error");
      return;
    }
    setFolders(writeResult.folders);
    setUiState({
      selectedFolderId: folder.id,
      editExerciseId: "",
      editingFolderId: "",
    });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Restored folder: "${restoredName}".`
        : `Restored folder: "${restoredName}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  function addExerciseToFolder(exerciseId, folderId) {
    if (!canEdit()) {
      return;
    }
    const exercise = getExerciseById(exerciseId);
    const folder = getFolderById(folderId);
    if (!exercise || isSpecializedLibraryExercise(exercise) || !folder || isFolderArchived(folder)) {
      return;
    }
    if (isExerciseArchived(exercise)) {
      showToast("Restore the exercise before placing it in a folder.", "warning");
      return;
    }
    const existingExerciseIds = normalizeFolderExerciseIds(folder.exerciseIds);
    if (existingExerciseIds.includes(exercise.id)) {
      setUiState({ selectedFolderId: folder.id });
      rerenderWorkspace();
      showToast(`"${exercise.title || "Exercise"}" is already in "${folder.name}".`, "warning");
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    return completeWrite(writeFolders(
      getFolders().map((item) =>
        item.id === folder.id
          ? {
              ...item,
              exerciseIds: [...existingExerciseIds, exercise.id],
              updatedAt: now,
              updatedBy: currentUserId,
            }
          : item
      )
    ), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The folder could not be updated. The exercise stayed unchanged.", "error");
      return;
    }
    setFolders(writeResult.folders);
    setUiState({
      selectedFolderId: folder.id,
      editExerciseId: "",
    });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Added "${exercise.title || "Exercise"}" to "${folder.name}".`
        : `Added "${exercise.title || "Exercise"}" to "${folder.name}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  function removeExerciseFromFolder(exerciseId, folderId = getUiState().selectedFolderId) {
    if (!canEdit()) {
      return;
    }
    const exercise = getExerciseById(exerciseId);
    const folder = getFolderById(folderId);
    if (!exercise || isSpecializedLibraryExercise(exercise) || !folder || isFolderArchived(folder)) {
      return;
    }
    const existingExerciseIds = normalizeFolderExerciseIds(folder.exerciseIds);
    if (!existingExerciseIds.includes(exercise.id)) {
      showToast(`"${exercise.title || "Exercise"}" is not in "${folder.name}".`, "warning");
      return;
    }
    const now = getNow();
    const currentUserId = getUserId();
    return completeWrite(writeFolders(
      getFolders().map((item) =>
        item.id === folder.id
          ? {
              ...item,
              exerciseIds: existingExerciseIds.filter((itemExerciseId) => itemExerciseId !== exercise.id),
              updatedAt: now,
              updatedBy: currentUserId,
            }
          : item
      )
    ), (writeResult) => {
    if (!writeResult.saved) {
      showToast("The folder could not be updated. The exercise stayed in place.", "error");
      return;
    }
    setFolders(writeResult.folders);
    setUiState({ editExerciseId: "" });
    rerenderWorkspace();
    showToast(
      writeResult.backupSaved
        ? `Removed "${exercise.title || "Exercise"}" from "${folder.name}".`
        : `Removed "${exercise.title || "Exercise"}" from "${folder.name}". Backup could not be updated.`,
      writeResult.backupSaved ? "success" : "warning"
    );
    });
  }

  return {
    startFolderEdit, cancelFolderEdit, createFolderFromForm, updateFolderFromForm, archiveFolder,
    restoreFolder, addExerciseToFolder, removeExerciseFromFolder,
  };
}
