import {
  formatScheduleDateValue,
  parseScheduleDateValue,
  scheduleEventTypes,
  scheduleMainEventPriority,
} from "./schedule-state.mjs";
import {
  getScheduleMonthGridDates,
  getSchedulePlannerTone,
  normalizeScheduleOtherColor,
  scheduleOtherColors,
  sortSchedulePlannerEvents,
} from "./events.mjs";

import { renderScheduleWeek } from "./schedule-week.mjs";

function defaultEscapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatScheduleMonthLabel(date) {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
  }).format(date);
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

function defaultFormatBlockSummary(blockCount, minutes = 0) {
  const blockLabel = `${blockCount} block${blockCount === 1 ? "" : "s"}`;
  return minutes ? `${blockLabel} / ${minutes} min` : blockLabel;
}

function defaultIsSessionEvent(event = {}) {
  const title = String(event.title || "").toLowerCase();
  return event.type === "training" || title.includes("training");
}

export function createScheduleWorkspaceRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const getPeriodizationDay =
    typeof options.getPeriodizationDay === "function" ? options.getPeriodizationDay : () => ({});
  const getPeriodizationDayScheduleLabel =
    typeof options.getPeriodizationDayScheduleLabel === "function"
      ? options.getPeriodizationDayScheduleLabel
      : () => "";
  const getNow = typeof options.getNow === "function" ? options.getNow : () => new Date();

  function renderEventPill(event) {
    const eventType = scheduleEventTypes[event.type] ?? scheduleEventTypes.training;
    return `
    <span class="schedule-event-pill is-${escapeHtml(eventType.tone)}">
      ${event.time ? `<small>${escapeHtml(event.time)}</small>` : ""}
      ${escapeHtml(event.title)}
    </span>
  `;
  }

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

  function renderMonthDay(context, date, isCompact = false, visibleMonthIndex = context.state?.selectedMonthIndex) {
    const { state, getEventsForDate, getVisibleEvents = (events) => events } = context;
    if (!state) {
      return "";
    }
    const dateValue = formatScheduleDateValue(date);
    const selectedDateValue = state.selectedDate;
    const todayValue = formatScheduleDateValue(getNow());
    const isCurrentMonth = date.getMonth() === visibleMonthIndex;
    const canHighlight = !isCompact || isCurrentMonth;
    const isSelected = canHighlight && dateValue === selectedDateValue;
    const isToday = canHighlight && dateValue === todayValue;
    const allEvents = getEventsForDate(dateValue);
    const events = getVisibleEvents(allEvents);
    const mainEvent = getMainEvent(events);
    const mainTone = mainEvent ? scheduleEventTypes[mainEvent.type]?.tone || "training" : "";
    const eventToneClass = mainTone ? ` is-main-${mainTone}` : "";
    const ariaLabel = getScheduleDateLabel(dateValue);

    if (isCompact) {
      if (!isCurrentMonth) {
        return `<span class="schedule-overview-day-spacer" aria-hidden="true"></span>`;
      }
      const compactTitle = context.canEdit ? `${ariaLabel}. Click to select. Double-click to edit.` : `${ariaLabel}. Click to select.`;
      return `
      <button
        type="button"
        class="schedule-overview-day${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}${events.length ? ` has-events${eventToneClass}` : ""}"
        data-schedule-date="${escapeHtml(dateValue)}"
        aria-label="${escapeHtml(ariaLabel)}"
        title="${escapeHtml(compactTitle)}"
      >
        <span>${date.getDate()}</span>
      </button>
    `;
    }

    const visibleEvents = mainEvent ? renderEventPill(mainEvent) : "";
    const overflow = events.length > 1 ? `<span class="schedule-more-pill">+${events.length - 1}</span>` : "";
    return `
    <button
      type="button"
      class="schedule-day-button${isCurrentMonth ? "" : " is-muted"}${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}${events.length ? ` has-events${eventToneClass}` : ""}"
      data-schedule-date="${escapeHtml(dateValue)}"
      aria-label="${escapeHtml(ariaLabel)}"
      title="${escapeHtml(context.canEdit ? `${ariaLabel}. Click to select. Double-click to edit.` : `${ariaLabel}. Click to select.`)}"
    >
      <span class="schedule-day-number">${date.getDate()}</span>
      <span class="schedule-day-events">${visibleEvents}${overflow}</span>
    </button>
  `;
  }

  function getMainEvent(events = []) {
    return [...events].sort((a, b) => {
      const priorityA = scheduleMainEventPriority[a.type] ?? 99;
      const priorityB = scheduleMainEventPriority[b.type] ?? 99;
      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }
      return `${a.time || "99:99"} ${a.title}`.localeCompare(`${b.time || "99:99"} ${b.title}`);
    })[0];
  }

  function renderOverviewMonth(context, monthDate) {
    const monthLabel = formatScheduleMonthLabel(monthDate);
    const dates = getScheduleMonthGridDates(monthDate.getFullYear(), monthDate.getMonth());
    const monthEvents = context.getVisibleMonthEvents(monthDate.getFullYear(), monthDate.getMonth());
    return `
    <article class="schedule-overview-month">
      <header>
        <h3>${escapeHtml(monthLabel)}</h3>
      </header>
      <div class="schedule-overview-weekdays" aria-hidden="true">
        <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
      </div>
      <div class="schedule-overview-days">
        ${dates.map((date) => renderMonthDay(context, date, true, monthDate.getMonth())).join("")}
      </div>
      ${renderOverviewLegend(monthEvents)}
    </article>
  `;
  }

  function getScheduleMonthDates(year, monthIndex) {
    const monthLength = new Date(year, monthIndex + 1, 0).getDate();
    return Array.from({ length: monthLength }, (_, index) => new Date(year, monthIndex, index + 1));
  }

  function inferPlannerTone(events = []) {
    const mainEvent = getMainEvent(events);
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
    const monthLabel = formatScheduleMonthLabel(monthDate);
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

  function renderEventCard(context, event, isAdmin, dayContext = null) {
    const eventType = scheduleEventTypes[event.type] ?? scheduleEventTypes.training;
    const isSessionEvent =
      typeof context.isSessionEvent === "function" ? context.isSessionEvent : defaultIsSessionEvent;
    const formatBlockSummary =
      typeof context.formatBlockSummary === "function" ? context.formatBlockSummary : defaultFormatBlockSummary;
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

  function getOverviewLabel(state) {
    if (!state) {
      return "Season Overview";
    }
    const startDate = new Date(state.selectedYear, state.selectedMonthIndex, 1);
    const endDate = new Date(state.selectedYear, state.selectedMonthIndex + state.overviewSpan - 1, 1);
    return `${formatScheduleMonthLabel(startDate)} - ${formatScheduleMonthLabel(endDate)}`;
  }

  function getPlannerLabel(state, monthCount = 3) {
    if (!state) {
      return "Planner";
    }
    const startDate = new Date(state.selectedYear, state.selectedMonthIndex, 1);
    const endDate = new Date(state.selectedYear, state.selectedMonthIndex + Math.max(1, monthCount) - 1, 1);
    return `${formatScheduleMonthLabel(startDate)} - ${formatScheduleMonthLabel(endDate)}`;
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

    ui.scheduleWorkspace?.classList.remove("is-overview-view");
    ui.scheduleWorkspace?.classList.add("is-planner-view");
    renderTeamIdentity(ui, context.teamIdentity);
    if (ui.scheduleWeek) {
      const week = Boolean(context.weekOpen);
      const layout = ui.schedulePlannerGrid.closest(".schedule-layout");
      layout.hidden = week;
      ui.scheduleWeek.hidden = !week;
      for (const button of ui.scheduleModes) {
        button.setAttribute("aria-pressed", String(button.dataset.scheduleMode === (week ? "week" : "month")));
        button.disabled = Boolean(context.plannerNoteDate || context.plannerEditingDate ||
          context.plannerEditingEventId || context.plannerMenu?.other);
      }
      ui.schedulePrevMonthButton?.setAttribute("aria-label", week ? "Previous week" : "Previous month");
      ui.scheduleNextMonthButton?.setAttribute("aria-label", week ? "Next week" : "Next month");
      if (week) {
        const result = renderScheduleWeek(state, { ...context.weekSources, getEventsForDate: context.getEventsForDate }, escapeHtml);
        ui.scheduleMonthTitle.textContent = result.range;
        ui.scheduleWeek.innerHTML = result.html;
        // Read-only thumbnails must not pick up the theme or focus behavior of editor buttons.
        for (const marker of ui.scheduleWeek.querySelectorAll('.schedule-week-picture [role="button"]')) {
          marker.removeAttribute("role");
          marker.removeAttribute("aria-pressed");
          marker.removeAttribute("tabindex");
        }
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

  return Object.freeze({
    getMonthGridDates: getScheduleMonthGridDates,
    getOverviewLabel,
    getPlannerLabel,
    getPlannerMonthCountForWidth,
    renderDayInsights,
    renderEventCard,
    renderEventPill,
    renderMonthDay,
    renderOverviewLegend,
    renderOverviewMonth,
    renderPlannerDay,
    renderPlannerMonth,
    renderWorkspace,
  });
}
