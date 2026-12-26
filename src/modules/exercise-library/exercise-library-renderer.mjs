import { normalizeExerciseLibraryTimestamp, sessionPlannerLibrarySortOptions } from "./exercise-library-state.mjs";
import { createExerciseLibraryFolderRenderer } from "./exercise-library-folder-renderer.mjs";
import { createExerciseLibraryDetailsRenderer } from "./exercise-library-details-renderer.mjs";
import { libraryIcon } from "./exercise-library-icons.mjs";

function defaultEscapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function defaultNormalizeList(value) {
  return Array.isArray(value) ? value : [];
}

export function createExerciseLibraryRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const normalizeTimestamp =
    typeof options.normalizeTimestamp === "function" ? options.normalizeTimestamp : normalizeExerciseLibraryTimestamp;
  const normalizeTags = typeof options.normalizeTags === "function" ? options.normalizeTags : defaultNormalizeList;
  const normalizeFolderExerciseIds =
    typeof options.normalizeFolderExerciseIds === "function" ? options.normalizeFolderExerciseIds : defaultNormalizeList;
  const getReviewNotes = typeof options.getReviewNotes === "function" ? options.getReviewNotes : () => [];
  const getMultiValueSummary =
    typeof options.getMultiValueSummary === "function" ? options.getMultiValueSummary : (value, fallback = "") => value || fallback;
  const canEdit = typeof options.canEdit === "function" ? options.canEdit : () => false;
  const getState = typeof options.getState === "function" ? options.getState : () => ({});
  const sortOptions = Array.isArray(options.sortOptions) ? options.sortOptions : sessionPlannerLibrarySortOptions;

  function readContext() {
    return {
      archiveView: "active",
      editingFolderId: "",
      filterOpen: "",
      isWarmUpLibrary: false,
      canManageWarmUp: false,
      searchQuery: "",
      selectedFolderId: "all",
      sortMode: "updated",
      pendingSave: null,
      getFilterValues: () => [],
      getArchiveCounts: () => ({ active: 0, archived: 0 }),
      normalizeSortMode: (value) => String(value || "updated"),
      getFolderName: () => "All Exercises",
      getFolderCount: () => 0,
      getVisibleFolders: () => [],
      getArchivedFolders: () => [],
      getCurrentUserId: () => "",
      isFolderArchived: () => false,
      isExerciseArchived: () => false,
      canRemoveFromSelectedFolder: () => false,
      getSelectedFolder: () => null,
      getFilteredExercises: () => [],
      getEditExercise: () => null,
      getViewExercise: () => null,
      getOptionValues: () => [],
      ...getState(),
    };
  }

  function formatDate(value = "") {
    const timestamp = normalizeTimestamp(value);
    if (!timestamp) {
      return "";
    }
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(timestamp));
  }

  function formatTags(value) {
    return normalizeTags(value).join(", ");
  }

  function renderFilter(label, filterKey, options = []) {
    const context = readContext();
    const selectedValues = context.getFilterValues(filterKey);
    const selectedSet = new Set(selectedValues);
    const isOpen = context.filterOpen === filterKey;
    const summaryLabel = selectedValues.length > 1
      ? `${selectedValues.length} selected`
      : selectedValues[0] || `All ${label.toLowerCase()}s`;
    const menuId = `session-library-filter-${filterKey}-options`;
    return `
      <div class="session-library-filter${isOpen ? " is-open" : ""}">
        <span>${escapeHtml(label)}</span>
        <button
          type="button"
          class="session-library-filter-trigger${selectedValues.length ? " has-value" : ""}"
          data-session-library-filter-toggle="${escapeHtml(filterKey)}"
          aria-label="${escapeHtml(`${label}: ${summaryLabel}`)}"
          aria-expanded="${isOpen ? "true" : "false"}"
          ${isOpen ? `aria-controls="${escapeHtml(menuId)}"` : ""}
        >
          <span>${escapeHtml(summaryLabel)}</span>
        </button>
        ${isOpen ? `
          <div class="session-library-filter-menu" id="${escapeHtml(menuId)}" role="group" aria-label="${escapeHtml(`${label} options`)}">
            ${options.length ? options.map((option) => {
              const selected = selectedSet.has(option);
              return `
                <button
                  type="button"
                  class="session-library-filter-option${selected ? " is-selected" : ""}"
                  data-session-library-filter-option="${escapeHtml(filterKey)}"
                  data-session-library-filter-value="${escapeHtml(option)}"
                  aria-pressed="${selected ? "true" : "false"}"
                >
                  <i aria-hidden="true">${selected ? "&#10003;" : ""}</i>
                  <span>${escapeHtml(option)}</span>
                </button>
              `;
            }).join("") : `<p class="session-library-filter-empty">No values yet</p>`}
            ${selectedValues.length ? `
              <button type="button" class="session-library-filter-clear" data-session-library-filter-clear="${escapeHtml(filterKey)}">
                Clear selection
              </button>
            ` : ""}
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderArchiveTabs() {
    const context = readContext();
    const counts = context.getArchiveCounts();
    const tabs = [
      ["active", `Active ${counts.active}`],
      ["archived", `Archive ${counts.archived}`],
    ];
    return `
    <div class="session-library-archive-tabs" role="tablist" aria-label="Library status">
      ${tabs
        .map(([value, label]) => `
<button
type="button"
class="${context.archiveView === value ? "is-active" : ""}"
data-session-library-archive-view="${escapeHtml(value)}"
role="tab"
aria-selected="${context.archiveView === value ? "true" : "false"}"
>
${escapeHtml(label)}
</button>
`)
        .join("")}
    </div>
  `;
  }

  function renderSortControl() {
    const context = readContext();
    const sortMode = context.normalizeSortMode(context.sortMode);
    return `
    <label class="session-library-sort">
      <span>Sort</span>
      <select data-session-library-sort aria-label="Sort exercises">
        ${sortOptions
          .map((option) => `
<option value="${escapeHtml(option.value)}"${option.value === sortMode ? " selected" : ""}>
${escapeHtml(option.label)}
</option>
`)
          .join("")}
      </select>
    </label>
  `;
  }

  function getCountLabel(count) {
    const context = readContext();
    if (context.isWarmUpLibrary) return `${count} warm-up template${count === 1 ? "" : "s"}`;
    if (context.selectedFolderId === "all" && !context.searchQuery &&
        !context.getFilterValues("phase").length && !context.getFilterValues("subPhase").length) return "";
    const statusLabel = context.archiveView === "archived" ? "archived " : "";
    const folderName = context.getFolderName();
    const folderLabel = context.selectedFolderId === "all" ? "" : ` in ${folderName}`;
    return `${count} ${statusLabel}exercise${count === 1 ? "" : "s"}${folderLabel}`;
  }

  function renderActionButton(exercise, label, dataAttribute, className = "session-library-secondary-button") {
    return `<button type="button" class="${className}" ${dataAttribute}="${escapeHtml(exercise.id)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
      ${libraryIcon(label)}${label === "Archive" ? "" : `<span>${escapeHtml(label)}</span>`}
    </button>`;
  }

  function renderRowActions(exercise, selectedFolder) {
    const context = readContext();
    const isArchived = context.isExerciseArchived(exercise);
    const removeButton = context.canRemoveFromSelectedFolder(exercise)
      ? `<button type="button" class="session-library-secondary-button" data-session-remove-library-exercise-from-folder="${escapeHtml(exercise.id)}" data-session-remove-library-folder="${escapeHtml(selectedFolder?.id || context.selectedFolderId)}" aria-label="Remove from folder" title="Remove from folder">${libraryIcon("remove")}</button>`
      : "";
    return `<div class="session-library-actions">${isArchived
    ? `${renderActionButton(exercise, "View", "data-session-view-exercise")}
       ${renderActionButton(exercise, "Restore", "data-session-restore-library-exercise", "session-library-restore-button")}
       ${renderActionButton(exercise, "Delete", "data-session-delete-archived-exercise", "session-library-permanent-delete")}`
    : `${renderActionButton(exercise, "Use", "data-session-use-exercise", "session-library-use-button")}${renderActionButton(exercise, "View", "data-session-view-exercise")}${renderActionButton(exercise, "Edit", "data-session-edit-library-exercise")}${removeButton}${renderActionButton(exercise, "Archive", "data-session-delete-library-exercise", "session-library-delete-button")}`}</div>`;
  }

  function renderWarmUpList(exercises, canManageWarmUp) {
    if (!exercises.length) return '<p class="session-library-empty">No warm-up templates found.</p>';
    return exercises.map((exercise) => `
      <article class="session-library-item session-warm-up-library-item">
        <div class="session-library-item-main">
          <strong>${escapeHtml(exercise.title || "Warm Up")}</strong>
          ${exercise.focus ? `<p class="session-warm-up-library-setup">${renderFieldText(exercise.focus)}</p>` : ""}
        </div>
        <div class="session-library-row-meta"><span>${escapeHtml(exercise.minutes)} min</span></div>
        ${canManageWarmUp ? `<div class="session-library-actions"><button type="button" class="session-library-use-button" data-session-use-exercise="${escapeHtml(exercise.id)}">Use</button></div>` : ""}
      </article>
    `).join("");
  }

  function renderList(exercises = readContext().getFilteredExercises()) {
    const context = readContext();
    if (context.isWarmUpLibrary) return renderWarmUpList(exercises, context.canManageWarmUp);
    const isAdmin = canEdit();
    if (!exercises.length) return `<p class="session-library-empty">No ${context.archiveView === "archived" ? "archived " : ""}exercises found for this filter.</p>`;
    return exercises.map((exercise) => {
      const isArchived = context.isExerciseArchived(exercise);
      const metaDate = formatDate(isArchived ? exercise.archivedAt : exercise.updatedAt || exercise.createdAt);
      const durationLabel = exercise.minutes ? `${exercise.minutes} min` : exercise.time || "No time";
      const selectedFolder = context.getSelectedFolder();
      const reviewNoteCount = getReviewNotes(exercise).length;
      const visual = options.renderThumbnail?.(exercise);
      const thumbnail = visual
        ? `<div class="session-library-thumbnail" inert aria-hidden="true">${visual}</div>`
        : `<div class="session-library-placeholder" aria-hidden="true">${libraryIcon("pitch")}</div>`;
      const title = escapeHtml(exercise.title || "Untitled Exercise");
      return `<article class="session-library-item${isArchived ? " is-archived" : ""}"
        data-session-library-drag-exercise="${escapeHtml(exercise.id)}" draggable="${isAdmin && !isArchived ? "true" : "false"}">
        <div class="session-library-item-main">
          ${thumbnail}
          <strong title="${title}">${title}</strong>
          <div class="session-library-tags">
            <span>${escapeHtml(getMultiValueSummary(exercise.phase, "No phase"))}</span>
            <span>${escapeHtml(getMultiValueSummary(exercise.subPhase, "No sub-phase"))}</span>
            ${reviewNoteCount ? `<span>${reviewNoteCount} review note${reviewNoteCount === 1 ? "" : "s"}</span>` : ""}
            ${isArchived ? '<span class="session-library-archive-chip">Archived</span>' : ""}
          </div>
        </div>
        <div class="session-library-row-meta">
          <span>${libraryIcon("clock")}${escapeHtml(durationLabel)}</span>
          <span title="${isArchived ? "Archived" : "Last updated"}">${escapeHtml(metaDate)}</span>
        </div>
        ${isAdmin ? renderRowActions(exercise, selectedFolder) : ""}
      </article>`;
    }).join("");
  }

  function renderOverlay() {
    const context = readContext();
    if (!context.isOpen) {
      return "";
    }
    const filteredExercises = context.getFilteredExercises();
    const isWarmUp = context.isWarmUpLibrary;
    const title = isWarmUp ? "Warm Up Library" : "Exercise Library";
    const count = `<span class="session-library-count" role="status">${escapeHtml(getCountLabel(filteredExercises.length))}</span>`;
    return `
    <div class="session-library-overlay${isWarmUp ? "" : " session-exercise-library"}" data-session-library-overlay>
      <section class="session-library-modal${isWarmUp ? " session-warm-up-library-modal" : ""}" role="dialog" aria-modal="true" aria-label="${title}">
        <header class="session-library-modal-head">
          <h2>${title}</h2>
          ${isWarmUp ? "" : `<div class="session-library-toolbar-top">${count}${renderArchiveTabs()}</div>`}
          <button type="button" class="session-library-close-button" data-session-close-library aria-label="Close library" title="Close library">${isWarmUp ? "Close" : libraryIcon("close")}</button>
        </header>
        <div class="session-library-controls">
          ${isWarmUp ? `<div class="session-library-toolbar-top">${count}</div>` : ""}
          <div class="session-library-filter-row">
            <label class="session-library-search">
              ${isWarmUp ? `
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <circle cx="10.5" cy="10.5" r="5.5" />
                  <path d="m15 15 4.5 4.5" />
                </svg>
              ` : `<span>Search</span>${libraryIcon("search")}`}
              <input
                type="search"
                ${isWarmUp ? 'aria-label="Search warm-ups"' : ""}
                value="${escapeHtml(context.searchQuery)}"
                placeholder="${isWarmUp ? "Find warm-up..." : "Find exercise..."}"
                data-session-library-search
              />
            </label>
            ${isWarmUp ? "" : `${renderFilter("Phase", "phase", context.getOptionValues("phase"))}
            ${renderFilter("Sub-phase", "subPhase", context.getOptionValues("subPhase"))}
            ${renderSortControl()}
            <button type="button" class="session-library-reset-search" data-session-library-reset-search
              aria-label="Reset search settings" title="Reset search settings">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M3 12a9 9 0 1 1 3 6.7M3 5v7h7" />
              </svg>
            </button>`}
          </div>
        </div>
        <div class="session-library-modal-body">
          ${isWarmUp ? "" : renderFolders()}
          <div class="session-library-modal-grid">
            ${renderList(filteredExercises)}
          </div>
        </div>
        ${isWarmUp ? "" : `${renderEditDialog(context.getEditExercise())}${renderViewDialog(context.getViewExercise())}`}
      </section>
    </div>
  `;
  }

  function renderSaveConflictOverlay() {
    const context = readContext();
    if (!context.pendingSave) {
      return "";
    }
    const title = context.pendingSave.existingTitle || "Untitled Exercise";
    return `
    <div class="session-library-overlay session-save-conflict-overlay" data-session-save-conflict-overlay>
      <section class="session-library-modal session-save-conflict-modal" role="dialog" aria-modal="true" aria-label="Exercise already exists">
        <header class="session-library-modal-head">
          <div>
            <span>Library</span>
            <h2>This name already exists</h2>
          </div>
          <button
            type="button"
            class="session-library-close-button"
            data-session-save-conflict-action="cancel"
            aria-label="Cancel"
          >
            Cancel
          </button>
        </header>
        <div class="session-save-conflict-copy">
          <strong>${escapeHtml(title)}</strong>
          <p>Do you want to replace the saved exercise with your latest changes, or save this as a copy?</p>
        </div>
        <div class="session-save-conflict-actions">
          <button type="button" class="session-save-conflict-secondary" data-session-save-conflict-action="duplicate">
            Duplicate
          </button>
          <button type="button" class="session-save-conflict-primary" data-session-save-conflict-action="replace">
            Replace
          </button>
        </div>
      </section>
    </div>
  `;
  }

  function renderResults(workspace) {
    const context = readContext();
    const filteredExercises = context.getFilteredExercises();
    const libraryGrid = workspace?.querySelector(".session-library-modal-grid");
    const folderPanel = workspace?.querySelector(".session-library-folder-panel");
    const libraryModal = workspace?.querySelector(".session-library-modal");
    const editDialog = workspace?.querySelector("[data-session-library-edit-dialog]");
    const libraryCount = workspace?.querySelector(".session-library-count");
    const archiveTabs = workspace?.querySelector(".session-library-archive-tabs");
    const editExercise = context.isWarmUpLibrary ? null : context.getEditExercise();
    if (libraryGrid) {
      libraryGrid.innerHTML = renderList(filteredExercises);
    }
    if (folderPanel) {
      const folderCreate = folderPanel.querySelector(".session-library-folder-create");
      const focused = folderPanel.ownerDocument.activeElement;
      folderPanel.outerHTML = renderFolders();
      const nextFolderCreate = workspace.querySelector(".session-library-folder-create");
      if (folderCreate && nextFolderCreate) {
        nextFolderCreate.replaceWith(folderCreate);
        if (folderCreate.contains(focused)) focused.focus({ preventScroll: true });
      }
    }
    if (editDialog) {
      if (!editExercise) {
        editDialog.remove();
      } else if (editDialog.dataset.sessionLibraryEditDialog !== editExercise.id) {
        editDialog.outerHTML = renderEditDialog(editExercise);
      }
    } else if (libraryModal && editExercise) {
      libraryModal.insertAdjacentHTML("beforeend", renderEditDialog(editExercise));
    }
    if (libraryCount) {
      libraryCount.textContent = getCountLabel(filteredExercises.length);
    }
    if (archiveTabs) {
      archiveTabs.outerHTML = renderArchiveTabs();
    }
  }

  const {
    renderFolderButton, renderFolderEditForm, renderFolderCard, renderFolders,
  } = createExerciseLibraryFolderRenderer({
    escapeHtml, normalizeFolderExerciseIds, canEdit, readContext,
  });
  const { renderFieldText, renderEditDialog, renderViewDialog } = createExerciseLibraryDetailsRenderer({
    renderPlayback: options.renderPlayback,
    escapeHtml, getReviewNotes, canEdit, readContext, formatDate, formatTags,
  });

  return Object.freeze({
    formatDate,
    getCountLabel,
    renderArchiveTabs,
    renderEditDialog,
    renderFilter,
    renderFolderButton,
    renderFolderCard,
    renderFolderEditForm,
    renderFolders,
    renderList,
    renderOverlay,
    renderResults,
    renderSaveConflictOverlay,
    renderSortControl,
    renderViewDialog,
  });
}
