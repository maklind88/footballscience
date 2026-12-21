import {
  dayBlockRows,
  renderFold,
  sessionPlanSummary,
  renderDayNavigation,
  renderFeedback,
} from "./periodization-day-details.mjs";
import {
  normalizePeriodizationMultiValue,
  periodizationMonthNames,
} from "./periodization-state.mjs";
import { renderEditForm } from "./periodization-edit-form.mjs";
import { insightFold } from "./periodization-insights.mjs";
import { getIsoWeekNumber, renderDayReview } from "./periodization-review.mjs";
import { renderSessionOrder } from "./periodization-session-order.mjs";
import { isTrainingDay } from "./periodization-reuse.mjs";
import { gameModelSubPhases } from "../game-model/catalog.mjs";
import { createPeriodizationFields } from "./periodization-fields.mjs";
import { createPeriodizationWeekCards } from "./periodization-week-cards.mjs";

const subPhaseIdByLabel = new Map(gameModelSubPhases.map(({ id, label }) => [label, id]));
const legacyCombinedSubPhases = new Map([
  ["High Press vs GK & High Press", ["High Press vs GK", "High Press"]],
  ["Throw Ins (Off & Def)", ["Throw Ins (Off)", "Throw Ins (Def)"]],
]);

function defaultEscapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function addCalendarDays(date, days) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + days);
  return nextDate;
}

function getFirstWeekMondayForMonth(year, monthIndex) {
  const firstDay = new Date(year, monthIndex, 1);
  const offset = (firstDay.getDay() + 6) % 7;
  return addCalendarDays(firstDay, -offset);
}

function getLastSundayForMonth(year, monthIndex) {
  const lastDay = new Date(year, monthIndex + 1, 0);
  const offset = (7 - lastDay.getDay()) % 7;
  return addCalendarDays(lastDay, offset);
}

