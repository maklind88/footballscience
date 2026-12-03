import { unitTagOptionsForState } from "../services/unitTagService.js";
import { renderTagButtonFeedback } from "../services/tagButtonFeedbackService.js";
import { codingHotkeyMarkup, escapeHtml } from "./renderHelpers.js";

function unitEditorDraftOptions(state = {}) {
  if (Array.isArray(state.codingSession?.unitEditorDraft)) {
    return state.codingSession.unitEditorDraft.map((option) => String(option ?? ""));
  }
  return unitTagOptionsForState(state);
}

export function renderUnitLauncher(state = {}, hotkey = "") {
  const shortcut = codingHotkeyMarkup(hotkey);
  return `
    <section class="video-analysis-code-group video-analysis-unit-launcher">
      <div class="video-analysis-code-group__header">
        <span>Unit</span>
      </div>
      <button
        type="button"
        class="video-analysis-code-button video-analysis-unit-picker-button"
        data-video-analysis-unit-open
        style="--video-analysis-button-color: #0f766e"
        aria-haspopup="dialog"
        ${shortcut.attribute}
      >
        <span class="video-analysis-code-button__label">Unit</span>
        ${shortcut.badge}
        ${renderTagButtonFeedback(state, "unit")}
      </button>
    </section>
  `;
}

function renderOutcomeButton(state, name, color, hotkey) {
  const shortcut = codingHotkeyMarkup(hotkey);
  return `
    <button type="button" class="video-analysis-code-button video-analysis-outcome-tag-button"
      data-video-analysis-outcome-tag="${name}" style="--video-analysis-button-color: ${color}"
      aria-label="Mark clip as ${name}" ${shortcut.attribute}>
      <span class="video-analysis-code-button__label">${name}</span>
      ${shortcut.badge}
      ${renderTagButtonFeedback(state, `outcome:${name}`)}
    </button>
  `;
}

export function renderOutcomeTagLauncher(state = {}, hotkeys = {}) {
  return `
    <section class="video-analysis-code-group video-analysis-outcome-launcher">
      <div class="video-analysis-code-group__header">
        <span>Outcome</span>
      </div>
      <div class="video-analysis-outcome-buttons">
        ${renderOutcomeButton(state, "Positive", "#18805b", hotkeys.Positive)}
        ${renderOutcomeButton(state, "Development", "#b45309", hotkeys.Development)}
      </div>
    </section>
  `;
}

function renderUnitEditor(state = {}) {
  if (!state.codingSession?.unitEditorOpen) return "";
  const draftOptions = unitEditorDraftOptions(state);
  const hasSavableOption = draftOptions.some((option) => String(option || "").trim());
  return `
    <div class="video-analysis-unit-editor-overlay" role="dialog" aria-modal="true" aria-labelledby="video-analysis-unit-editor-title">
      <button type="button" class="video-analysis-unit-editor-backdrop" data-video-analysis-unit-editor-close aria-label="Close unit editor"></button>
      <section class="video-analysis-unit-editor-panel">
        <header class="video-analysis-unit-editor-header">
          <div>
            <p class="video-analysis-kicker">Units</p>
            <h4 id="video-analysis-unit-editor-title">Edit unit buttons</h4>
          </div>
          <button type="button" class="video-analysis-mg-picker-close" data-video-analysis-unit-editor-close aria-label="Close"></button>
        </header>
        <div class="video-analysis-unit-editor-list">
          ${draftOptions.map((unit, index) => `
            <label class="video-analysis-unit-editor-row">
              <span>${escapeHtml(String(index + 1).padStart(2, "0"))}</span>
              <input
                type="text"
                value="${escapeHtml(unit)}"
                data-video-analysis-unit-editor-name="${escapeHtml(index)}"
                aria-label="Unit name ${escapeHtml(index + 1)}"
              >
              <button
                type="button"
                data-video-analysis-unit-editor-remove="${escapeHtml(index)}"
                aria-label="Remove ${escapeHtml(unit || `unit ${index + 1}`)}"
              >Remove</button>
            </label>
          `).join("")}
        </div>
        <footer class="video-analysis-unit-editor-footer">
          <button type="button" class="video-analysis-unit-editor-add" data-video-analysis-unit-editor-add>Add unit</button>
          <div>
            <button type="button" class="video-analysis-unit-editor-cancel" data-video-analysis-unit-editor-close>Cancel</button>
            <button type="button" class="video-analysis-unit-editor-save" data-video-analysis-unit-editor-save ${hasSavableOption ? "" : "disabled"}>Save units</button>
          </div>
        </footer>
      </section>
    </div>
  `;
}

export function renderUnitPicker(state = {}) {
  if (!state.codingSession?.unitPickerOpen) return "";
  const unitOptions = unitTagOptionsForState(state);
  return `
    <div class="video-analysis-mg-picker-overlay video-analysis-unit-picker-overlay" role="dialog" aria-modal="true" aria-labelledby="video-analysis-unit-picker-title">
      <button type="button" class="video-analysis-mg-picker-backdrop" data-video-analysis-unit-close aria-label="Close unit picker"></button>
      <section class="video-analysis-mg-picker-panel video-analysis-unit-picker-panel">
        <header class="video-analysis-mg-picker-header">
          <div class="video-analysis-mg-picker-titlebar">
            <h3 id="video-analysis-unit-picker-title">Unit</h3>
          </div>
          <div class="video-analysis-mg-picker-header-actions">
            <button type="button" class="video-analysis-unit-picker-edit" data-video-analysis-unit-edit-open>Edit</button>
            <button type="button" class="video-analysis-mg-picker-close" data-video-analysis-unit-close aria-label="Close"></button>
          </div>
        </header>
        <div class="video-analysis-mg-picker-body">
          <section class="video-analysis-unit-picker-group">
            <div class="video-analysis-unit-picker-grid">
              ${unitOptions.map((unit) => `
                <button
                  type="button"
                  class="video-analysis-mg-principle-chip video-analysis-unit-chip"
                  data-video-analysis-unit-tag="${escapeHtml(unit)}"
                >
                  <span>${escapeHtml(unit)}</span>
                </button>
              `).join("")}
            </div>
          </section>
        </div>
      </section>
      ${renderUnitEditor(state)}
    </div>
  `;
}
