import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { periodizationMultiFields, periodizationScalarFields, periodizationTrackedFields } from "./periodization-state.mjs";

export function createEmptyPeriodizationDayPatch() {
  return Object.fromEntries([...periodizationTrackedFields].map((field) => [field, periodizationMultiFields.has(field) ? [] : ""]));
}

export function createPeriodizationDayClearAction(options = {}) {
  let pending = false;

  return async function clearDay(dateValue) {
    const state = options.getState?.();
    if (pending || !options.canEdit?.() || !dateValue || state?.selectedDate !== dateValue) return false;
    const scope = options.getScope?.() || "";
    const before = JSON.stringify(state.days?.[dateValue] || {});
    const date = new Date(`${dateValue}T12:00:00`);
    if (!Number.isFinite(date.getTime())) return false;
    pending = true;
    try {
      const confirmed = await (options.confirm || confirmPlatformAction)({
        title: "Clear training day?",
        message: `Clear all Periodization fields for ${date.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}?\nSchedule events and Session Planner exercises and reflections will not be changed.`,
        confirmLabel: "Clear day",
        tone: "danger",
        win: options.win,
      });
      const current = options.getState?.();
      if (!confirmed || !options.canEdit?.() || current !== state || (options.getScope?.() || "") !== scope
        || current?.selectedDate !== dateValue || JSON.stringify(current.days?.[dateValue] || {}) !== before) return false;
      if (typeof options.writeDay !== "function" || options.writeDay(dateValue, createEmptyPeriodizationDayPatch(), false) === false) return false;
      periodizationScalarFields.forEach((field) => options.textDraftStore?.clear({ scope, recordId: dateValue, field }));
      options.setMultiSelectOpenField?.("");
      options.render?.();
      options.win?.requestAnimationFrame?.(() => {
        options.board?.querySelector?.("[data-periodization-view-selected]")?.focus?.({ preventScroll: true });
      });
      return true;
    } finally {
      pending = false;
    }
  };
}
