import {
  scheduleEventTypes,
  formatScheduleDateValue,
  parseScheduleDateValue,
  scheduleMainEventPriority,
} from "./schedule-state.mjs";
import { getScheduleMainEvent, formatScheduleMonthName, formatScheduleBlockSummary } from "./schedule-selectors.mjs";
import {
  getSchedulePlannerTone,
  scheduleOtherColors,
  normalizeScheduleOtherColor,
  sortSchedulePlannerEvents,
} from "./events.mjs";
import { renderScheduleWeek, bindWeekNotePreviews } from "./schedule-week.mjs";
import { createSchedulePlannerOverlays } from "./schedule-overlays.mjs";

function defaultEscapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatSchedulePlannerWeekday(date) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
  }).format(date);
}

function getScheduleDateLabel(dateValue) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parseScheduleDateValue(dateValue));
}

const plannerMenuDateFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long", day: "numeric", month: "long",
});

function getScheduleLegendTypes(events = []) {
  return Array.from(new Set(events.map((event) => event.type)))
    .filter((type) => scheduleEventTypes[type])
    .sort((typeA, typeB) => (scheduleMainEventPriority[typeA] ?? 99) - (scheduleMainEventPriority[typeB] ?? 99));
}

function defaultSelectedDayContext() {
  return {
    sessionSnapshot: { hasSession: false, blocks: [], minutes: 0 },
    periodizationLabel: "",
    matchDayLabel: "",
    phaseSummary: "",
  };
}

function defaultIsSessionEvent(event = {}) {
  const title = String(event.title || "").toLowerCase();
  return event.type === "training" || title.includes("training");
}

