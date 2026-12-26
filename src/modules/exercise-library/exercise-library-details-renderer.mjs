export function createExerciseLibraryDetailsRenderer({
  renderPlayback, escapeHtml, getReviewNotes, canEdit, readContext, formatDate, formatTags,
}) {
  function renderFieldText(value, fallback = "Not set") {
    const cleanValue = String(value || "").trim();
    return cleanValue ? escapeHtml(cleanValue).replaceAll("\n", "<br>") : escapeHtml(fallback);
  }

  function renderDetail(label, value) {
    return `
    <div class="session-library-preview-detail">
      <span>${escapeHtml(label)}</span>
      <p>${renderFieldText(value)}</p>
    </div>
  `;
  }

  function renderReviewNotesPreview(exercise = {}) {
    const notes = getReviewNotes(exercise).slice(0, 6);
    if (!notes.length) {
      return renderDetail("Review Notes", "");
    }
    return `
    <div class="session-library-preview-detail session-library-review-notes">
      <span>Review Notes</span>
      ${notes
        .map((note) => {
          const noteDate = note.sessionDate ? formatDate(note.sessionDate) : formatDate(note.updatedAt);
          const title = [noteDate, note.blockTitle].filter(Boolean).join(" · ");
          return `
            <article>
              <strong>${escapeHtml(title || "Review note")}</strong>
              <p>${escapeHtml(note.notes).replaceAll("\n", "<br>")}</p>
            </article>
          `;
        })
        .join("")}
    </div>
  `;
  }

  function renderEditField(exercise, key, label, fieldOptions = {}) {
    const value = key === "tags" ? formatTags(exercise.tags) : exercise[key] ?? "";
    const isLong = fieldOptions.long ?? true;
    const rows = fieldOptions.rows ?? 3;
    const type = fieldOptions.type || "text";
    const minAttribute = fieldOptions.min !== undefined ? `min="${escapeHtml(fieldOptions.min)}"` : "";
    const maxAttribute = fieldOptions.max !== undefined ? `max="${escapeHtml(fieldOptions.max)}"` : "";
    const stepAttribute = fieldOptions.step !== undefined ? `step="${escapeHtml(fieldOptions.step)}"` : "";
    if (isLong) {
      return `
      <label class="session-library-edit-field session-library-edit-field-long">
        <span>${escapeHtml(label)}</span>
        <textarea
          rows="${rows}"
          data-session-library-edit-field="${escapeHtml(key)}"
        >${escapeHtml(value)}</textarea>
      </label>
    `;
    }
    return `
    <label class="session-library-edit-field">
      <span>${escapeHtml(label)}</span>
      <input
        type="${escapeHtml(type)}"
        value="${escapeHtml(value)}"
        data-session-library-edit-field="${escapeHtml(key)}"
        ${minAttribute}
        ${maxAttribute}
        ${stepAttribute}
      />
    </label>
  `;
  }

  function renderEditSection(label, fields = []) {
    return `
    <section class="session-library-edit-section">
      <span>${escapeHtml(label)}</span>
      <div class="session-library-edit-grid">
        ${fields.join("")}
      </div>
    </section>
  `;
  }

  function renderEditPanel(exercise) {
    return `
    <div class="session-library-edit-panel">
      ${renderEditSection("Exercise details", [
        renderEditField(exercise, "title", "Title", { long: false }),
        renderEditField(exercise, "tags", "Tags", { long: false }),
        renderEditField(exercise, "phase", "Phase", { long: false }),
        renderEditField(exercise, "subPhase", "Sub-phase", { long: false }),
      ])}
      ${renderEditSection("Load", [
        renderEditField(exercise, "minutes", "Minutes", { long: false, type: "number", min: 0 }),
        renderEditField(exercise, "intensity", "Intensity", { long: false, type: "number", min: 1, max: 5 }),
        renderEditField(exercise, "time", "Time", { long: false }),
        renderEditField(exercise, "pitchSize", "Pitch size", { long: false }),
      ])}
      ${renderEditSection("Purpose", [
        renderEditField(exercise, "focus", "Focus", { rows: 2 }),
        renderEditField(exercise, "objective", "Objective", { rows: 3 }),
        renderEditField(exercise, "why", "Why", { rows: 3 }),
      ])}
      ${renderEditSection("Setup", [
        renderEditField(exercise, "organization", "Organization", { rows: 3 }),
        renderEditField(exercise, "material", "Measure & Material", { rows: 2 }),
      ])}
      ${renderEditSection("Coaching", [
        renderEditField(exercise, "principles", "Principles & Coaching Points", { rows: 4 }),
      ])}
    </div>
  `;
  }

  function renderEditDialog(exercise) {
    if (!exercise) {
      return "";
    }
    return `
    <div class="session-library-edit-dialog-backdrop" data-session-library-edit-dialog="${escapeHtml(exercise.id)}">
      <section class="session-library-edit-dialog" role="dialog" aria-modal="true" aria-label="Edit library exercise">
        <header class="session-library-edit-dialog-head">
          <div>
            <span>Exercise Library</span>
            <h3>${escapeHtml(exercise.title || "Untitled Exercise")}</h3>
          </div>
          <button type="button" data-session-cancel-library-edit aria-label="Close edit" title="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M6 18L18 6"/></svg>
          </button>
        </header>
        <div class="session-library-edit-content">
          ${renderEditPanel(exercise)}
          <section class="session-library-edit-drawing" aria-label="Exercise diagram">
            <header>
              <strong>Diagram</strong>
              <button type="button" data-session-edit-library-diagram>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="m15 5 4 4M4 20l5-1L21 7a2.83 2.83 0 0 0-4-4L5 15z"/>
                </svg>
                Edit diagram
              </button>
            </header>
            <div data-session-library-edit-preview></div>
          </section>
        </div>
        <footer class="session-library-edit-actions">
          <button type="button" data-session-cancel-library-edit>Cancel</button>
          <button type="button" data-session-save-library-edit-copy="${escapeHtml(exercise.id)}">Save as copy</button>
          <button type="button" data-session-save-library-edit="${escapeHtml(exercise.id)}">Save changes</button>
        </footer>
      </section>
    </div>
  `;
  }

  function renderViewDialog(exercise) {
    if (!exercise) return "";
    const isAdmin = canEdit();
    const context = readContext();
    const isArchived = context.isExerciseArchived(exercise);
    const actions = isAdmin && !isArchived
      ? `<button type="button" class="session-library-use-button" data-session-use-exercise="${escapeHtml(exercise.id)}">Use</button><button type="button" class="session-library-secondary-button" data-session-edit-library-exercise="${escapeHtml(exercise.id)}">Edit</button>`
      : isAdmin && isArchived
        ? `<button type="button" class="session-library-restore-button" data-session-restore-library-exercise="${escapeHtml(exercise.id)}">Restore</button>`
        : "";
    const playback = renderPlayback?.(exercise) || "";
    const details = `${[
      ["Objective", exercise.objective],
      ["Why", exercise.why],
      ["Organization", exercise.organization],
      ["Measure & Material", exercise.material],
      ["Principles", exercise.principles],
      ["Pitch", exercise.pitchSize],
    ].map(([label, value]) => renderDetail(label, value)).join("")}${renderReviewNotesPreview(exercise)}`;
    return `<div class="session-library-edit-dialog-backdrop" data-session-view-dialog><section class="session-library-edit-dialog session-library-view-dialog" role="dialog" aria-modal="true" aria-label="View exercise"><header class="session-library-edit-dialog-head"><div><span>View</span><h3>${escapeHtml(exercise.title || "Untitled Exercise")}</h3></div><button type="button" class="session-library-close-button" data-session-close-view>Close</button></header><div class="session-library-preview-head"><p>${renderFieldText(exercise.focus || exercise.objective, "No description yet.")}</p></div><div class="session-library-preview-actions">${actions}</div>${playback ? `<div class="session-library-film">${playback}</div>` : ""}<div class="session-library-preview-details">${details}</div></section></div>`;
  }

  return { renderFieldText, renderEditDialog, renderViewDialog };
}
