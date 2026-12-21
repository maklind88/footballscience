import { periodizationMonthNames } from "./periodization-state.mjs";

export function createPeriodizationWorkspaceShell(options = {}) {
  const ui = options.ui || {};
  const renderer = options.renderer || {};
  const getState = typeof options.getState === "function" ? options.getState : () => ({});
  const canEdit = typeof options.canEdit === "function" ? options.canEdit : () => false;
  const beforeRender = typeof options.beforeRender === "function" ? options.beforeRender : () => {};
  const getOverlayState =
    typeof options.getOverlayState === "function" ? options.getOverlayState : () => ({ open: false, mode: "view" });
  const setOverlayMode = typeof options.setOverlayMode === "function" ? options.setOverlayMode : () => {};
  let renderedScope;

  function refreshBoardMultiField(key) {
    const state = getState();
    if (!state?.selectedDate || !ui.periodizationBoard) return;
    const field = ui.periodizationBoard.querySelector(`[data-periodization-multi-field="${key}"]`);
    const html = renderer.renderMultiFieldForDate?.(key, state.selectedDate);
    if (!field || !html) return;
    const trigger = field.querySelector?.("[data-periodization-multi-toggle]");
    const focused = trigger && trigger === field.ownerDocument.activeElement;
    field.outerHTML = html;
    if (focused) ui.periodizationBoard.querySelector(`[data-periodization-multi-toggle="${key}"]`)?.focus({ preventScroll: true });
  }

  function refreshBoardMultiFields(keys = []) {
    Array.from(new Set((Array.isArray(keys) ? keys : [keys]).filter(Boolean))).forEach((key) => {
      refreshBoardMultiField(key);
    });
  }

  function refreshDependentFields(changedKey = "") {
    if (changedKey === "matchPhases") {
      refreshBoardMultiFields(["subPhases", "teamPrinciples", "miniGamePrinciples"]);
      return;
    }
    if (changedKey === "subPhases") {
      refreshBoardMultiFields(["teamPrinciples", "miniGamePrinciples"]);
    }
  }

  function captureEditor(panel, scope) {
    const date = panel?.dataset?.editDate;
    if (!date) return null;
    const sameDay = scope === renderedScope && date === getState()?.selectedDate && canEdit();
    const active = panel.ownerDocument.activeElement;
    const field = active?.matches("input:not([type=checkbox]), textarea") && panel.contains(active) ? active : null;
    const key = field?.dataset.periodizationField;
    // Removing a focused input may dispatch change during innerHTML replacement.
    // Never let that implicit event save an old draft over a newer day or team.
    if (field && (!sameDay || (key && options.getDay &&
      String(options.getDay(date)?.[key] ?? "") !== field.dataset.periodizationDraftBaseValue))) {
      field.dataset.periodizationReplacing = "true";
    }
    if (!sameDay) return null;
    return { date, key, field, folds: panel.querySelectorAll("details[data-edit-section][open]") };
  }

  function resumeEditor(panel, editor) {
    if (!editor || panel.dataset?.editDate !== editor.date) return;
    // Reopen before scrolling so that the shorter form cannot clamp the offset.
    for (const fold of editor.folds) {
      panel.querySelector(`details[data-edit-section="${fold.dataset.editSection}"]`).open = true;
    }
    const { key, field, date } = editor;
    if (!key) return;
    const input = panel.querySelector(`[data-periodization-field="${key}"]`);
    if (!input) return;
    // A normal change can finish after the HTML was built. Read the current model,
    // then let the scoped focus handler restore any still-pending draft.
    if (options.getDay) input.value = options.getDay(date)?.[key] ?? "";
    input.focus({ preventScroll: true });
    input.setSelectionRange(field.selectionStart, field.selectionEnd);
    renderer.refreshEditSummary?.(input, key);
  }

  function renderWorkspace() {
    if (!ui.periodizationShell || !ui.periodizationHeading || !ui.periodizationBoard) return;
    beforeRender();
    const previousOverlay = getOverlayState();
    const previousPanel = previousOverlay.open
      ? ui.periodizationBoard.querySelector(".periodization-day-overlay .periodization-day-panel") : null;
    const previousScrollTop = previousPanel?.scrollTop ?? 0;
    const scope = options.getScope?.();
    if (!canEdit() && previousOverlay.mode === "edit") {
      setOverlayMode("view");
    }
    const overlayState = getOverlayState();
    const rendered = renderer.renderWorkspace?.(getState(), {
      overlayOpen: Boolean(overlayState.open),
      overlayMode: overlayState.mode === "edit" ? "edit" : "view",
    });
    if (!rendered) return;
    ui.periodizationShell.classList.add("is-coach-board");
    ui.periodizationHeading.textContent = `${rendered.selectedMonthName} ${rendered.selectedYear}`;
    if (ui.periodizationMonthSelect) {
      for (const option of ui.periodizationMonthSelect.options || []) {
        option.textContent = `${periodizationMonthNames[option.value]} ${rendered.selectedYear}`;
      }
      ui.periodizationMonthSelect.value = String(rendered.selectedMonthIndex);
      // Keep the year in the native list and announced selection.
      ui.periodizationMonthSelect.title = ui.periodizationHeading.textContent;
      const label = ui.periodizationShell.querySelector?.(".periodization-month-label");
      if (label) {
        const month = rendered.selectedMonthName;
        label.textContent = month.length > 6 ? month.slice(0, 3) : month;
      }
    }
    if (ui.periodizationWindowLabel) ui.periodizationWindowLabel.textContent = `${rendered.selectedMonthName} ${rendered.selectedYear}`;
    if (ui.periodizationPrevMonthButton) ui.periodizationPrevMonthButton.disabled = rendered.prevDisabled;
    if (ui.periodizationNextMonthButton) ui.periodizationNextMonthButton.disabled = rendered.nextDisabled;
    const expanded = Array.from(ui.periodizationBoard.querySelectorAll?.(".periodization-week-range button[aria-expanded=true]:not([data-week-templates])") || [],
      button => button.getAttribute("aria-controls"));
    // A scoped central refresh can rebuild the board while checking a save
    // receipt. Keep the open review only in the same week and Coach scope.
    const reviews = new Map();
    for (const toggle of ui.periodizationBoard.querySelectorAll?.("[data-delivery-toggle][aria-expanded=true]") || []) {
      reviews.set(toggle.closest("[data-week-focus]").id, toggle.closest("[data-delivery]"));
    }
    const editor = captureEditor(previousPanel, scope);
    renderedScope = scope;
    ui.periodizationBoard.innerHTML = rendered.bodyHtml;
    for (const id of expanded) {
      const toggle = ui.periodizationBoard.querySelector(`.periodization-week-range button[aria-controls="${id}"]`);
      if (!toggle) continue;
      toggle.setAttribute("aria-expanded", "true");
      const section = ui.periodizationBoard.querySelector("#" + id);
      section.hidden = false;
      if (reviews.has(id) && section.querySelector("[data-week-review]")) options.resumeDelivery?.(section, reviews.get(id));
    }
    options.afterRender?.();
    if (previousOverlay.open && getOverlayState().open) {
      const overlayPanel = ui.periodizationBoard.querySelector(".periodization-day-overlay .periodization-day-panel");
      if (overlayPanel && Number.isFinite(previousScrollTop)) {
        resumeEditor(overlayPanel, editor);
        const changedMode = previousPanel?.dataset?.editDate !== overlayPanel.dataset?.editDate;
        overlayPanel.scrollTop = changedMode ? 0 : previousScrollTop;
      }
    }
  }

  return {
    refreshBoardMultiField,
    refreshBoardMultiFields,
    refreshDependentFields,
    renderWorkspace,
  };
}
