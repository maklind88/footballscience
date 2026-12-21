import { normalizePeriodizationMultiValue } from "./periodization-state.mjs";
import { isTrainingDay } from "./periodization-reuse.mjs";
import { sessionPlanSummary } from "./periodization-day-details.mjs";
import { getIsoWeekNumber, renderWeeklyFocus } from "./periodization-review.mjs";
import { renderPlanCheck, isTeamTraining } from "./periodization-plan-check.mjs";

export function createPeriodizationWeekCards({
  canEdit, escapeHtml, formatDateValue, getDay, getDayScheduleLabel, getDayTone, getLoadTone,
  getMatchDayLabel, getPitchLabel, getPitchTone, getScheduleEventsForDate, getScheduledMatchTitle, getState,
  isOffDay, options, parseDateValue, renderActionIcon, renderMatchLabel,
}) {
  function renderChip(value, tone = "neutral") {
    if (!value) {
      return "";
    }
    return `<span class="periodization-chip is-${escapeHtml(tone)}">${escapeHtml(value)}</span>`;
  }

  function getLoadMeterModel(value) {
    const label = String(value || "").trim();
    if (!label) {
      return null;
    }
    const key = label.toLowerCase();
    if (key.includes("off")) {
      return null;
    }
    if (key.includes("hard") || key.includes("medium-high") || key.includes("medium high")) {
      return { label, level: 4, color: "#f57c2b", angle: 34 };
    }
    if (key.includes("match") || key.includes("high")) {
      return { label, level: 5, color: "#d92d3f", angle: 68 };
    }
    if (key.includes("moderate") || key === "medium") {
      return { label, level: 3, color: "#d9a514", angle: 0 };
    }
    if (key.includes("low")) {
      return { label, level: 2, color: "#1f9d61", angle: -34 };
    }
    if (key.includes("recovery") || key.includes("light")) {
      return { label, level: 1, color: "#74c69d", angle: -68 };
    }
    return { label, level: 3, color: "#d9a514", angle: 0 };
  }

  function renderLoadMeter(value, className = "") {
    const model = getLoadMeterModel(value);
    if (!model) {
      return "";
    }
    return `
    <span
      class="periodization-load-meter is-level-${model.level} ${className}"
      style="--load-angle: ${model.angle}deg; --load-color: ${model.color};"
      aria-label="Physical load: ${escapeHtml(model.label)}"
    >
      <span class="periodization-load-gauge" aria-hidden="true">
        <span class="periodization-load-needle"></span>
        <span class="periodization-load-pin"></span>
      </span>
      <span class="periodization-load-label">${escapeHtml(model.label)}</span>
    </span>
  `;
  }

  function formatCardList(values, fallback = "") {
    const list = normalizePeriodizationMultiValue(values).filter(Boolean);
    if (!list.length) {
      return fallback;
    }
    const visible = list.slice(0, 2).join(", ");
    return list.length > 2 ? `${visible} +${list.length - 2}` : visible;
  }

  function renderCardDetail(label, value, className = "") {
    const cleanValue = typeof value === "string" ? value.trim() : value;
    const emptyClass = cleanValue ? "" : " is-empty";
    return `
    <span class="periodization-day-detail ${className}${emptyClass}">
      ${cleanValue ? `<small>${escapeHtml(label)}</small><strong>${cleanValue}</strong>` : ""}
    </span>
  `;
  }

  function renderPitchIcon(pitchSize) {
    const tone = getPitchTone(pitchSize);
    return `
    <span class="periodization-pitch-icon is-${escapeHtml(tone)}" aria-hidden="true">
      <span class="periodization-pitch-lines"></span>
      <span class="periodization-pitch-highlight"></span>
    </span>
  `;
  }

  function getLoadScore(value) {
    const key = String(value || "").toLowerCase();
    if (!key || key.includes("off")) return 0;
    if (key.includes("hard") || key.includes("medium-high") || key.includes("medium high")) return 4;
    if (key.includes("match") || key.includes("high")) return 5;
    if (key.includes("moderate") || key === "medium") return 3;
    if (key.includes("low")) return 2;
    if (key.includes("recovery") || key.includes("light")) return 1;
    return 3;
  }

  function getLoadScoreLabel(score) {
    if (score >= 5) return "Peak";
    if (score >= 4) return "High";
    if (score >= 3) return "Mod";
    if (score >= 2) return "Low";
    if (score >= 1) return "Rec";
    return "Off";
  }

  function getMostCommonValues(values = [], limit = 2) {
    const counts = new Map();
    values
      .flatMap((value) => normalizePeriodizationMultiValue(value))
      .filter(Boolean)
      .forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([value]) => value);
  }

  function getMicrocycleModel(weekDates = []) {
    const days = weekDates.map((date) => {
      const dateValue = formatDateValue(date);
      const day = getDay(dateValue);
      const loadScore = getLoadScore(day.physicalLoad);
      const matchDayLabel = getMatchDayLabel(day.matchDay);
      return {
        date,
        dateValue,
        day,
        loadScore,
        matchDayLabel,
        isMatchDay:
          matchDayLabel === "MD" ||
          String(day.daySchedule || "").toLowerCase().includes("match") ||
          String(day.sessionType || "").toLowerCase().includes("match"),
        isOffDay: isOffDay(day),
      };
    });
    const activeDays = days.filter((item) => !item.isOffDay);
    const totalLoad = days.reduce((sum, item) => sum + item.loadScore, 0);
    const peakLoad = days.reduce((peak, item) => Math.max(peak, item.loadScore), 0);
    const focusValues = getMostCommonValues(days.map((item) => item.day.matchPhases), 2);
    const subFocusValues = getMostCommonValues(days.map((item) => item.day.subPhases), 2);
    const rangeLabel = days.length
      ? `${days[0].date.toLocaleDateString("en-US", { month: "short", day: "numeric" })} - ${days[
          days.length - 1
        ].date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
      : "";
    return {
      days,
      activeDays,
      totalLoad,
      peakLoad,
      focusLabel: focusValues.length ? focusValues.join(" / ") : "",
      subFocusLabel: subFocusValues.length ? subFocusValues.join(" / ") : "",
      rangeLabel,
    };
  }

  function renderMicrocycleMetric(label, value, tone = "") {
    const cleanValue = String(value || "").trim();
    if (!cleanValue) {
      return "";
    }
    return `
    <span class="periodization-microcycle-metric${tone ? ` is-${escapeHtml(tone)}` : ""}">
      <small>${escapeHtml(label)}</small>
      <strong>${escapeHtml(cleanValue)}</strong>
    </span>
  `;
  }

  function renderMicrocycleLoadRail(model) {
    return `
    <div class="periodization-microcycle-load-rail" aria-label="Microcycle load rhythm">
      ${model.days
        .map((item) => {
          const score = item.loadScore;
          const height = score ? 16 + score * 14 : 8;
          const label = getLoadScoreLabel(score);
          return `
<span
class="periodization-microcycle-load-day is-score-${score}${item.isMatchDay ? " is-match" : ""}${
            item.isOffDay ? " is-off" : ""
          }"
style="--periodization-load-height: ${height}%;"
title="${escapeHtml(`${item.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}: ${label}`)}"
>
<i aria-hidden="true"></i>
<small>${escapeHtml(item.date.toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2))}</small>
</span>
`;
        })
        .join("")}
    </div>
  `;
  }

  function renderDayCard(date, monthIndex, item, session, today, missingLoad = false) {
    const dateValue = formatDateValue(date);
    const day = item?.day ?? getDay(dateValue);
    const isSelected = getState()?.selectedDate === dateValue;
    const activity = getDayScheduleLabel(day);
    const matchTitle = getScheduledMatchTitle(dateValue, item?.events);
    const match = matchTitle || getMatchDayLabel(day.matchDay);
    const tone = matchTitle ? "match" : getDayTone(day);
    const pitch = getPitchLabel(day.pitchSize);
    const focus = day.mainFocus || formatCardList(day.subPhases) || formatCardList(day.matchPhases);
    const leadFocus = focus && !matchTitle && isTrainingDay(day);
    const heading = activity ? `<span class="periodization-day-main">${escapeHtml(activity)}</span>` : "";
    const matchLabel = match ? `<span class="periodization-day-md-row">${renderMatchLabel(match)}</span>` : "";
    const plan = session && (!session.date || session.date === dateValue) && isTrainingDay(day)
      ? sessionPlanSummary(session) : "";
    const meter = renderLoadMeter(day.physicalLoad);
    const fullDate = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
    return `
    <div class="periodization-day-slot">
      <article
        class="periodization-day-card is-${escapeHtml(tone)}${isSelected ? " is-selected" : ""}${
          date.getMonth() !== monthIndex ? " is-outside-month" : ""
        }"
        data-periodization-date="${escapeHtml(dateValue)}"
        ${today && today === dateValue ? 'aria-current="date"' : ""}
        role="button" tabindex="0"
      >
        <span class="periodization-day-topline">
          <strong>${escapeHtml(date.toLocaleDateString("en-US", { weekday: "short" }))}</strong>
          <span>${date.getDate()}</span>
        </span>
        ${leadFocus ? `<span class="pw-context">${heading}${matchLabel}</span>` : heading}
        ${matchLabel || focus ? `<span class="pw-subject${leadFocus || matchTitle ? " is-primary" : ""}">
          ${leadFocus ? "" : matchLabel}
          ${focus ? `<span class="pw-focus" title="${escapeHtml(focus)}">${escapeHtml(focus)}</span>` : ""}
        </span>` : ""}
        ${plan ? `<span class="pw-plan">${escapeHtml(plan)}</span>` : ""}
        ${day.preTrainingVideo ? `<span class="pw-video" title="Video: ${escapeHtml(day.preTrainingVideo)}">
          <svg class="lucide lucide-video" role="img" aria-label="Video" viewBox="0 0 24 24">
            <path d="m16 13 5.223 3.482A.5.5 0 0 0 22 16.066V7.87a.5.5 0 0 0-.752-.432L16 10.5"/>
            <rect x="2" y="6" width="14" height="12" rx="2"/>
          </svg>${escapeHtml(day.preTrainingVideo)}</span>` : ""}
        ${meter ? `<span class="pw-load">${meter}</span>` : missingLoad ? '<span class="pw-load pw-load-missing">No load</span>' : ""}
        ${pitch ? `<span class="pw-pitch">${renderPitchIcon(day.pitchSize)}<span>${escapeHtml(pitch)}</span></span>` : ""}
      </article>
      ${canEdit() ? `<button type="button" class="periodization-day-edit"
        data-periodization-edit-date="${escapeHtml(dateValue)}" aria-label="Edit ${escapeHtml(fullDate)}"
        title="Edit training day">${renderActionIcon("pencil")}</button>` : ""}
    </div>
  `;
  }

  function renderSessionSummary(dateValue) {
    const date = parseDateValue(dateValue);
    const day = getDay(dateValue);
    const dayTone = getDayTone(day);
    const offDay = isOffDay(day);
    const loadTone = getLoadTone(day.physicalLoad);
    const loadLabel = offDay && loadTone === "off" ? "" : day.physicalLoad;
    const pitchLabel = getPitchLabel(day.pitchSize);
    const preTrainingVideoLabel = day.preTrainingVideo || "";
    const phaseParts = [formatCardList(day.matchPhases), formatCardList(day.subPhases)].filter(Boolean);
    const phaseLabel = phaseParts.join(" · ");
    const pitchValue = pitchLabel ? `${renderPitchIcon(day.pitchSize)}${escapeHtml(pitchLabel)}` : "";
    return `
    <button
      type="button"
      class="session-periodization-card periodization-day-card is-${escapeHtml(dayTone)}"
      data-session-periodization-date="${escapeHtml(dateValue)}"
      aria-label="Open periodization for ${escapeHtml(date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}"
    >
      <span class="periodization-day-details">
        ${renderCardDetail("Video", escapeHtml(preTrainingVideoLabel))}
        ${renderCardDetail("Phase", escapeHtml(phaseLabel))}
        ${renderCardDetail("Load", renderLoadMeter(loadLabel), "is-load")}
        ${renderCardDetail("Pitch", pitchValue, "is-pitch")}
      </span>
    </button>
  `;
  }

  function renderWeek(weekDates, monthIndex, sessions, today) {
    const weekNumber = getIsoWeekNumber(weekDates[0]);
    const model = getMicrocycleModel(weekDates);
    const days = model.days.map(item => ({ ...item, events: getScheduleEventsForDate(item.dateValue) }));
    const check = renderPlanCheck(days, sessions, escapeHtml, options.getPlanCheckIcon);
    const focus = renderWeeklyFocus(model, escapeHtml, days.some(item => item.events.some(isTeamTraining)), canEdit());
    const templates = canEdit() ? "periodization-templates-" + escapeHtml(model.days[0].dateValue) : "";
    return `
    <section class="periodization-microcycle-card" data-periodization-week-start="${escapeHtml(formatDateValue(weekDates[0]))}">
      <header class="periodization-microcycle-head">
        <div class="periodization-week-title">
          <strong>Week ${weekNumber}</strong>
          <p>${escapeHtml(model.rangeLabel)}</p>
        </div>
        <div class="periodization-week-range" role="group" aria-label="Week ${weekNumber} actions">
          ${focus ? `<button type="button" data-periodization-focus aria-controls="periodization-focus-${escapeHtml(model.days[0].dateValue)}"
            aria-expanded="false" aria-label="Weekly Focus" title="Weekly Focus">
            <svg class="lucide lucide-target" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>
            </svg>
          </button>` : ""}
          ${templates ? `<button type="button" data-week-templates aria-controls="${templates}" aria-expanded="false"
            aria-label="Microcycle templates" title="Microcycle templates">${renderActionIcon("paste")}</button>` : ""}
          ${check?.button || ""}
        </div>
        ${renderMicrocycleLoadRail(model)}
      </header>
      ${focus}
      ${check?.panel || ""}
      ${templates ? `<section id="${templates}" class="periodization-templates" aria-label="Microcycle templates" hidden></section>` : ""}
      <div class="periodization-week-grid">
        ${days.map(item => renderDayCard(item.date, monthIndex, item, sessions?.[item.dateValue], today, check?.missingLoad.has(item.dateValue))).join("")}
      </div>
    </section>
  `;
  }

  return {
    formatCardList, getLoadMeterModel, getLoadScore, getLoadScoreLabel, getMicrocycleModel, renderCardDetail,
    renderChip, renderDayCard, renderLoadMeter, renderMicrocycleLoadRail, renderMicrocycleMetric,
    renderPitchIcon, renderSessionSummary, renderWeek,
  };
}