export function createScheduleWorkspaceRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const getNow = typeof options.getNow === "function" ? options.getNow : () => new Date();

  function renderOverviewLegend(events = []) {
    const types = getScheduleLegendTypes(events);
    if (!types.length) {
      return "";
    }
    return `
    <div class="schedule-overview-legend" aria-label="Calendar colour legend">
      ${types
        .map((type) => {
          const eventType = scheduleEventTypes[type];
          return `
<span class="schedule-overview-legend-item is-main-${escapeHtml(eventType.tone)}">
<i aria-hidden="true"></i>
${escapeHtml(eventType.label)}
</span>
`;
        })
        .join("")}
    </div>
  `;
  }

  function getScheduleMonthDates(year, monthIndex) {
    const monthLength = new Date(year, monthIndex + 1, 0).getDate();
    return Array.from({ length: monthLength }, (_, index) => new Date(year, monthIndex, index + 1));
  }

  function inferPlannerTone(events = []) {
    const mainEvent = getScheduleMainEvent(events);
    return mainEvent ? scheduleEventTypes[mainEvent.type]?.tone || "training" : "";
  }

  function formatNotePreview(note = "") {
    return String(note).replace(/\s+/g, " ").trim();
  }

  function getPlannerMonthCountForWidth(width = 0) {
    const cleanWidth = Number(width) || 0;
    if (cleanWidth >= 1180) {
      return 4;
    }
    if (cleanWidth >= 820) {
      return 3;
    }
    return 2;
  }

  function getPlannerMonthCount(context = {}) {
    const explicitCount = Number(context.plannerMonthCount);
    if ([2, 3, 4].includes(explicitCount)) {
      return explicitCount;
    }
    const gridWidth = Number(context.ui?.schedulePlannerGrid?.clientWidth) || 0;
    const boardWidth = Number(context.ui?.schedulePlannerGrid?.parentElement?.clientWidth) || 0;
    const workspaceWidth = Number(context.ui?.scheduleWorkspace?.clientWidth) || 0;
    return getPlannerMonthCountForWidth(gridWidth || boardWidth || workspaceWidth);
  }

  function renderPlannerEventChip(event, canEdit, isPlannerEditing = false, selectedPlannerEventIds = [], canReorder = false, isCut = false) {
    const tone = getSchedulePlannerTone(event);
    const colorStyle = event.type === "other"
      ? ` style="--schedule-other-color:${scheduleOtherColors[normalizeScheduleOtherColor(event.color)]}"`
      : "";
    const eventMeta = [event.time, event.note].filter(Boolean).join(" · ");
    const isSelected = selectedPlannerEventIds instanceof Set
      ? selectedPlannerEventIds.has(event.id)
      : selectedPlannerEventIds.includes?.(event.id);
    if (isPlannerEditing && canEdit) {
      return `
        <form class="schedule-planner-edit" data-schedule-planner-edit-event="${escapeHtml(event.id)}">
          <input name="plannerTitle" type="text" autocomplete="off" value="${escapeHtml(event.title)}" aria-label="Edit ${escapeHtml(event.title)}" />
        </form>
      `;
    }
    return `
      <button type="button" class="schedule-planner-event-chip${isCut ? " is-cut" : ""} is-${escapeHtml(tone)}${canEdit ? " can-drag" : ""}${isSelected ? " is-selected" : ""}" data-planner-event-id="${escapeHtml(event.id)}" aria-pressed="${isSelected ? "true" : "false"}" draggable="false" title="${escapeHtml(event.title)}"${canReorder ? ' aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"' : ""}${colorStyle}>
        <span>
          <strong>${escapeHtml(event.title)}</strong>
          ${eventMeta ? `<small>${escapeHtml(eventMeta)}</small>` : ""}
        </span>
      </button>
    `;
  }

  function renderPlannerDay(context, date) {
    const { state, getEventsForDate, getVisibleEvents = (events) => events, canEdit } = context;
    const dateValue = formatScheduleDateValue(date);
    const selectedDateValue = state?.selectedDate || "";
    const todayValue = formatScheduleDateValue(getNow());
    const allEvents = getEventsForDate(dateValue);
    const events = sortSchedulePlannerEvents(getVisibleEvents(allEvents));
    const plannerEditingEventId = context.plannerEditingEventId || "";
    const plannerEditingDate = context.plannerEditingDate || "";
    const selectedPlannerEventIds = context.selectedPlannerEventIds || (context.selectedPlannerEventId ? [context.selectedPlannerEventId] : []);
    const dayNote = state?.dayNotes?.[dateValue] || "";
    const mainTone = inferPlannerTone(events);
    const eventToneClass = mainTone ? ` is-main-${mainTone}` : "";
    const markedDates = context.selectedPlannerDates;
    const isMarked = markedDates?.has(dateValue) ?? false;
    const isSelected = markedDates?.size ? isMarked : dateValue === selectedDateValue;
    const isToday = dateValue === todayValue;
    const weekdayLabel = formatSchedulePlannerWeekday(date);
    const weekday = date.getDay();
    const eventMarkup = events.length
      ? events
          .map((event) =>
            renderPlannerEventChip(event, canEdit, event.id === plannerEditingEventId, selectedPlannerEventIds,
              canEdit && events.length > 1, context.cutEventIds?.has(event.id))
          )
          .join("")
      : "";
    const addForm = canEdit && plannerEditingDate === dateValue
      ? `
        <form class="schedule-planner-add" data-schedule-planner-add-date="${escapeHtml(dateValue)}">
          <input name="plannerTitle" type="text" autocomplete="off" aria-label="Add plan for ${escapeHtml(getScheduleDateLabel(dateValue))}" />
        </form>
      `
      : "";
    const noteButton = dayNote
      ? `
        <button
          type="button"
          class="schedule-planner-note-indicator"
          data-open-schedule-day-note="${escapeHtml(dateValue)}"
          data-note-preview="${escapeHtml(formatNotePreview(dayNote))}"
          aria-label="Open note for ${escapeHtml(getScheduleDateLabel(dateValue))}"
        >i</button>
      `
      : "";
    return `
      <article class="schedule-planner-day${context.cutDates?.has(dateValue) ? " is-cut" : ""}${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}${dayNote ? " has-note" : ""}${events.length ? ` has-events${eventToneClass}` : ""}" data-schedule-date="${escapeHtml(dateValue)}" data-weekday="${weekday}" title="${escapeHtml(canEdit ? "Click to select. Double-click to add/edit. Right-click for quick actions." : getScheduleDateLabel(dateValue))}">
        <button type="button" class="schedule-planner-date" data-schedule-date="${escapeHtml(dateValue)}" aria-label="${escapeHtml(getScheduleDateLabel(dateValue))}"${canEdit ? ` aria-pressed="${isMarked}"` : ""}>
          <span>${escapeHtml(weekdayLabel)}</span>
          <strong>${date.getDate()}</strong>
        </button>
        <div class="schedule-planner-events">
          ${eventMarkup}
          ${addForm}
        </div>
        ${noteButton}
      </article>
    `;
  }

  function renderPlannerMonth(context, monthDate) {
    const monthLabel = formatScheduleMonthName(monthDate);
    const dates = getScheduleMonthDates(monthDate.getFullYear(), monthDate.getMonth());
    const monthEvents = context.getVisibleMonthEvents(monthDate.getFullYear(), monthDate.getMonth());
    return `
      <article class="schedule-planner-month">
        <header>
          <h3>${escapeHtml(monthLabel)}</h3>
          ${renderOverviewLegend(monthEvents)}
        </header>
        <div class="schedule-planner-days">
          ${dates.map((date) => renderPlannerDay(context, date)).join("")}
        </div>
      </article>
    `;
  }

  function renderEventCard(context, event, isAdmin, dayContext = null) {
    const eventType = scheduleEventTypes[event.type] ?? scheduleEventTypes.training;
    const isSessionEvent =
      typeof context.isSessionEvent === "function" ? context.isSessionEvent : defaultIsSessionEvent;
    const formatBlockSummary =
      typeof context.formatBlockSummary === "function" ? context.formatBlockSummary : formatScheduleBlockSummary;
    const safeDayContext = dayContext || defaultSelectedDayContext();
    const isLinkedSession = Boolean(safeDayContext.sessionSnapshot?.hasSession && isSessionEvent(event));
    const sessionSummary = isLinkedSession
      ? formatBlockSummary(safeDayContext.sessionSnapshot.blocks.length, safeDayContext.sessionSnapshot.minutes)
      : "";
    const titleBase = String(event.title || eventType.label);
    const eventTitle =
      isLinkedSession && !titleBase.includes(`(${sessionSummary})`) ? `${titleBase} (${sessionSummary})` : titleBase;
    const eventMeta = isLinkedSession
      ? [event.time, safeDayContext.matchDayLabel || safeDayContext.periodizationLabel].filter(Boolean).join(" · ")
      : [event.time, eventType.label].filter(Boolean).join(" · ");
    const eventDetails = [event.note, isLinkedSession ? safeDayContext.phaseSummary : ""].filter(Boolean).join(" · ");
    const controls = isAdmin
      ? `
      <div class="schedule-event-actions">
        <button type="button" data-edit-schedule-event="${escapeHtml(event.id)}" aria-label="Edit ${escapeHtml(event.title)}">Edit</button>
        <button type="button" data-remove-schedule-event="${escapeHtml(event.id)}" aria-label="Remove ${escapeHtml(event.title)}">×</button>
      </div>
    `
      : "";
    return `
    <article class="schedule-event-card is-${escapeHtml(eventType.tone)}">
      <div>
        <strong>${escapeHtml(eventTitle)}</strong>
        ${eventMeta ? `<span>${escapeHtml(eventMeta)}</span>` : ""}
        ${eventDetails ? `<p>${escapeHtml(eventDetails)}</p>` : ""}
      </div>
      ${controls}
    </article>
  `;
  }

  function renderDayInsights(context, dateValue, selectedEvents = []) {
    const dayContext = context.getSelectedDayContext?.(dateValue) || defaultSelectedDayContext();
    const canCreateSession = Boolean(context.canCreateSession);
    const sessionAction = dayContext.sessionSnapshot.hasSession ? "Open Session" : canCreateSession ? "Create Session" : "Open Sessions";
    return `
    <section class="schedule-day-ops${selectedEvents.length ? " is-compact" : ""}">
      <div class="schedule-day-link-actions">
        <button type="button" data-schedule-open-session-date="${escapeHtml(dateValue)}" data-schedule-create-session="${dayContext.sessionSnapshot.hasSession ? "false" : "true"}">${escapeHtml(sessionAction)}</button>
        <button type="button" data-schedule-open-periodization-date="${escapeHtml(dateValue)}">Open Periodization</button>
      </div>
    </section>
  `;
  }

  function getPlannerLabel(state, monthCount = 3) {
    if (!state) {
      return "Planner";
    }
    const startDate = new Date(state.selectedYear, state.selectedMonthIndex, 1);
    const endDate = new Date(state.selectedYear, state.selectedMonthIndex + Math.max(1, monthCount) - 1, 1);
    return `${formatScheduleMonthName(startDate)} - ${formatScheduleMonthName(endDate)}`;
  }

  function renderTeamIdentity(ui, identity = {}) {
    const { teamName = "Football Science", logoUrl, logoInitials } = identity;
    if (ui.scheduleTeamName && ui.scheduleTeamName.textContent !== teamName) {
      ui.scheduleTeamName.textContent = teamName;
    }
    const mark = ui.scheduleTeamMark;
    const logo = mark?.querySelector("img");
    const initials = mark?.querySelector("strong");
    if (!logo || !initials) return;
    initials.textContent = logoInitials || teamName.split(/\s+/).map((word) => word[0]).join("").slice(0, 3).toUpperCase();
    if (logo.getAttribute("src") === (logoUrl || null)) return;

    logo.hidden = !logoUrl;
    initials.hidden = Boolean(logoUrl);
    mark.classList.toggle("has-logo", Boolean(logoUrl));
    if (logoUrl) {
      logo.onerror = () => {
        logo.hidden = true;
        initials.hidden = false;
        mark.classList.remove("has-logo");
      };
      logo.src = logoUrl;
    } else {
      logo.removeAttribute("src");
    }
  }

  function renderWorkspace(context) {
    const { ui, state, clipboard, editingEventId, dayPanelMode, canEdit } = context;
    if (
      !state ||
      !ui?.scheduleWorkspace ||
      !ui.scheduleMonthTitle ||
      !ui.schedulePlannerGrid
    ) {
      return;
    }

    const selectedDateValue = state.selectedDate;
    const plannerMonthCount = getPlannerMonthCount(context);
    const isEditingDay = dayPanelMode === "edit" && canEdit;
    const editingEvent = state.events.find((event) => event.id === editingEventId) ?? null;

    ui.scheduleWorkspace?.classList.add("is-planner-view");
    renderTeamIdentity(ui, context.teamIdentity);
    if (ui.scheduleWeek) {
      const week = Boolean(context.weekOpen);
      const layout = ui.schedulePlannerGrid.closest(".schedule-layout");
      layout.hidden = week;
      ui.scheduleWeek.hidden = !week;
      if (ui.scheduleView) {
        ui.scheduleView.value = week ? "week" : "month";
        ui.scheduleView.disabled = Boolean(context.plannerNoteDate || context.plannerEditingDate ||
          context.plannerEditingEventId || context.plannerMenu?.other);
      }
      ui.schedulePrevMonthButton?.setAttribute("aria-label", week ? "Previous week" : "Previous month");
      ui.scheduleNextMonthButton?.setAttribute("aria-label", week ? "Next week" : "Next month");
      if (week) {
        const result = renderScheduleWeek(state, { ...context.weekSources, getEventsForDate: context.getEventsForDate }, escapeHtml);
        ui.scheduleMonthTitle.textContent = result.range;
        ui.scheduleWeek.innerHTML = result.html + renderPlannerNoteOverlay(context);
        if (!context.plannerNoteDate) bindWeekNotePreviews(ui.scheduleWeek, state.dayNotes);
        return;
      }
      ui.scheduleWeek.replaceChildren();
    }
    const monthLabel = getPlannerLabel(state, plannerMonthCount);
    if (ui.scheduleMonthTitle.textContent !== monthLabel) ui.scheduleMonthTitle.textContent = monthLabel;
    ui.scheduleMonthTitle.hidden = false;
    ui.schedulePlannerGrid.hidden = false;
    ui.schedulePlannerGrid.dataset.months = String(plannerMonthCount);
    ui.schedulePlannerGrid.dataset.multiDay = String(canEdit && context.selectedPlannerDates?.size > 1);
    ui.schedulePlannerGrid.style?.setProperty?.("--schedule-planner-months", String(plannerMonthCount));

    if (ui.scheduleEventDate) {
      ui.scheduleEventDate.value = editingEvent?.date ?? selectedDateValue;
    }
    if (ui.scheduleEventTime) {
      ui.scheduleEventTime.value = editingEvent?.time ?? "";
    }
    if (ui.scheduleEventType) {
      ui.scheduleEventType.value = editingEvent?.type ?? "training";
    }
    if (ui.scheduleEventTitle) {
      ui.scheduleEventTitle.value = editingEvent?.title ?? "";
    }
    if (ui.scheduleEventNote) {
      ui.scheduleEventNote.value = editingEvent?.note ?? "";
    }
    if (ui.scheduleEventSubmitButton) {
      ui.scheduleEventSubmitButton.textContent = editingEvent ? "Save Plan" : "Add Plan";
    }
    if (ui.scheduleEventCancelButton) {
      ui.scheduleEventCancelButton.hidden = !editingEvent;
    }
    if (ui.scheduleSelectedDateLabel) {
      ui.scheduleSelectedDateLabel.textContent = getScheduleDateLabel(selectedDateValue);
    }
    if (ui.scheduleDayCard) {
      ui.scheduleDayCard.hidden = true;
      ui.scheduleDayCard.classList.toggle("is-admin-view", canEdit);
      ui.scheduleDayCard.classList.toggle("is-editing-view", isEditingDay);
      ui.scheduleDayCard.classList.toggle("is-readonly-view", !isEditingDay);
    }
    if (ui.scheduleDayEyebrow) {
      ui.scheduleDayEyebrow.textContent = isEditingDay ? "Edit Day" : "Selected Day";
    }
    if (ui.scheduleEditDayButton) {
      ui.scheduleEditDayButton.hidden = !canEdit;
      ui.scheduleEditDayButton.setAttribute("aria-pressed", String(isEditingDay));
      ui.scheduleEditDayButton.setAttribute("aria-label", isEditingDay ? "Close edit mode" : "Edit selected day");
    }
    if (ui.scheduleAdminActions) {
      ui.scheduleAdminActions.hidden = !isEditingDay;
    }
    if (ui.scheduleEventForm) {
      ui.scheduleEventForm.hidden = !isEditingDay;
      ui.scheduleEventForm.setAttribute("aria-hidden", String(!isEditingDay));
    }
    if (ui.schedulePasteDayButton) {
      ui.schedulePasteDayButton.disabled = !clipboard;
    }
    if (ui.scheduleCopyDayButton) {
      ui.scheduleCopyDayButton.disabled = !state.dayNotes?.[selectedDateValue] && !context.getEventsForDate(selectedDateValue).length;
    }

    ui.schedulePlannerGrid.innerHTML = `${Array.from({ length: plannerMonthCount }, (_, index) =>
      renderPlannerMonth(context, new Date(state.selectedYear, state.selectedMonthIndex + index, 1))
    ).join("")}${renderPlannerContextMenu(context)}${renderPlannerNoteOverlay(context)}`;

    const selectedEvents = context.getEventsForDate(selectedDateValue);
    const selectedDayContext = context.getSelectedDayContext?.(selectedDateValue) || defaultSelectedDayContext();
    if (ui.scheduleEventList) {
      ui.scheduleEventList.innerHTML = selectedEvents.length
        ? selectedEvents.map((event) => renderEventCard(context, event, isEditingDay, selectedDayContext)).join("")
        : `<p class="schedule-empty-state">No plans on this day yet.</p>`;
    }
    if (ui.scheduleDayInsights) {
      ui.scheduleDayInsights.innerHTML = renderDayInsights(context, selectedDateValue, selectedEvents);
    }
  }

  const { renderPlannerContextMenu, renderPlannerNoteOverlay } = createSchedulePlannerOverlays({
    escapeHtml, getScheduleDateLabel, plannerMenuDateFormat,
  });

  return Object.freeze({
    getPlannerLabel,
    getPlannerMonthCountForWidth,
    renderDayInsights,
    renderEventCard,
    renderOverviewLegend,
    renderPlannerDay,
    renderPlannerMonth,
    renderWorkspace,
  });
}
