import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import { getTeamGoalkeeperRequirements } from "./session-goalkeeper-requirements.mjs";

function defaultEscapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function defaultNormalizeMultiValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }
  return String(value ?? "")
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function defaultNoopArray() {
  return [];
}

export function createSessionPlannerRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const canEdit = typeof options.canEdit === "function" ? options.canEdit : () => false;
  const normalizeMultiValue =
    typeof options.normalizeMultiValue === "function" ? options.normalizeMultiValue : defaultNormalizeMultiValue;
  const getMultiSelectOpenField =
    typeof options.getMultiSelectOpenField === "function" ? options.getMultiSelectOpenField : () => "";
  const multiSelectFields = options.multiSelectFields instanceof Set ? options.multiSelectFields : new Set();
  const getReviewNotesForBlock =
    typeof options.getReviewNotesForBlock === "function" ? options.getReviewNotesForBlock : defaultNoopArray;
  const formatLibraryDate = typeof options.formatLibraryDate === "function" ? options.formatLibraryDate : (value) => value || "";
  const getScheduleSessionEventForDate =
    typeof options.getScheduleSessionEventForDate === "function" ? options.getScheduleSessionEventForDate : () => null;

  function renderMultiSelectField(block = {}, key, label, renderOptions = {}) {
    const value = block[key] ?? "";
    const selectedValues = normalizeMultiValue(value);
    const selectedSet = new Set(selectedValues);
    const listOptions = Array.isArray(renderOptions.listOptions) ? renderOptions.listOptions.map(String) : [];
    const isOpen = getMultiSelectOpenField() === key;
    const editable = renderOptions.editable ?? canEdit();

    if (!editable) {
      if (!selectedValues.length) {
        return "";
      }
      return `
      <section class="session-field-readonly">
        <span>${escapeHtml(label)}</span>
        <p>${escapeHtml(selectedValues.join(", "))}</p>
      </section>
    `;
    }

    return `
    <div class="session-builder-field session-builder-multiselect-field" data-session-multiselect="${escapeHtml(key)}">
      <span>${escapeHtml(label)}</span>
      <button
        type="button"
        class="session-multiselect-trigger${selectedValues.length ? " has-value" : ""}"
        data-session-multiselect-toggle="${escapeHtml(key)}"
        aria-expanded="${isOpen ? "true" : "false"}"
      >
        <span class="session-multiselect-value-list">
          ${
            selectedValues.length
              ? selectedValues.map((item) => `<i>${escapeHtml(item)}</i>`).join("")
              : `<em>Select ${escapeHtml(label)}</em>`
          }
        </span>
        <span class="session-multiselect-caret">⌄</span>
      </button>
      ${
        isOpen
          ? `
<div class="session-multiselect-menu">
<button
type="button"
class="session-multiselect-clear"
data-session-multiselect-clear="${escapeHtml(key)}"
>
Clear selection
</button>
${listOptions
  .map((option) => {
    const selected = selectedSet.has(option);
    return `
                    <button
                      type="button"
                      class="session-multiselect-option${selected ? " is-selected" : ""}"
                      data-session-multiselect-option="${escapeHtml(key)}"
                      data-session-multiselect-value="${escapeHtml(option)}"
                    >
                      <span class="session-multiselect-check">${selected ? "✓" : ""}</span>
                      <span>${escapeHtml(option)}</span>
                    </button>
                  `;
  })
  .join("")}
</div>
`
          : ""
      }
    </div>
  `;
  }

  function renderEditableField(block = {}, key, label, renderOptions = {}) {
    const value = block[key] ?? "";
    const isAdmin = renderOptions.editable ?? canEdit();
    const isLong = renderOptions.long ?? true;
    const rows = renderOptions.rows ?? 3;
    const inputType = renderOptions.type ?? "text";
    const listOptions = Array.isArray(renderOptions.listOptions) ? renderOptions.listOptions : [];
    const isMultiSelect = !isLong && multiSelectFields.has(key) && listOptions.length;

    if (isMultiSelect) {
      return renderMultiSelectField(block, key, label, renderOptions);
    }

    const listId = listOptions.length ? `session-${key}-options` : "";

    if (!isAdmin) {
      if (!String(value).trim()) {
        return "";
      }
      return `
      <section class="session-field-readonly${isLong ? " session-field-long" : ""}">
        <span>${escapeHtml(label)}</span>
        <p>${escapeHtml(value).replaceAll("\n", "<br>")}</p>
      </section>
    `;
    }

    if (isLong) {
      return `
      <label class="session-builder-field session-builder-field-long">
        <span>${escapeHtml(label)}</span>
        <textarea data-session-field="${escapeHtml(key)}" rows="${rows}">${escapeHtml(value)}</textarea>
      </label>
    `;
    }

    return `
    <label class="session-builder-field">
      <span>${escapeHtml(label)}</span>
      <input
        data-session-field="${escapeHtml(key)}"
        type="${escapeHtml(inputType)}"
        value="${escapeHtml(value)}"
        ${listId ? `list="${escapeHtml(listId)}"` : ""}
      />
      ${
        listId
          ? `<datalist id="${escapeHtml(listId)}">${listOptions
              .map((option) => `<option value="${escapeHtml(String(option))}"></option>`)
              .join("")}</datalist>`
          : ""
      }
    </label>
  `;
  }

  function renderHeaderField(block = {}, key, fallback, renderOptions = {}) {
    const value = block[key] ?? "";
    const editable = renderOptions.editable ?? canEdit();
    const tag = renderOptions.tag ?? "input";
    const className = renderOptions.className ?? "";
    const label = renderOptions.label ?? fallback;

    if (!editable) {
      if (key === "title") {
        return `<h2>${escapeHtml(value || fallback)}</h2>`;
      }
      return value ? `<p>${escapeHtml(value).replaceAll("\n", "<br>")}</p>` : "";
    }

    if (tag === "textarea") {
      return `
      <textarea
        class="session-builder-header-field ${escapeHtml(className)}"
        data-session-field="${escapeHtml(key)}"
        rows="1"
        aria-label="${escapeHtml(label)}"
        placeholder="${escapeHtml(fallback)}"
      >${escapeHtml(value)}</textarea>
    `;
    }

    return `
    <input
      class="session-builder-header-field ${escapeHtml(className)}"
      data-session-field="${escapeHtml(key)}"
      type="text"
      value="${escapeHtml(value)}"
      aria-label="${escapeHtml(label)}"
      placeholder="${escapeHtml(fallback)}"
    />
  `;
  }

  const notesChevron = `<svg class="session-post-notes-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  function renderReviewNoteHistory(previousNotes) {
    const notes = previousNotes.slice(0, 4);
    if (!notes.length) {
      return "";
    }

    return `
    <details class="session-post-notes-history">
      <summary>
        <span>Previous Review Notes <small>(${notes.length})</small></span>
        ${notesChevron}
      </summary>
      ${notes
        .map((note) => {
          const noteDate = note.sessionDate ? formatLibraryDate(note.sessionDate) : formatLibraryDate(note.updatedAt);
          const title = [noteDate, note.blockTitle].filter(Boolean).join(" · ");
          return `
            <article class="session-post-notes-history-item">
              <strong>${escapeHtml(title || "Review note")}</strong>
              <p>${escapeHtml(note.notes).replaceAll("\n", "<br>")}</p>
            </article>
          `;
        })
        .join("")}
    </details>
  `;
  }

  function renderPostSessionNotesCard(block = {}, { editable = canEdit() } = {}) {
    const noteValue = block.postSessionNotes ?? "";
    const hasCurrentNote = Boolean(String(noteValue).trim());
    const previousNotes = getReviewNotesForBlock(block);
    const statusLabel = hasCurrentNote ? "Current note" : previousNotes.length ? `${previousNotes.length} previous` : "Ready after training";

    return `
    <details class="session-detail-card session-detail-card-full session-post-notes-card">
      <summary data-session-post-notes-toggle>
        <span class="session-post-notes-summary-copy">
          <b>Post Session Notes</b>
          <small>${escapeHtml(statusLabel)}</small>
        </span>
        ${notesChevron}
      </summary>
      <div class="session-post-notes-body">
        ${
          editable
            ? `
              <label class="session-post-notes-field">
                <span>Coach reflection</span>
                <textarea
                  data-session-field="postSessionNotes"
                  aria-describedby="sessionNotesWorked sessionNotesAdjust sessionNotesResponse sessionNotesNext"
                  rows="7"
                  placeholder="Capture the session..."
                >${escapeHtml(noteValue)}</textarea>
              </label>
              <ul class="session-post-notes-prompts" aria-label="Reflection prompts">
                <li id="sessionNotesWorked">What worked well?</li>
                <li id="sessionNotesAdjust">What needs adjusting?</li>
                <li id="sessionNotesResponse">How did players respond?</li>
                <li id="sessionNotesNext">What is the focus next session?</li>
              </ul>
            `
            : renderEditableField(block, "postSessionNotes", "Coach reflection", { editable: false, rows: 6 })
        }
      </div>
      ${renderReviewNoteHistory(previousNotes)}
    </details>
  `;
  }

  function renderGoalkeeperRequest(block, blockTitle, { requirement, available, unconfirmed, editable }) {
    if (!editable && !requirement) return "";
    const count = requirement?.count ?? 0;
    const hasShortfall = Number.isInteger(available) && count > available;
    const detail = [
      `${count} requested`,
      Number.isInteger(available) ? `Planning limit ${available}` : "",
      unconfirmed > 0 ? `${unconfirmed} medical ${unconfirmed === 1 ? "status" : "statuses"} not set` : "",
      requirement?.inherited ? "Inherited goalkeeper request" : "",
    ].filter(Boolean).join(" · ");
    return `
      <div class="session-block-gk-count${requirement ? " is-configured" : ""}${editable ? " is-editable" : ""}"
        role="group" aria-label="Goalkeepers requested for ${escapeHtml(blockTitle)}"
        aria-description="${escapeHtml(detail)}" title="${escapeHtml(detail)}">
        ${editable ? `
          <button type="button" data-session-team-gk-count="${escapeHtml(block.id)}" data-session-team-gk-delta="-1"
            aria-label="Request one fewer goalkeeper for ${escapeHtml(blockTitle)}" aria-disabled="${count <= 0}">−</button>
        ` : ""}
        <span class="session-block-gk-value${hasShortfall ? " is-over-available" : ""}" data-session-team-gk-value>GK ${count}</span>
        ${editable ? `
          <button type="button" data-session-team-gk-count="${escapeHtml(block.id)}" data-session-team-gk-delta="1"
            aria-label="Request one more goalkeeper for ${escapeHtml(blockTitle)}" aria-disabled="${!Number.isInteger(available) || count >= available}">+</button>
        ` : ""}
      </div>
    `;
  }

  function renderBlockList(session = { blocks: [] }, {
    canManageWarmUp = false,
    goalkeeperAvailability,
  } = {}) {
    if (!session.blocks.length) {
      const scheduledEvent = getScheduleSessionEventForDate(session.date);
      return `
      <p class="session-block-empty">${scheduledEvent ? "Scheduled &middot; No exercises planned" : "No exercises planned"}</p>
    `;
    }

    const isAdmin = canEdit();
    const goalkeeperRequirements = getTeamGoalkeeperRequirements(session.blocks, goalkeeperAvailability);
    return session.blocks
      .map((block, index) => {
        const isSelected = block.id === session.selectedBlockId;
        const isWarmUp = isSessionPlannerWarmUpBlock(block);
        const canEditRow = isAdmin || (isWarmUp && canManageWarmUp);
        const canMoveUp = index > 0 && !isSessionPlannerWarmUpBlock(session.blocks[index - 1]);
        const blockTitle = block.title || block.label || "Empty block";
        const meta = [block.minutes ? `${block.minutes} min` : ""].filter(Boolean).join(" · ");

        return `
        <article
          class="session-block-row${isSelected ? " is-active" : ""}${isWarmUp ? " is-warm-up" : ""}"
          ${isWarmUp ? "" : `data-session-block-drop-id="${escapeHtml(block.id)}"`}
          draggable="${isAdmin && !isWarmUp ? "true" : "false"}"
        >
          <button
            type="button"
            class="session-block-button${isSelected ? " is-active" : ""}"
            data-session-block-id="${escapeHtml(block.id)}"
            title="${escapeHtml(blockTitle)}"
          >
            ${isWarmUp && blockTitle === block.label ? "" : `<span>${escapeHtml(block.label)}</span>`}
            <strong>${escapeHtml(isWarmUp ? blockTitle : block.title || "Empty block")}</strong>
            <small>${escapeHtml(meta || "Ready to build")}</small>
          </button>
          ${isWarmUp ? "" : renderGoalkeeperRequest(block, blockTitle, {
            requirement: goalkeeperRequirements?.get(block.id),
            ...goalkeeperAvailability?.get(block.id),
            editable: isAdmin,
          })}
          ${
            canEditRow
              ? `
<div class="session-block-actions">
${isWarmUp ? "" : `<div class="session-block-order-controls" aria-label="Move ${escapeHtml(blockTitle)}">
<button
type="button"
data-session-move-block="${escapeHtml(block.id)}"
data-session-move-direction="-1"
aria-label="Move ${escapeHtml(blockTitle)} up"
${canMoveUp ? "" : "disabled"}
>
↑
</button>
<button
type="button"
data-session-move-block="${escapeHtml(block.id)}"
data-session-move-direction="1"
aria-label="Move ${escapeHtml(blockTitle)} down"
${index === session.blocks.length - 1 ? "disabled" : ""}
>
↓
</button>
</div>`}
<button
type="button"
class="session-block-delete-button"
data-session-delete-block="${escapeHtml(block.id)}"
aria-label="Delete ${escapeHtml(blockTitle)}"
>
<svg viewBox="0 0 24 24" aria-hidden="true">
<path d="M9 4h6l1 2h4v2H4V6h4l1-2Z"></path>
<path d="M6.5 10h11l-.8 10H7.3l-.8-10Z"></path>
<path d="M10 12.5v5M14 12.5v5"></path>
</svg>
</button>
</div>
`
              : ""
          }
        </article>
      `;
      })
      .join("");
  }

  return {
    renderBlockList,
    renderEditableField,
    renderHeaderField,
    renderMultiSelectField,
    renderPostSessionNotesCard,
    renderReviewNoteHistory,
  };
}
