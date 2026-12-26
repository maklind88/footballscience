import { libraryIcon } from "./exercise-library-icons.mjs";

export function createExerciseLibraryFolderRenderer({
  escapeHtml, normalizeFolderExerciseIds, canEdit, readContext,
}) {
  function renderFolderButton(folderId, label, count, options = {}) {
    const context = readContext();
    const isSelected = context.selectedFolderId === folderId;
    return `
    <button
      type="button"
      class="session-library-folder-button${isSelected ? " is-selected" : ""}${options.drop ? " is-droppable" : ""}"
      data-session-library-folder="${escapeHtml(folderId)}"
      ${options.drop ? `data-session-library-folder-drop="${escapeHtml(folderId)}"` : ""}
      aria-pressed="${isSelected ? "true" : "false"}"
    >
      <span>${libraryIcon(folderId)}${escapeHtml(label)}</span>
      <small>${count}</small>
    </button>
  `;
  }

  function renderFolderEditForm(folder) {
    return `
    <form
      class="session-library-folder-form session-library-folder-edit-form"
      data-session-library-folder-edit-form="${escapeHtml(folder.id)}"
    >
      <input
        type="text"
        value="${escapeHtml(folder.name)}"
        maxlength="80"
        data-session-library-folder-edit-name
        aria-label="Folder name"
      />
      <select data-session-library-folder-edit-visibility aria-label="Folder visibility">
        <option value="team"${folder.visibility === "team" ? " selected" : ""}>Team</option>
        <option value="personal"${folder.visibility === "personal" ? " selected" : ""}>Personal</option>
      </select>
      <div class="session-library-folder-form-actions">
        <button type="submit">Save</button>
        <button
          type="button"
          class="session-library-folder-cancel"
          data-session-library-cancel-folder-edit
        >
          Cancel
        </button>
      </div>
    </form>
  `;
  }

  function renderFolderCard(folder, options = {}) {
    const context = readContext();
    const isAdmin = canEdit();
    const currentUserId = context.getCurrentUserId();
    const isArchived = options.archived ?? context.isFolderArchived(folder);
    const count = isArchived
      ? normalizeFolderExerciseIds(folder.exerciseIds).length
      : context.getFolderCount(folder.id);
    const ownerLabel = folder.visibility === "personal"
      ? folder.createdBy && folder.createdBy !== currentUserId
        ? "Personal"
        : "Mine"
      : "Team";
    const isSelected = !isArchived && context.selectedFolderId === folder.id;
    if (isAdmin && !isArchived && context.editingFolderId === folder.id) {
      return `
      <div
        class="session-library-folder-card is-editing${isSelected ? " is-selected" : ""}"
        data-session-library-folder-drop="${escapeHtml(folder.id)}"
      >
        ${renderFolderEditForm(folder)}
      </div>
    `;
    }
    return `
    <div
      class="session-library-folder-card${isSelected ? " is-selected" : ""}${isArchived ? " is-archived" : ""}"
      ${isArchived ? "" : `data-session-library-folder-drop="${escapeHtml(folder.id)}"`}
    >
      ${
        isArchived
          ? `
<div class="session-library-folder-card-main" aria-label="${escapeHtml(folder.name)}">
<span>Archived ${escapeHtml(ownerLabel)}</span>
<strong>${escapeHtml(folder.name)}</strong>
<small>${count} saved reference${count === 1 ? "" : "s"}</small>
</div>
`
          : `
<button
type="button"
class="session-library-folder-card-main"
data-session-library-folder="${escapeHtml(folder.id)}"
aria-pressed="${isSelected ? "true" : "false"}"
>
<span>${escapeHtml(ownerLabel)}</span>
<strong>${escapeHtml(folder.name)}</strong>
<small>${count} exercise${count === 1 ? "" : "s"}</small>
</button>
`
      }
      ${
        isAdmin
          ? `
<div class="session-library-folder-card-actions">
${
isArchived
? `
                    <button
                      type="button"
                      class="session-library-folder-restore"
                      data-session-library-restore-folder="${escapeHtml(folder.id)}"
                      aria-label="Restore folder ${escapeHtml(folder.name)}"
                    >
                      Restore
                    </button>
                  `
: `
                    <button
                      type="button"
                      class="session-library-folder-edit"
                      data-session-library-edit-folder="${escapeHtml(folder.id)}"
                      aria-label="Rename folder ${escapeHtml(folder.name)}"
                    >
                      Rename
                    </button>
                    ${
                      folder.source !== "default"
                        ? `
<button
type="button"
class="session-library-folder-archive"
data-session-library-archive-folder="${escapeHtml(folder.id)}"
aria-label="Archive folder ${escapeHtml(folder.name)}"
>
Archive
</button>
`
                        : ""
                    }
                  `
}
</div>
`
          : ""
      }
    </div>
  `;
  }

  function renderArchivedFolders() {
    const context = readContext();
    const archivedFolders = context.getArchivedFolders();
    if (!canEdit() || !archivedFolders.length) {
      return "";
    }
    return `
    <details class="session-library-folder-archive-panel">
      <summary>
        <span>Archived folders</span>
        <small>${archivedFolders.length}</small>
      </summary>
      <div class="session-library-folder-list">
        ${archivedFolders.map((folder) => renderFolderCard(folder, { archived: true })).join("")}
      </div>
    </details>
  `;
  }

  function renderFolders() {
    const context = readContext();
    const isAdmin = canEdit();
    const folders = context.getVisibleFolders();
    return `
    <aside class="session-library-folder-panel" aria-label="Exercise folders">
      <h3 class="session-library-folder-head">Folders</h3>
      <div class="session-library-folder-quick">
        ${renderFolderButton("all", "All Exercises", context.getFolderCount("all"))}
        ${renderFolderButton("team", "Team", context.getFolderCount("team"))}
        ${renderFolderButton("mine", "Mine", context.getFolderCount("mine"))}
      </div>
      ${isAdmin ? `
        <details class="session-library-folder-create">
          <summary><span aria-hidden="true">+</span> New folder</summary>
          <form class="session-library-folder-form" data-session-library-folder-form>
            <input
              type="text"
              placeholder="Folder name"
              maxlength="80"
              data-session-library-folder-name
              aria-label="New folder name"
            />
            <select data-session-library-folder-visibility aria-label="Folder visibility">
              <option value="team">Team</option>
              <option value="personal">Personal</option>
            </select>
            <button type="submit">Create</button>
          </form>
        </details>
      ` : ""}
      ${folders.length ? `
        <div class="session-library-folder-list">
          ${folders.map((folder) => renderFolderCard(folder)).join("")}
        </div>
      ` : ""}
      ${renderArchivedFolders()}
    </aside>
  `;
  }

  return { renderFolderButton, renderFolderEditForm, renderFolderCard, renderFolders };
}
