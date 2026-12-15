import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { periodizationMultiFields, periodizationScalarFields, periodizationTrackedFields } from "./periodization-state.mjs";

export function createEmptyPeriodizationDayPatch() {
  return Object.fromEntries([...periodizationTrackedFields].map((field) => [field, periodizationMultiFields.has(field) ? [] : ""]));
}

export function createPeriodizationDayClearAction(options = {}) {
  let pending = false;
  let undo = null;
  const scopeKey = () => JSON.stringify([options.getScope?.(), options.win?.footballScienceCentralState?.getReadScope?.()]);
  const snapshot = (state, date) => JSON.stringify(state?.days?.[date] || {});
  const clearDrafts = (date) => periodizationScalarFields.forEach((field) =>
    options.textDraftStore?.clear({ scope: options.getScope?.(), recordId: date, field }));

  function canUndo() {
    const state = options.getState?.();
    return Boolean(undo && !pending && options.canEdit?.() && scopeKey() === undo.scope &&
      state?.selectedDate === undo.date && snapshot(state, undo.date) === undo.after);
  }

  async function clearDay(dateValue) {
    const state = options.getState?.();
    if (pending || canUndo() || !options.canEdit?.() || !dateValue || state?.selectedDate !== dateValue) return false;
    const scope = scopeKey();
    const before = snapshot(state, dateValue);
    const day = options.getDay?.(dateValue) || state.days?.[dateValue] || {};
    const patch = createEmptyPeriodizationDayPatch();
    const restore = Object.fromEntries(Object.keys(patch).map(key => [key, day[key] ?? patch[key]]));
    const date = new Date(`${dateValue}T12:00:00`);
    if (!Number.isFinite(date.getTime())) return false;
    pending = true;
    try {
      const confirmed = await (options.confirm || confirmPlatformAction)({
        title: "Clear training day?",
        message: `Clear all Periodization fields for ${date.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}, including nutrition, notes and links?\nSchedule events and Session Planner exercises and reflections will not be changed.`,
        confirmLabel: "Clear day",
        tone: "danger",
        win: options.win,
      });
      const current = options.getState?.();
      if (!confirmed || !options.canEdit?.() || current !== state || scopeKey() !== scope ||
        current?.selectedDate !== dateValue || snapshot(current, dateValue) !== before ||
        (options.getOverlayState && options.getOverlayState()?.mode !== "edit")) return false;
      if (typeof options.writeDay !== "function" || options.writeDay(dateValue, patch, false) === false) {
        options.onFailure?.();
        return false;
      }
      undo = { date: dateValue, scope, after: snapshot(current, dateValue), restore };
      clearDrafts(dateValue);
      options.setMultiSelectOpenField?.("");
      pending = false;
      options.render?.();
      options.win?.requestAnimationFrame?.(() => {
        options.board?.querySelector?.("[data-periodization-undo]")?.focus?.({ preventScroll: true });
      });
      return true;
    } finally {
      pending = false;
    }
  }

  clearDay.canUndo = canUndo;
  clearDay.discard = () => { undo = null; };
  clearDay.undo = () => {
    if (!canUndo()) return false;
    if (options.writeDay(undo.date, undo.restore, false) === false) {
      options.onFailure?.();
      return false;
    }
    clearDrafts(undo.date);
    clearDay.discard();
    options.setMultiSelectOpenField?.("");
    options.render?.();
    options.board?.querySelector?.("[data-periodization-view-selected]")?.focus?.({ preventScroll: true });
    return true;
  };
  return clearDay;
}
