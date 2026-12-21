import {
  dayBlockRows,
  renderFold,
  sessionPlanSummary,
  renderDayNavigation,
  renderFeedback,
} from "./periodization-day-details.mjs";
import {
  normalizePeriodizationMultiValue,
  periodizationTeamPrinciplesBySubPhase,
  periodizationMiniGamePrinciplesBySubPhase,
  periodizationOptionLibrary,
  periodizationMonthNames,
} from "./periodization-state.mjs";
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

  function renderDaySummary(day, matchDayLabel, week, board) {
    const activity = getDayScheduleLabel(day);
    const meter = renderLoadMeter(day.physicalLoad, "is-large");
    const pitch = getPitchLabel(day.pitchSize);
    const type = String(day.sessionType || "").trim();
    const sessionType = board && type.toLowerCase() !== activity.toLowerCase() ? type : "";
    return `
      <div class="periodization-day-view-hero">
        ${!board || activity || matchDayLabel || sessionType ? `<div class="pv-schedule">
          <span>Day schedule</span>
          <strong>${escapeHtml(activity || sessionType)}</strong>
          ${activity && sessionType ? `<small>${escapeHtml(sessionType)}</small>` : ""}
          ${board ? renderMatchLabel(matchDayLabel) : ""}
        </div>` : ""}
        ${!board || meter ? `<div class="periodization-view-load"><span>Physical load</span>${meter}</div>` : ""}
        ${!board || pitch ? `<div class="periodization-view-pitch"><span>Pitch size</span>
          <strong>${pitch ? renderPitchIcon(day.pitchSize) + escapeHtml(pitch) : "Not set"}</strong></div>` : ""}
        <div class="periodization-view-microcycle">
          <span>Microcycle</span><strong>${escapeHtml(week.rangeLabel)}</strong>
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
    const focus = highlightSubPhase ? item("Sub Phase(s)", subPhases)
      : highlightPhase ? item("Match Phase(s)", phases) : item("Main Focus", day.mainFocus);
    const priorities = board ? focus + item("Nutrition Plan", day.nutritionPlan) : "";
    const notes = options.getInsightsScope?.() ? insightFold(dateValue, escapeHtml, "Block reflections") : "";
    const ownNote = renderViewItemIfSet("Session Notes", day.sessionNotes);
    const planned = sessionPlanSummary(session);
    return `
    <aside class="periodization-day-panel periodization-day-view-panel${isOverlay ? " is-overlay" : ""}" aria-label="Selected training day">
      <header class="periodization-day-panel-head">
        <div>
          <span>${board ? escapeHtml(["Week " + getIsoWeekNumber(date), day.seasonPhase, date.getFullYear()].filter(Boolean).join(" · ")) : "Training Day"}</span>
          <h2>${escapeHtml(date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}</h2>
        </div>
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
        ${section("Preparation", [
          item("Pre-Training Video", day.preTrainingVideo),
          item("Psychological Focus", day.psychologicalFocus),
          item("Video Notes", day.preTrainingNotes),
          item("Psychological Notes", day.psychologicalNotes),
        ])}
        ${section("Tactical Focus", [
          !highlightPhase && item("Match Phase(s)", phases),
          !highlightSubPhase && item("Sub Phase(s)", subPhases),
          item("GK Focus", day.gkFocus),
          item("Team Principles", normalizePeriodizationMultiValue(day.teamPrinciples)),
          item("Mini-Game Principles", normalizePeriodizationMultiValue(day.miniGamePrinciples)),
        ])}
        ${board ? renderFold("Session Notes", [ownNote]) : renderViewSection("Training Blocks", [
          ...rows.map(row => renderViewItemIfSet("Block " + row.number, row.title)), ownNote,
        ])}
        ${notes}
        ${board ? renderDayReview({ dateValue, days: getState()?.days, escape: escapeHtml, planned, physicalLoad: day.physicalLoad }) : ""}
      </div>
    </aside>
  `;
  }

  function renderDayPanel(dateValue, { isOverlay = false, mode = "edit", board = false } = {}) {
    if (mode === "view" || !canEdit()) {
      return renderDayViewPanel(dateValue, { isOverlay, board });
    }
    const date = parseDateValue(dateValue);
    const day = getDay(dateValue);
    const microcycleModel = getMicrocycleModel(getWeekDatesForDate(date));
    const subPhaseOptions = getSubPhaseOptions(day);
    const teamPrincipleOptions = getPrincipleOptions(day, periodizationTeamPrinciplesBySubPhase);
    const miniGamePrincipleOptions = getPrincipleOptions(day, periodizationMiniGamePrinciplesBySubPhase);
    return `
    <aside class="periodization-day-panel${isOverlay ? " is-overlay" : ""}" aria-label="Selected training day">
      ${renderDatalists(day)}
      <header class="periodization-day-panel-head">
        <div>
          <span>Training Day</span>
          <h2>${escapeHtml(date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}</h2>
        </div>
        <div class="periodization-overlay-actions">
          ${board ? `<button type="button" class="periodization-overlay-icon-action" data-periodization-reuse="${escapeHtml(dateValue)}"
            aria-label="Reuse plan" title="Reuse plan" aria-controls="periodizationReuse" aria-expanded="false"${isTrainingDay(day) ? "" : " hidden"}>${renderActionIcon("copy")}</button>
            <button type="button" class="periodization-day-clear" data-periodization-clear-date="${escapeHtml(dateValue)}" aria-label="Clear training day" title="Clear training day">${renderActionIcon("clearBoard")}</button>` : ""}
          <button type="button" class="periodization-overlay-action" data-periodization-view-selected aria-label="View training day">View</button>
          ${isOverlay ? `<button type="button" class="periodization-overlay-close" data-periodization-close aria-label="Close training day">&times;</button>` : ""}
        </div>
      </header>
      ${board ? renderFeedback() : ""}
      ${board ? '<section id="periodizationReuse" aria-label="Reuse plan" hidden></section>' : ""}
      <div class="periodization-edit-context">
        ${renderMicrocycleMetric("Week", microcycleModel.rangeLabel)}
        ${renderMicrocycleMetric("Load", microcycleModel.activeDays.length ? `${microcycleModel.totalLoad} load` : "Recovery")}
        ${renderMicrocycleMetric("Peak", microcycleModel.peakLoad ? getLoadScoreLabel(microcycleModel.peakLoad) : "")}
        ${renderMicrocycleMetric("Focus", microcycleModel.focusLabel || microcycleModel.subFocusLabel)}
        ${renderMicrocycleLoadRail(microcycleModel)}
      </div>
      <div class="periodization-form-grid">
        <section class="periodization-form-section">
          <h3>Day Setup</h3>
          <div class="periodization-field-grid">
            ${renderSelectField("Season Phase", "seasonPhase", day.seasonPhase, periodizationOptionLibrary.seasonPhase)}
            ${renderSelectField("Day Schedule", "daySchedule", day.daySchedule, periodizationOptionLibrary.daySchedule)}
            ${renderSelectField("Match Day", "matchDay", day.matchDay, periodizationOptionLibrary.matchDay)}
            ${renderSelectField("Session Type", "sessionType", day.sessionType, periodizationOptionLibrary.sessionType)}
            ${renderTextField("Nutrition Plan", "nutritionPlan", day.nutritionPlan, "", "")}
            ${renderSelectField("Physical Load", "physicalLoad", day.physicalLoad, periodizationOptionLibrary.physicalLoad, `is-load-${getLoadTone(day.physicalLoad)}`)}
            ${renderSelectField("Pitch Size", "pitchSize", day.pitchSize, periodizationOptionLibrary.pitchSize)}
          </div>
        </section>
        <section class="periodization-form-section">
          <h3>Preparation</h3>
          <div class="periodization-field-grid">
            ${renderSelectField("Pre-Training Video", "preTrainingVideo", day.preTrainingVideo, periodizationOptionLibrary.preTrainingVideo)}
            ${renderTextField("Psychological Focus", "psychologicalFocus", day.psychologicalFocus, "", "")}
            ${renderTextAreaField("Video Notes", "preTrainingNotes", day.preTrainingNotes)}
            ${renderTextAreaField("Psychological Notes", "psychologicalNotes", day.psychologicalNotes)}
          </div>
        </section>
        <section class="periodization-form-section">
          <h3>Tactical Focus</h3>
          <div class="periodization-field-grid">
            ${renderMultiField("Match Phase(s)", "matchPhases", day.matchPhases, periodizationOptionLibrary.matchPhases)}
            ${renderMultiField("Sub Phase(s)", "subPhases", day.subPhases, subPhaseOptions)}
            ${renderTextField("GK Focus", "gkFocus", day.gkFocus, "", "")}
            ${renderMultiField("Team Principles", "teamPrinciples", day.teamPrinciples, teamPrincipleOptions, "periodization-field-wide")}
            ${renderMultiField("Mini-Game Principles", "miniGamePrinciples", day.miniGamePrinciples, miniGamePrincipleOptions, "periodization-field-wide")}
          </div>
        </section>
        <section class="periodization-form-section">
          <h3>Training Blocks</h3>
          <div class="periodization-field-grid periodization-block-grid">
            ${renderTextField("Warm Up", "warmUp", day.warmUp, "periodizationBlockOptions")}
            ${renderTextField("Block 1", "block1", day.block1, "periodizationBlockOptions")}
            ${renderTextField("Block 2", "block2", day.block2, "periodizationBlockOptions")}
            ${renderTextField("Block 3", "block3", day.block3, "periodizationBlockOptions")}
            ${renderTextField("Block 4", "block4", day.block4, "periodizationBlockOptions")}
            ${renderTextAreaField("Session Notes", "sessionNotes", day.sessionNotes, "periodization-field-wide")}
          </div>
        </section>
        <section class="periodization-form-section">
          <h3>Links</h3>
          <div class="periodization-field-grid">
            ${renderTextField("Session Plan Link", "sessionPlanLink", day.sessionPlanLink)}
            ${renderTextField("Session Video Link", "sessionVideoLink", day.sessionVideoLink)}
            ${renderTextField("Session GPS Report Link", "sessionGpsReportLink", day.sessionGpsReportLink)}
          </div>
        </section>
      </div>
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
    parseCustomValues, renderDatalists, renderMultiField, renderMultiFieldForDate, renderMultiOptions,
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
