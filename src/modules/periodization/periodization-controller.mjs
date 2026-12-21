import { createScopedTextDraftStore } from "../../core/scoped-text-draft-store.mjs";
import { createPeriodizationDayClearAction } from "./periodization-clear-day.mjs";
import { bindPeriodizationReview } from "./periodization-review.mjs";
import { bindPeriodizationHistory } from "./periodization-history.mjs";
import { bindPlanReuse } from "./periodization-reuse-panel.mjs";
import { bindWeekTemplates } from "./periodization-template-panel.mjs";
import { bindWeekReview } from "./periodization-week-review.mjs";
import { bindSessionInsights } from "./periodization-insights.mjs";
import { bindFocusPlanner } from "./periodization-focus-panel.mjs";
import { isTrainingDay } from "./periodization-reuse.mjs";

function getClosest(target, selector) {
  return target?.closest?.(selector) || null;
}

function noop() {}

function isTextEditingField(field) {
  if (!field) return false;
  if (field.tagName === "TEXTAREA") return true;
  if (field.tagName !== "INPUT") return false;
  return !new Set(["checkbox", "color", "date", "file", "number", "radio", "range", "time"]).has(
    String(field.type || "text").toLowerCase()
  );
}

export function createPeriodizationWorkspaceController(options = {}) {
  const ui = options.ui || {};
  const textDraftStore = options.textDraftStore || createScopedTextDraftStore({
    storage: options.win?.sessionStorage,
    storageKey: options.textDraftStorageKey,
    getScope: options.getDraftScope,
    setTimeout: options.win?.setTimeout?.bind(options.win),
    clearTimeout: options.win?.clearTimeout?.bind(options.win),
  });
  let isBound = false;
  let handleHistoryClick;
  let reuse;
  let templates;
  let weekReview;
  let focusPlanner;
  let planCheckOrigin = "";
  const clearDay = createPeriodizationDayClearAction({
    ...options,
    board: ui.periodizationBoard,
    getScope: options.getDraftScope,
    textDraftStore,
    onFailure: () => updateSyncStatus("issue", "Could not save changes on this device"),
  });
  let syncStatus;

  function updateSyncStatus(status, message) {
    const scope = options.getDraftScope?.();
    if (status === "saving" || (status === "issue" && syncStatus?.scope !== scope)) {
      syncStatus = { scope, date: selectedDate() };
    }
    if (!syncStatus || syncStatus.scope !== scope) return;
    Object.assign(syncStatus, { status, message });
    refreshFeedback();
  }

  function refreshFeedback() {
    const board = ui.periodizationBoard;
    const trigger = board?.querySelector?.("[data-periodization-reuse]");
    if (trigger && options.getDay) trigger.hidden = !isTrainingDay(options.getDay(selectedDate()));
    const notice = board?.querySelector?.("[data-periodization-cleared]");
    if (notice) {
      notice.hidden = !clearDay.canUndo();
      const clear = board.querySelector("[data-periodization-clear-date]");
      if (clear) clear.disabled = !notice.hidden;
    }
    const status = board?.querySelector?.("[data-periodization-save-status]");
    if (!status || !syncStatus || syncStatus.scope !== options.getDraftScope?.() || syncStatus.date !== selectedDate()) return;
    status.textContent = syncStatus.message || "";
    status.dataset.state = syncStatus.status;
  }

  function canEdit() {
    return Boolean(options.canEdit?.());
  }

  function getState() {
    return typeof options.getState === "function" ? options.getState() : null;
  }

  function render() {
    if (typeof options.render === "function") {
      options.render();
    }
  }

  function setOverlayState(open, mode = "view") {
    options.setOverlayState?.({ open: Boolean(open), mode });
  }

  function closeOverlay() {
    clearDay.discard();
    setOverlayState(false, "view");
    options.setMultiSelectOpenField?.("");
    render();
    if (planCheckOrigin) {
      const trigger = ui.periodizationBoard.querySelector("#" + planCheckOrigin);
      trigger?.focus({ preventScroll: true });
      planCheckOrigin = "";
    }
  }

  function setSelectedOverlayMode(mode) {
    if (mode === "edit" && !canEdit()) {
      return;
    }
    setOverlayState(true, mode === "edit" ? "edit" : "view");
    options.setMultiSelectOpenField?.("");
    render();
  }

  function toggleMultiField(field) {
    if (!field || !canEdit()) {
      return;
    }
    const previousOpenField = options.getMultiSelectOpenField?.() || "";
    options.setMultiSelectOpenField?.(previousOpenField === field ? "" : field);
    options.refreshMultiFields?.([previousOpenField, field]);
  }

  function selectedDate() {
    return getState()?.selectedDate || "";
  }

  function writeSelectedDay(patch, shouldRender = false) {
    const dateValue = selectedDate();
    if (!dateValue || !canEdit()) {
      return;
    }
    if (options.writeDay?.(dateValue, patch, shouldRender) === false) {
      syncStatus = null;
      updateSyncStatus("issue", "Could not save changes on this device");
      return false;
    }
    clearDay.discard();
    reuse?.dismissReceipt();
    refreshFeedback();
    return true;
  }

  function getTextDraftContext(field) {
    const dateValue = selectedDate();
    const fieldKey = field?.dataset?.periodizationField;
    if (!dateValue || !fieldKey) return null;
    return { field: fieldKey, recordId: dateValue };
  }

  function restoreTextDraft(field) {
    const context = getTextDraftContext(field);
    if (!context) return false;
    const result = textDraftStore.restore(context, field.value);
    if (result.status === "restore") field.value = result.value;
    field.dataset.periodizationDraftBaseValue = field.value;
    field.toggleAttribute?.("data-periodization-draft-conflict", result.status === "conflict");
    return result.status === "restore";
  }

  function recordTextDraft(field) {
    const context = getTextDraftContext(field);
    if (!context) return false;
    return textDraftStore.record(context, field.value, field.dataset.periodizationDraftBaseValue ?? field.value);
  }

  function clearTextDraft(field) {
    const context = getTextDraftContext(field);
    if (context) textDraftStore.clear(context);
  }

  function handleTodayClick() {
    options.jumpToToday?.();
  }

  function handlePreviousMonthClick() {
    options.shiftMonth?.(-1);
  }

  function handleNextMonthClick() {
    options.shiftMonth?.(1);
  }

  function handleMonthSelectChange(event) {
    options.setMonth?.(Number(event.target?.value));
  }

  function bindDateJump() {
    const root = ui.periodizationShell?.querySelector?.(".periodization-date-jump");
    if (!root) return;
    const trigger = root.querySelector("button");
    const input = root.querySelector("input");
    trigger.addEventListener("click", () => {
      input.value = selectedDate();
      if (typeof input.showPicker === "function") {
        try {
          input.showPicker();
          return;
        } catch {
          // Embedded browsers may disallow programmatic pickers.
        }
      }
      input.focus();
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        trigger.focus();
      }
    });
    input.addEventListener("change", () => {
      if (!input.value || !input.validity.valid) return;
      options.selectDate?.(input.value, false);
      const day = ui.periodizationBoard.querySelector(".periodization-day-card.is-selected");
      day?.focus({ preventScroll: true });
      day?.scrollIntoView({ block: "center", inline: "nearest" });
    });
  }

  function handlePickerClick(event) {
    const monthTrigger = getClosest(event.target, "[data-periodization-month]");
    if (!monthTrigger) {
      return;
    }
    options.setMonth?.(Number(monthTrigger.dataset.periodizationMonth));
  }

  function handleBoardClick(event) {
    if (focusPlanner?.isBusy()) return;
    if (getClosest(event.target, ".pf-planner")) return focusPlanner?.click(event.target);
    if (getClosest(event.target, "[data-week-focus]")) return weekReview?.click(event.target);
    if (getClosest(event.target, ".periodization-templates")) return templates?.click(event.target);
    if (getClosest(event.target, "[data-periodization-reuse], #periodizationReuse")) {
      return reuse?.click(event);
    }
    if (getClosest(event.target, "[data-periodization-history], #periodizationHistory")) {
      return handleHistoryClick?.(event);
    }
    const weekToggle = getClosest(event.target, ".periodization-week-range button[aria-controls]");
    if (weekToggle) {
      if (templates?.isBusy()) return;
      const week = weekToggle.closest("[data-periodization-week-start]");
      const open = weekToggle.getAttribute("aria-expanded") !== "true";
      weekReview?.reset(week.querySelector("[data-week-focus]"));
      for (const button of week.querySelectorAll(".periodization-week-range button[aria-controls]")) {
        const active = open && button === weekToggle;
        button.setAttribute("aria-expanded", String(active));
        week.querySelector("#" + button.getAttribute("aria-controls")).hidden = !active;
      }
      templates?.toggle(weekToggle, week, open);
      return;
    }
    const issue = getClosest(event.target, "[data-periodization-check-date]");
    if (issue) {
      planCheckOrigin = issue.id;
      options.setMultiSelectOpenField?.("");
      options.selectDate?.(issue.dataset.periodizationCheckDate, true, "view");
      ui.periodizationBoard.querySelector("[data-periodization-close]")?.focus({ preventScroll: true });
      return;
    }
    const tab = getClosest(event.target, "[data-periodization-review-tab]");
    if (tab) {
      const review = tab.closest("[data-periodization-review]");
      for (const button of review.querySelectorAll("[data-periodization-review-tab]")) {
        button.setAttribute("aria-pressed", String(button === tab));
      }
      for (const panel of review.querySelectorAll("[data-periodization-review-panel]")) {
        panel.hidden = panel.dataset.periodizationReviewPanel !== tab.dataset.periodizationReviewTab;
      }
      return;
    }
    if (getClosest(event.target, "[data-periodization-undo]")) {
      return clearDay.undo();
    }
    const adjacent = getClosest(event.target, "[data-periodization-adjacent]");
    if (adjacent) {
      clearDay.discard();
      options.selectDate?.(adjacent.dataset.periodizationAdjacent, true, "view");
      const panel = ui.periodizationBoard.querySelector(".periodization-day-view-panel");
      if (panel) {
        panel.scrollTop = 0;
        panel.querySelector(`[data-direction="${adjacent.dataset.direction}"]`)?.focus({ preventScroll: true });
      }
      return;
    }
    const clearTrigger = getClosest(event.target, "[data-periodization-clear-date]");
    if (clearTrigger) {
      return clearDay(clearTrigger.dataset.periodizationClearDate);
    }
    if (getClosest(event.target, "[data-periodization-close]") || event.target?.matches?.("[data-periodization-overlay]")) {
      closeOverlay();
      return;
    }

    if (getClosest(event.target, "[data-periodization-edit-selected]")) {
      setSelectedOverlayMode("edit");
      return;
    }

    if (getClosest(event.target, "[data-periodization-view-selected]")) {
      setSelectedOverlayMode("view");
      return;
    }

    const multiToggle = getClosest(event.target, "[data-periodization-multi-toggle]");
    if (multiToggle) {
      toggleMultiField(multiToggle.dataset.periodizationMultiToggle);
      return;
    }

    const editDateTrigger = getClosest(event.target, "[data-periodization-edit-date]");
    if (editDateTrigger) {
      if (!canEdit()) {
        return;
      }
      options.setMultiSelectOpenField?.("");
      options.selectDate?.(editDateTrigger.dataset.periodizationEditDate, true, "edit");
      return;
    }

    const dayTrigger = getClosest(event.target, "[data-periodization-date]");
    if (!dayTrigger) {
      return;
    }
    options.setMultiSelectOpenField?.("");
    options.selectDate?.(dayTrigger.dataset.periodizationDate, true, "view");
  }

  function handleBoardKeydown(event) {
    if (event.key === "Escape" && getClosest(event.target, ".pf-planner")) {
      event.stopPropagation?.();
      return focusPlanner?.cancel();
    }
    if (event.key === "Escape" && getClosest(event.target, ".periodization-templates, [data-week-templates]")) {
      event.stopPropagation?.();
      return templates?.cancel();
    }
    if (event.key === "Escape" && reuse?.cancel()) {
      event.stopPropagation?.();
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    const dayTrigger = getClosest(event.target, "[data-periodization-date]");
    if (!dayTrigger || getClosest(event.target, "[data-periodization-edit-date]")) {
      return;
    }
    event.preventDefault?.();
    options.selectDate?.(dayTrigger.dataset.periodizationDate, true, "view");
  }

  function handleBoardInput(event) {
    if (getClosest(event.target, '.periodization-templates input[type="text"]')) return templates?.change(event.target);
    const customField = getClosest(event.target, "[data-periodization-custom-field]");
    if (customField) {
      const dateValue = selectedDate();
      if (!dateValue || !canEdit()) {
        return;
      }
      writeSelectedDay(
        {
          [customField.dataset.periodizationCustomField]: options.getCustomFieldValue?.(customField, dateValue),
        },
        false
      );
      return;
    }

    const field = getClosest(event.target, "[data-periodization-field]");
    if (
      !field ||
      !selectedDate() ||
      !canEdit() ||
      isTextEditingField(field) ||
      field.tagName === "SELECT" ||
      field.matches?.("[data-periodization-multi-option]")
    ) {
      if (isTextEditingField(field)) {
        recordTextDraft(field);
        options.refreshEditPreview?.(field);
      }
      return;
    }
    writeSelectedDay({ [field.dataset.periodizationField]: field.value }, false);
  }

  function handleBoardChange(event) {
    if (event.target?.dataset?.periodizationReplacing) return;
    if (getClosest(event.target, "[data-week-metric], [data-week-coverage] select, [data-delivery] input, [data-delivery] select")) {
      return weekReview?.change(event.target);
    }
    if (getClosest(event.target, ".periodization-templates select, .periodization-templates input[type=checkbox]")) {
      return templates?.change(event.target);
    }
    if (getClosest(event.target, "#periodizationReuse")) return reuse?.change(event);
    const customField = getClosest(event.target, "[data-periodization-custom-field]");
    if (customField) {
      const dateValue = selectedDate();
      if (!dateValue || !canEdit()) {
        return;
      }
      const fieldKey = customField.dataset.periodizationCustomField;
      const value = options.getCustomFieldValue?.(customField, dateValue);
      const written = writeSelectedDay({ [fieldKey]: value }, false);
      if (written) options.refreshEditSummary?.(customField, fieldKey);
      options.refreshDependentFields?.(fieldKey);
      return;
    }

    const field = getClosest(event.target, "[data-periodization-field]");
    const dateValue = selectedDate();
    if (!field || !dateValue || !canEdit()) {
      return;
    }
    const fieldKey = field.dataset.periodizationField;
    const value = options.isMultiField?.(fieldKey) ? options.getMultiFieldValue?.(field, dateValue) : field.value;
    const written = writeSelectedDay({ [fieldKey]: value }, false);
    if (written) options.refreshEditSummary?.(field, fieldKey);
    if (isTextEditingField(field) && written) clearTextDraft(field);
    if (options.isMultiField?.(fieldKey)) {
      options.refreshDependentFields?.(fieldKey);
    }
  }

  function handleBoardFocusin(event) {
    const field = getClosest(event.target, "[data-periodization-field]");
    if (isTextEditingField(field) && restoreTextDraft(field)) options.refreshEditPreview?.(field);
  }

  function handleBoardFocusout(event) {
    if (event.target?.dataset?.pfAction) return focusPlanner?.focusout(event);
    const field = getClosest(event.target, "[data-periodization-field]");
    if (isTextEditingField(field)) textDraftStore.flush();
  }

  function bind() {
    if (isBound) {
      return;
    }
    isBound = true;
    const planOptions = {
      ...options.history, win: options.win, canEdit, getState, getDay: options.getDay, textDraftStore, render,
      onSaved() { clearDay.discard(); syncStatus = null; options.setMultiSelectOpenField?.(""); },
    };
    reuse = bindPlanReuse(ui.periodizationBoard, planOptions);
    templates = bindWeekTemplates(ui.periodizationBoard, planOptions);
    handleHistoryClick = bindPeriodizationHistory(ui.periodizationBoard, {
      ...options.history, win: options.win, canEdit, selectedDate, textDraftStore,
      onRestored() { clearDay.discard(); syncStatus = null; },
      render,
    });
    bindPeriodizationReview(ui.periodizationBoard, options.review);
    bindSessionInsights(ui.periodizationBoard, options.review, options.win);
    bindSessionInsights(ui.sessionPlannerWorkspace, options.review, options.win);
    focusPlanner = bindFocusPlanner(ui.periodizationBoard, { ...planOptions, getEvents: options.review?.getEvents });
    weekReview = bindWeekReview(ui.periodizationBoard, {
      ...options.review, getDay: options.getDay, getSaveState: options.history?.getSaveState, focusPlanner,
    }, options.win);

    ui.periodizationTodayButton?.addEventListener?.("click", handleTodayClick);
    ui.periodizationPrevMonthButton?.addEventListener?.("click", handlePreviousMonthClick);
    ui.periodizationNextMonthButton?.addEventListener?.("click", handleNextMonthClick);
    ui.periodizationMonthSelect?.addEventListener?.("change", handleMonthSelectChange);
    bindDateJump();
    ui.periodizationPickerGrid?.addEventListener?.("click", handlePickerClick);
    ui.periodizationBoard?.addEventListener?.("click", handleBoardClick);
    ui.periodizationBoard?.addEventListener?.("keydown", handleBoardKeydown);
    ui.periodizationBoard?.addEventListener?.("input", handleBoardInput);
    ui.periodizationBoard?.addEventListener?.("change", handleBoardChange);
    ui.periodizationBoard?.addEventListener?.("focusin", handleBoardFocusin);
    ui.periodizationBoard?.addEventListener?.("focusout", handleBoardFocusout);
    options.win?.addEventListener?.("pagehide", () => textDraftStore.flush());
  }

  return Object.freeze({
    bind,
    resumeDelivery: (section, root) => weekReview?.resume(section, root),
    refreshFeedback,
    updateSyncStatus,
    closeOverlay,
    handleBoardChange,
    handleBoardClick,
    handleBoardFocusin,
    handleBoardFocusout,
    handleBoardInput,
    handleBoardKeydown,
    handleMonthSelectChange,
    handleNextMonthClick,
    handlePickerClick,
    handlePreviousMonthClick,
    handleTodayClick,
    render: options.render || noop,
  });
}
