import { parseScheduleDateValue } from "./schedule-state.mjs";
import { normalizeScheduleOtherColor, scheduleOtherColors, getSchedulePlannerTone } from "./events.mjs";

export function createSchedulePlannerOverlays({ escapeHtml, getScheduleDateLabel, plannerMenuDateFormat }) {
  function getPlannerNoteOverlayAnchor(context) {
    const anchor = context.plannerNoteAnchor || null;
    if (!anchor) {
      return null;
    }
    const left = Number(anchor.x);
    const top = Number(anchor.y);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      return null;
    }
    return {
      arrowX: Number.isFinite(Number(anchor.arrowX)) ? Math.max(18, Math.round(Number(anchor.arrowX))) : 18,
      left: Math.max(0, Math.round(left)),
      top: Math.max(0, Math.round(top)),
    };
  }

  function renderPlannerNoteOverlay(context) {
    const { state, canEdit } = context;
    const dateValue = context.plannerNoteDate || "";
    if (!dateValue) {
      return "";
    }
    const note = state?.dayNotes?.[dateValue] || "";
    const anchor = getPlannerNoteOverlayAnchor(context);
    const anchoredClass = anchor ? " is-anchored" : "";
    const anchorStyle = anchor
      ? ` style="--schedule-note-left:${anchor.left}px;--schedule-note-top:${anchor.top}px;--schedule-note-arrow-left:${anchor.arrowX}px"`
      : "";
    return `
      <div class="schedule-planner-note-backdrop" data-close-schedule-day-note></div>
      <section class="schedule-planner-note-overlay${anchoredClass}" role="dialog" aria-modal="true" aria-label="Day note" data-schedule-planner-note-dialog="${escapeHtml(dateValue)}"${anchorStyle}>
        <form data-schedule-day-note-form="${escapeHtml(dateValue)}">
          <header>
            <div>
              <p>Note</p>
              <h3>${escapeHtml(getScheduleDateLabel(dateValue))}</h3>
            </div>
            <button type="button" data-close-schedule-day-note aria-label="Close note">×</button>
          </header>
          <textarea
            name="dayNote"
            data-schedule-day-note="${escapeHtml(dateValue)}"
            aria-label="Note for ${escapeHtml(getScheduleDateLabel(dateValue))}"
            rows="7"
            ${canEdit ? "" : "readonly"}
          >${escapeHtml(note)}</textarea>
          <footer>
            <button type="button" data-clear-schedule-day-note="${escapeHtml(dateValue)}" ${canEdit && note ? "" : "disabled"}>Clear</button>
            <div>
              <button type="button" data-close-schedule-day-note>Close</button>
              ${canEdit ? `<button type="submit">Save</button>` : ""}
            </div>
          </footer>
        </form>
      </section>
    `;
  }

  function getPlannerMenuOverlayAnchor(context) {
    const anchor = context.plannerMenu?.anchor || null;
    if (!anchor) {
      return null;
    }
    const left = Number(anchor.x);
    const top = Number(anchor.y);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      return null;
    }
    return {
      left: Math.max(0, Math.round(left)),
      top: Math.max(0, Math.round(top)),
    };
  }

  function renderPlannerContextMenu(context) {
    const { canEdit, clipboard } = context;
    const dateValue = context.plannerMenu?.dateValue || "";
    if (!dateValue || !canEdit) {
      return "";
    }
    const anchor = getPlannerMenuOverlayAnchor(context);
    const dates = context.selectedPlannerDates;
    const isBatch = dates?.has(dateValue) && dates.size > 1;
    const anchoredClass = (anchor ? " is-anchored" : "") + (isBatch ? " has-multiple-dates" : "");
    const anchorStyle = anchor
      ? ` style="--schedule-menu-left:${anchor.left}px;--schedule-menu-top:${anchor.top}px"`
      : "";
    const dateLabel = plannerMenuDateFormat.format(parseScheduleDateValue(dateValue));
    const headingMarkup = isBatch
      ? `<div class="schedule-planner-menu-heading">${dates.size} days selected</div>`
      : `<time datetime="${escapeHtml(dateValue)}">${escapeHtml(dateLabel)}</time>`;
    const other = context.plannerMenu.other;
    if (other) {
      const heading = other.id ? "Edit event" : "Add event";
      const selectedColor = normalizeScheduleOtherColor(other.color);
      return `
        <div class="schedule-planner-menu-backdrop" data-close-schedule-planner-menu></div>
        <section class="schedule-planner-context-menu schedule-planner-other-editor${anchoredClass}" role="dialog" aria-modal="true" aria-label="${heading}"${anchorStyle}>
          ${headingMarkup}
          <form data-schedule-planner-other>
            <label>
              Event name
              <input type="text" name="plannerTitle" required maxlength="180" autocomplete="off" value="${escapeHtml(other.title || "")}" />
            </label>
            <fieldset>
              <legend>Colour</legend>
              <div class="schedule-planner-other-swatches">
                ${Object.entries(scheduleOtherColors).map(([key, color]) => {
                  const label = key[0].toUpperCase() + key.slice(1);
                  return `<label title="${label}" style="--schedule-other-color:${color}">
                    <input type="radio" name="plannerColor" value="${key}" aria-label="${label}" ${key === selectedColor ? "checked" : ""} />
                    <span aria-hidden="true"></span>
                  </label>`;
                }).join("")}
              </div>
            </fieldset>
            <footer>
              <button type="button" data-close-schedule-planner-menu>Cancel</button>
              <button type="submit">Save</button>
            </footer>
          </form>
        </section>`;
    }
    const quickActions = Array.isArray(context.plannerQuickActions) ? context.plannerQuickActions : [];
    const pasteDisabled = clipboard ? "" : "disabled";
    const pasteLabel = isBatch && clipboard?.kind === "events" && !clipboard.cut
      ? `Paste ${clipboard.events.length} plans per day`
      : isBatch ? `Paste to ${dates.size} days` : "Paste here";
    const noteLabel = context.state?.dayNotes?.[dateValue] ? "Edit note" : "Add note";
    const hasSelectedPlans = isBatch && context.state?.events?.some((event) => dates.has(event.date));
    return `
      <div class="schedule-planner-menu-backdrop" data-close-schedule-planner-menu></div>
      <section class="schedule-planner-context-menu${anchoredClass}" role="menu" aria-label="Planner quick actions"${anchorStyle}>
        ${headingMarkup}
        <div class="schedule-planner-menu-actions" role="group" aria-label="Add activity">
          ${quickActions
            .map(
              (action) => `
                <button type="button" class="schedule-planner-menu-button is-${escapeHtml(getSchedulePlannerTone(action))}" data-schedule-quick-add="${escapeHtml(action.key)}" data-schedule-quick-add-date="${escapeHtml(dateValue)}" role="menuitem" tabindex="-1">
                  <span aria-hidden="true"></span>
                  ${escapeHtml(action.label)}
                </button>
              `
            )
            .join("")}
        </div>
        <div class="schedule-planner-menu-tools" role="group" aria-label="Day actions">
          <button type="button" data-open-schedule-day-note="${escapeHtml(dateValue)}" role="menuitem" tabindex="-1">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10l6-6V5a2 2 0 0 0-2-2Z"/><path d="M15 21v-4a2 2 0 0 1 2-2h4"/></svg>
            ${isBatch ? `${noteLabel} for this day` : noteLabel}
          </button>
          <button type="button" data-schedule-paste-to-date="${escapeHtml(dateValue)}" ${pasteDisabled} role="menuitem" tabindex="-1">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 12h6m-6 4h6"/></svg>
            ${pasteLabel}
          </button>
          ${isBatch ? `
            <button type="button" data-schedule-delete-selected-days ${hasSelectedPlans ? "" : "disabled"} role="menuitem" tabindex="-1">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18m-2 0-.8 14H5.8L5 6m4 0V3h6v3m-5 4v6m4-6v6"/></svg>
              Delete plans
            </button>` : ""}
        </div>
      </section>
    `;
  }

  return { renderPlannerContextMenu, renderPlannerNoteOverlay };
}