export function createPeriodizationRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const formatDateValue = typeof options.formatDateValue === "function" ? options.formatDateValue : () => "";
  const parseDateValue = typeof options.parseDateValue === "function" ? options.parseDateValue : (dateValue) => new Date(dateValue);
  const getState = typeof options.getState === "function" ? options.getState : () => null;
  const getGameModelCatalog = typeof options.getGameModelCatalog === "function" ? options.getGameModelCatalog : () => null;
  const getDay = typeof options.getDay === "function" ? options.getDay : () => ({});
  const canEdit = typeof options.canEdit === "function" ? options.canEdit : () => false;
  const isOffDay = typeof options.isOffDay === "function" ? options.isOffDay : () => false;
  const getScheduleEventsForDate =
    typeof options.getScheduleEventsForDate === "function" ? options.getScheduleEventsForDate : () => [];
  const getSessionPlannerState =
    typeof options.getSessionPlannerState === "function" ? options.getSessionPlannerState : () => null;
  const getMultiSelectOpenField =
    typeof options.getMultiSelectOpenField === "function" ? options.getMultiSelectOpenField : () => "";
  const renderActionIcon = typeof options.renderActionIcon === "function" ? options.renderActionIcon : () => "";

  function getWeeksForMonth(year, monthIndex) {
    const startDate = getFirstWeekMondayForMonth(year, monthIndex);
    const endDate = getLastSundayForMonth(year, monthIndex);
    const weeks = [];
    let cursor = new Date(startDate);
    while (cursor <= endDate) {
      weeks.push(Array.from({ length: 7 }, (_, index) => addCalendarDays(cursor, index)));
      cursor = addCalendarDays(cursor, 7);
    }
    return weeks;
  }

  function getWeekDatesForDate(date) {
    const dayOffset = (date.getDay() + 6) % 7;
    const weekStart = addCalendarDays(date, -dayOffset);
    return Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index));
  }

  function getLoadTone(value) {
    const key = String(value || "").toLowerCase();
    if (key.includes("match")) return "match";
    if (key.includes("hard")) return "hard";
    if (key.includes("moderate")) return "moderate";
    if (key.includes("low")) return "low";
    if (key.includes("off")) return "off";
    return "neutral";
  }

  function getDayScheduleLabel(day) {
    if (isOffDay(day)) {
      return "OFF";
    }
    return day.daySchedule || "";
  }

  function getMatchDayLabel(value) {
    const label = String(value || "").trim();
    return label.toUpperCase() === "N/A" ? "" : label;
  }

  function getScheduledMatchTitle(dateValue, events = getScheduleEventsForDate(dateValue)) {
    const matchEvent = events.find((event) => event?.type === "match");
    return String(matchEvent?.title || "").trim();
  }

  function getMatchDayDisplayLabel(dateValue, day, events) {
    const matchTitle = getScheduledMatchTitle(dateValue, events);
    if (matchTitle) {
      return matchTitle;
    }
    return getMatchDayLabel(day.matchDay);
  }

  function renderMatchLabel(label) {
    if (!label) return "";
    const offset = /^(?:Match Day|MD)\s*([+-])\s*(\d+)$/i.exec(label);
    const text = offset ? `MD ${offset[1]}${offset[2]}` : label;
    return `<i class="periodization-day-md${offset ? " is-offset" : ""}" title="${escapeHtml(label)}">${escapeHtml(text)}</i>`;
  }

  function getPitchTone(pitchSize) {
    const key = String(pitchSize || "").toLowerCase();
    if (!key) return "empty";
    if (key.includes("gym") || key.includes("recovery")) return "gym-recovery";
    if (key === "ssg" || key.includes("small")) return "ssg";
    if (key === "msg" || key.includes("9")) return "msg";
    if (key === "bsg" || key.includes("full")) return "bsg";
    if (key === "lsg" || key.includes("large")) return "lsg";
    if (key.includes("half")) return "half-pitch";
    if (key.includes("final")) return "final-third";
    return key.replace(/[^a-z0-9]+/g, "-");
  }

  function getPitchLabel(pitchSize) {
    const tone = getPitchTone(pitchSize);
    if (tone === "bsg") return "BSG";
    if (tone === "msg") return "MSG";
    if (tone === "ssg") return "SSG";
    return pitchSize || "";
  }

  function getDayTone(day) {
    const schedule = String(day.daySchedule || "").toLowerCase();
    if (isOffDay(day)) return "off";
    if (schedule.includes("match")) return "match";
    if (schedule.includes("travel")) return "travel";
    if (schedule.includes("recovery")) return "recovery";
    return getLoadTone(day.physicalLoad);
  }

  function renderViewValue(value, fallback = "Not set") {
    if (Array.isArray(value)) {
      return value.length ? value.map(escapeHtml).join(", ") : fallback;
    }
    const text = String(value ?? "").trim();
    return text ? escapeHtml(text) : fallback;
  }

  function renderViewItem(label, value, className = "") {
    return `
    <div class="periodization-view-item ${className}">
      <span>${escapeHtml(label)}</span>
      <strong>${value}</strong>
    </div>
  `;
  }

  function hasViewValue(value) {
    if (Array.isArray(value)) {
      return value.some((item) => String(item ?? "").trim());
    }
    return Boolean(String(value ?? "").trim());
  }

  function renderViewItemIfSet(label, value, className = "") {
    return hasViewValue(value) ? renderViewItem(label, renderViewValue(value), className) : "";
  }

  function renderViewSection(title, items) {
    const content = items.filter(Boolean).join("");
    if (!content) return "";
    return `
    <section class="periodization-view-section">
      <h3>${escapeHtml(title)}</h3>
      <div class="periodization-view-list">${content}</div>
    </section>
  `;
  }

  function dayContext(date, day) {
    return ["Week " + getIsoWeekNumber(date), day.seasonPhase, date.getFullYear()].filter(Boolean).join(" · ");
  }

  function renderDayHeading(date, day, board) {
    return `<div>
      <span>${board ? escapeHtml(dayContext(date, day)) : "Training Day"}</span>
      <h2>${escapeHtml(date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}</h2>
    </div>`;
  }

  function renderDaySummary(day, matchDayLabel, week, board) {
    const activity = getDayScheduleLabel(day);
    const meter = renderLoadMeter(day.physicalLoad, "is-large");
    const pitch = getPitchLabel(day.pitchSize);
    const type = String(day.sessionType || "").trim();
    const sessionType = board && type.toLowerCase() !== activity.toLowerCase() ? type : "";
    const title = `<strong>${escapeHtml(activity || sessionType)}</strong>`;
    return `
      <div class="periodization-day-view-hero">
        ${!board || activity || matchDayLabel || sessionType ? `<div class="pv-schedule">
          <span>Day schedule</span>
          ${board ? `<div class="pv-identity">${title}${renderMatchLabel(matchDayLabel)}</div>` : title}
          ${activity && sessionType ? `<small>${escapeHtml(sessionType)}</small>` : ""}
        </div>` : ""}
        ${!board || meter ? `<div class="periodization-view-load"><span>Physical load</span>${meter}</div>` : ""}
        ${!board || pitch ? `<div class="periodization-view-pitch"><span>Pitch size</span>
          <strong>${pitch ? renderPitchIcon(day.pitchSize) + escapeHtml(pitch) : "Not set"}</strong></div>` : ""}
        <div class="periodization-view-microcycle">
          ${board ? `<span title="Microcycle">${escapeHtml(week.rangeLabel)}</span>`
            : `<span>Microcycle</span><strong>${escapeHtml(week.rangeLabel)}</strong>`}
          ${renderMicrocycleLoadRail(week)}
        </div>
      </div>
    `;
  }

  function renderDayViewPanel(dateValue, { isOverlay = false, board = false } = {}) {
    const date = parseDateValue(dateValue);
    const day = getDay(dateValue);
    const events = getScheduleEventsForDate(dateValue);
    const matchDayLabel = getMatchDayDisplayLabel(dateValue, day, events);
    const item = board ? renderViewItemIfSet : (label, value) => renderViewItem(label, renderViewValue(value));
    const microcycleModel = getMicrocycleModel(getWeekDatesForDate(date));
    const candidate = !board || options.canCheckWeekPlan?.() ? getSessionPlannerState()?.sessions?.[dateValue] : null;
    const session = candidate?.date && candidate.date !== dateValue ? null : candidate;
    const rows = dayBlockRows(day, session);
    const section = board ? renderFold : renderViewSection;
    const phases = normalizePeriodizationMultiValue(day.matchPhases);
    const subPhases = normalizePeriodizationMultiValue(day.subPhases);
    const highlightSubPhase = board && !day.mainFocus && subPhases.length > 0;
    const highlightPhase = board && !day.mainFocus && !highlightSubPhase;
    const focus = highlightSubPhase ? subPhases : highlightPhase ? phases : day.mainFocus;
    const priorities = board ? item("Tactical focus", focus, "pv-focus") + item("Nutrition plan", day.nutritionPlan) : "";
    const notes = options.getInsightsScope?.() ? insightFold(dateValue, escapeHtml, "Block reflections") : "";
    const ownNote = renderViewItemIfSet("Session Notes", day.sessionNotes);
    const planned = sessionPlanSummary(session);
    const preparation = section("Preparation", [
      item("Pre-Training Video", day.preTrainingVideo),
      item("Psychological Focus", day.psychologicalFocus),
      item("Video Notes", day.preTrainingNotes),
      item("Psychological Notes", day.psychologicalNotes),
    ]);
    const tactics = section(board ? "Tactical focus" : "Tactical Focus", [
      !highlightPhase && item("Match Phase(s)", phases),
      !highlightSubPhase && item("Sub Phase(s)", subPhases),
      item("GK Focus", day.gkFocus),
      item("Team Principles", normalizePeriodizationMultiValue(day.teamPrinciples)),
      item("Mini-Game Principles", normalizePeriodizationMultiValue(day.miniGamePrinciples)),
    ]);
    return `
    <aside class="periodization-day-panel periodization-day-view-panel${isOverlay ? " is-overlay" : ""}" aria-label="Selected training day">
      <header class="periodization-day-panel-head">
        ${renderDayHeading(date, day, board)}
        <div class="periodization-overlay-actions">
          ${board ? renderDayNavigation(date, addCalendarDays, formatDateValue, escapeHtml) : ""}
          ${board ? `<button type="button" class="periodization-overlay-icon-action" data-periodization-history="${escapeHtml(dateValue)}"
            aria-label="Change History" aria-expanded="false" aria-controls="periodizationHistory" title="Change History">${renderActionIcon("clock")}</button>` : ""}
          ${canEdit() ? `<button type="button" class="periodization-overlay-icon-action" data-periodization-edit-selected aria-label="Edit training day" title="Edit training day">${renderActionIcon("pencil")}</button>` : ""}
          ${isOverlay ? `<button type="button" class="periodization-overlay-close" data-periodization-close aria-label="Close training day">&times;</button>` : ""}
        </div>
      </header>
      ${board && canEdit() ? renderFeedback() : ""}
      ${board ? '<section id="periodizationHistory" aria-label="Change History" hidden></section>' : ""}
      ${renderDaySummary(day, matchDayLabel, microcycleModel, board)}
      <div class="periodization-day-view-grid">
        ${board ? (priorities ? `<div class="pv-priorities">${priorities}</div>` : "") : renderViewSection("Day Setup", [
          item("Season Phase", day.seasonPhase),
          item("Session Type", day.sessionType),
          item("Match Day", matchDayLabel || "Not match day"),
          item("Nutrition Plan", day.nutritionPlan),
        ])}
        ${board ? renderSessionOrder({ day, events, session, rows, escape: escapeHtml }) : ""}
        ${board ? tactics + preparation : preparation + tactics}
        ${board ? renderFold("Session Notes", [ownNote]) : renderViewSection("Training Blocks", [
          ...rows.map(row => renderViewItemIfSet("Block " + row.number, row.title)), ownNote,
        ])}
        ${notes}
        ${board ? renderDayReview({ dateValue, days: getState()?.days, escape: escapeHtml, planned, physicalLoad: day.physicalLoad }) : ""}
      </div>
    </aside>
  `;
  }

  function renderPreview(key, value) {
    if (key !== "physicalLoad" && key !== "pitchSize") return "";
    const icon = key === "physicalLoad" ? renderLoadMeter(value) : value ? renderPitchIcon(value) : "";
    const wide = key === "pitchSize" && String(value || "").length > 7;
    return `<span class="pe-preview${wide ? " is-wide" : ""}" aria-hidden="true">${icon}</span>`;
  }

  function renderEditContext(model, dateValue, day) {
    const total = dateValue ? String(model.totalLoad) : `${model.totalLoad} load`;
    const metrics = `
      ${renderMicrocycleMetric(dateValue ? "Weekly load" : "Load", model.activeDays.length ? total : "Recovery")}
      ${renderMicrocycleMetric(dateValue ? "Highest" : "Peak", model.peakLoad ? getLoadScoreLabel(model.peakLoad) : "")}
      ${renderMicrocycleMetric(dateValue ? "Weekly focus" : "Focus", model.focusLabel || model.subFocusLabel)}`;
    if (!dateValue) return renderMicrocycleMetric("Week", model.rangeLabel) + metrics + renderMicrocycleLoadRail(model);
    return renderDaySummary(day, getMatchDayDisplayLabel(dateValue, day), model, true)
      + `<div class="pe-week" role="group" aria-label="Weekly summary">${metrics}</div>`;
  }

  function refreshEditPreview(input) {
    const key = input.dataset.periodizationField;
    if (key !== "physicalLoad" && key !== "pitchSize") return;
    const icon = input.nextElementSibling;
    if (icon?.matches(".pe-preview")) icon.outerHTML = renderPreview(key, input.value);
  }

  function refreshEditSummary(field, key) {
    const panel = field.closest(".periodization-coach-edit");
    if (!panel) return;
    refreshEditPreview(field);
    const date = panel.dataset.editDate;
    if (key === "seasonPhase") {
      panel.querySelector(".periodization-day-panel-head > div:first-child > span").textContent = dayContext(parseDateValue(date), getDay(date));
    }
    if (["physicalLoad", "pitchSize", "daySchedule", "sessionType", "matchDay", "matchPhases", "subPhases"].includes(key)) {
      const week = getWeekDatesForDate(parseDateValue(date));
      panel.querySelector(".periodization-edit-context").innerHTML = renderEditContext(getMicrocycleModel(week), date, getDay(date));
    }
    const trigger = panel.querySelector(`[data-periodization-multi-toggle="${key}"]`);
    if (trigger) {
      const values = normalizePeriodizationMultiValue(getDay(date)[key]);
      trigger.classList.toggle("has-value", Boolean(values.length));
      trigger.setAttribute("aria-description", values.join(", "));
      trigger.querySelector(".periodization-multi-value-list").innerHTML = renderMultiValues(trigger.getAttribute("aria-label"), values);
    }
  }

  function renderDayPanel(dateValue, { isOverlay = false, mode = "edit", board = false } = {}) {
    if (mode === "view" || !canEdit()) {
      return renderDayViewPanel(dateValue, { isOverlay, board });
    }
    const date = parseDateValue(dateValue);
    const day = getDay(dateValue);
    const microcycleModel = getMicrocycleModel(getWeekDatesForDate(date));
    return `
    <aside class="periodization-day-panel${isOverlay ? " is-overlay" : ""}${board ? " periodization-coach-edit" : ""}"
      ${board ? `data-edit-date="${escapeHtml(dateValue)}" id="periodization-edit-${escapeHtml(dateValue)}"` : ""} aria-label="Selected training day">
      ${renderDatalists(day)}
      ${board ? '<div class="pe-top">' : ""}
      <header class="periodization-day-panel-head">
        ${renderDayHeading(date, day, board)}
        <div class="periodization-overlay-actions">
          ${board ? `<button type="button" class="periodization-overlay-icon-action" data-periodization-reuse="${escapeHtml(dateValue)}"
            aria-label="Reuse plan" title="Reuse plan" aria-controls="periodizationReuse" aria-expanded="false"${isTrainingDay(day) ? "" : " hidden"}>${renderActionIcon("copy")}</button>` : ""}
          <button type="button" class="periodization-overlay-action" data-periodization-view-selected aria-label="View training day">${board ? renderActionIcon("eye") : ""}View</button>
          ${isOverlay ? `<button type="button" class="periodization-overlay-close" data-periodization-close aria-label="Close training day">&times;</button>` : ""}
        </div>
      </header>
      ${board ? renderFeedback() + "</div>" : ""}
      ${board ? '<section id="periodizationReuse" aria-label="Reuse plan" hidden></section>' : ""}
      <div class="periodization-edit-context">${renderEditContext(microcycleModel, board ? dateValue : null, day)}</div>
      ${renderEditForm(day, board, {
        renderSelectField, renderTextField, renderTextAreaField, getLoadTone, renderPreview,
        multi: key => renderMultiFieldForDate(key, dateValue, day),
      })}
      ${board ? `<button type="button" class="periodization-day-clear" data-periodization-clear-date="${escapeHtml(dateValue)}"
        aria-label="Clear training day" title="Clear training day">${renderActionIcon("clearBoard")}Clear training day</button>` : ""}
    </aside>
  `;
  }

  function renderDayOverlay(dateValue, mode) {
    return `
    <div class="periodization-day-overlay" data-periodization-overlay>
      ${renderDayPanel(dateValue, { isOverlay: true, mode, board: true })}
    </div>
  `;
  }

  function renderWorkspace(state, view = {}) {
    const selectedMonthName = periodizationMonthNames[state.selectedMonthIndex];
    const selectedYear = state.selectedYear;
    const weeks = getWeeksForMonth(selectedYear, state.selectedMonthIndex);
    const today = formatDateValue(new Date());
    const sessions = options.canCheckWeekPlan?.() ? getSessionPlannerState()?.sessions : null;
    return {
      selectedMonthName,
      selectedYear,
      selectedMonthIndex: state.selectedMonthIndex,
      prevDisabled: selectedYear === 1000 && state.selectedMonthIndex === 0,
      nextDisabled: selectedYear === 9999 && state.selectedMonthIndex === 11,
      bodyHtml: `
    <div class="periodization-board-grid">
      <main class="periodization-week-stack">
        ${weeks.map((week) => renderWeek(week, state.selectedMonthIndex, sessions, today)).join("")}
      </main>
    </div>
    ${view.overlayOpen ? renderDayOverlay(state.selectedDate, view.overlayMode) : ""}
  `,
    };
  }

  const {
    getCustomFieldValue, getMultiFieldOptions, getMultiFieldValue, getPrincipleOptions, getSubPhaseOptions,
    parseCustomValues, renderDatalists, renderMultiField, renderMultiFieldForDate, renderMultiOptions, renderMultiValues,
    renderOptions, renderSelectField, renderTextAreaField, renderTextField,
  } = createPeriodizationFields({
    escapeHtml, getDay, getGameModelCatalog, getMultiSelectOpenField, legacyCombinedSubPhases,
    subPhaseIdByLabel,
  });
  const {
    formatCardList, getLoadMeterModel, getLoadScore, getLoadScoreLabel, getMicrocycleModel, renderCardDetail,
    renderChip, renderDayCard, renderLoadMeter, renderMicrocycleLoadRail, renderMicrocycleMetric,
    renderPitchIcon, renderSessionSummary, renderWeek,
  } = createPeriodizationWeekCards({
    canEdit, escapeHtml, formatDateValue, getDay, getDayScheduleLabel, getDayTone, getLoadTone,
    getMatchDayLabel, getPitchLabel, getPitchTone, getScheduleEventsForDate, getScheduledMatchTitle, getState,
    isOffDay, options, parseDateValue, renderActionIcon, renderMatchLabel,
  });

  return Object.freeze({
    formatCardList,
    getCustomFieldValue,
    getDayScheduleLabel,
    getDayTone,
    getLoadMeterModel,
    getLoadScore,
    getLoadScoreLabel,
    getLoadTone,
    getMatchDayLabel,
    getMatchDayDisplayLabel,
    getScheduledMatchTitle,
    getMicrocycleModel,
    getMultiFieldOptions,
    getMultiFieldValue,
    getPitchLabel,
    getPitchTone,
    getPrincipleOptions,
    getSubPhaseOptions,
    getWeekDatesForDate,
    getWeeksForMonth,
    parseCustomValues,
    renderCardDetail,
    renderChip,
    renderDayCard,
    renderDayOverlay,
    renderDayPanel,
    renderDayViewPanel,
    renderLoadMeter,
    renderMicrocycleLoadRail,
    refreshEditPreview,
    refreshEditSummary,
    renderMultiField,
    renderMultiFieldForDate,
    renderMultiOptions,
    renderOptions,
    renderPitchIcon,
    renderSessionSummary,
    renderTextAreaField,
    renderTextField,
    renderWorkspace,
  });
}
