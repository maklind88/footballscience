import { isTeamTraining } from "./periodization-plan-check.mjs";
import { getIsoWeekNumber } from "./periodization-review.mjs";
import { isTrainingDay } from "./periodization-reuse.mjs";
import { normalizePeriodizationMultiValue, periodizationOptionLibrary, periodizationPhaseLibrary } from "./periodization-state.mjs";
import { weekDates } from "./periodization-templates.mjs";

const periods = [4, 6, 8];
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const stamp = date => shortDate.format(Date.parse(date));

function plannedDay(date, { getDay, getEvents }) {
  const day = getDay(date);
  if (!isTrainingDay(day)) return [];
  const events = getEvents(date).filter(event => event?.date === date);
  if (events.some(event => event.type === "match")) return [];
  if (events.some(event => event.type === "training") && !events.some(isTeamTraining)) return [];
  return [{
    date, md: String(day.matchDay || "").replace(/^Match Day\s*/, "MD"),
    subPhases: normalizePeriodizationMultiValue(day.subPhases),
    matchPhases: normalizePeriodizationMultiValue(day.matchPhases),
  }];
}

// Date keys are calendar days, not instants in the browser's local timezone.
export function priorTrainingWeeks(start, options) {
  const limit = periods.at(-1);
  return Array.from({ length: limit }, (_, i) => {
    const monday = new Date(Date.parse(start) - (limit - i) * 7 * 86400000).toISOString().slice(0, 10);
    const dates = weekDates(monday);
    return {
      number: getIsoWeekNumber(new Date(monday + "T12:00:00")),
      start: monday, end: dates.at(-1), days: dates.flatMap(date => plannedDay(date, options)),
    };
  });
}

export function coverageMatrix(history, period = 4, level = "subPhases") {
  const weeks = history.slice(-period);
  const days = weeks.flatMap(week => week.days);
  const missing = days.filter(day => !day[level].length);
  const labels = new Set([...periodizationOptionLibrary[level], ...days.flatMap(day => day[level])]);
  const earlier = history.slice(0, -period).flatMap(week => week.days);
  const rows = Array.from(labels, label => {
    const includes = day => day[level].includes(label);
    const matches = days.filter(includes);
    return {
      label, days: matches, counts: weeks.map(week => week.days.filter(includes).length),
      previous: matches.length ? null : earlier.findLast(includes),
    };
  });
  return { weeks, total: days.length, missing, rows };
}

function dateDetail({ days, label, previous }, level, escape) {
  const phase = level === "subPhases" && periodizationOptionLibrary.matchPhases
    .find(name => name !== label && periodizationPhaseLibrary[name].includes(label));
  const entry = day => `<time datetime="${day.date}">${stamp(day.date)} <b>${escape(day.md)}</b></time>`;
  const dates = days.length ? days.slice().reverse().map(entry).join("") :
    previous ? "Previous plan: " + entry(previous) : "No recorded dates in this period.";
  return `<div class="ptc-dates">${phase ? "<strong>" + escape(phase) + "</strong>" : ""}${dates}</div>`;
}

function matrixRow(row, index, weeks, escape) {
  const { label, days, counts } = row;
  const last = days.length ? stamp(days.at(-1).date) : "–";
  const weeksText = weeks.map((week, i) => "Week " + week.number + ": " + counts[i]).join(", ");
  return `<button type="button" class="ptc-row" data-coverage-row="${index}" aria-expanded="false"
    aria-label="${escape(label)}, ${weeksText}, Days: ${days.length}, Last: ${last}">
    <span>${escape(label)}</span>
    <span class="ptc-weeks">${counts.map((n, i) => `<span data-week="W${weeks[i].number}" data-count="${Math.min(n, 3)}">${n}</span>`).join("")}</span>
    <strong data-unit="${days.length === 1 ? "day" : "days"}">${days.length}</strong>
    <span class="ptc-last">${last}</span><i aria-hidden="true"></i>
  </button>`;
}

function matrixHtml({ weeks, total, missing, rows }, escape) {
  const start = weeks[0].start;
  const end = weeks.at(-1).end;
  const range = stamp(start) + (start.slice(0, 4) !== end.slice(0, 4) ? ", " + start.slice(0, 4) : "") +
    " – " + stamp(end) + ", " + end.slice(0, 4);
  const summary = total ? `${total - missing.length} of ${total} training days tagged` : "No planned training days";
  return `<div class="ptc-summary">
      <span role="status">${range} · ${summary}</span>
      ${missing.length ? `<button type="button" data-coverage-row="-1" aria-expanded="false">${missing.length} untagged</button>` : ""}
    </div>
    ${total ? `<div class="ptc-matrix">
      <div class="ptc-row ptc-head" aria-hidden="true">
        <span>Focus</span>
        <span class="ptc-weeks">${weeks.map(week => `<span title="${stamp(week.start)} – ${stamp(week.end)}">W${week.number}</span>`).join("")}</span>
        <span>Days</span><span class="ptc-last">Last</span>
      </div>
      ${rows.map((row, index) => matrixRow(row, index, weeks, escape)).join("")}
    </div>` : ""}`;
}

export function showCoverage(panel, start, options) {
  const history = priorTrainingWeeks(start, options);
  panel.innerHTML = `<div class="ptc-controls">
    <div><h3>Tactical Coverage</h3><small>Planned training days</small></div>
    <select aria-label="Tactical focus level" data-coverage-level>
      <option value="subPhases">Sub phases</option><option value="matchPhases">Match phases</option>
    </select>
    <div class="pwr-modes" role="group" aria-label="Prior full weeks">
      ${periods.map(n => `<button type="button" data-coverage-period="${n}">${n} weeks</button>`).join("")}
    </div>
  </div><div data-coverage-results></div>`;
  const results = panel.querySelector("[data-coverage-results]");
  const select = panel.querySelector("[data-coverage-level]");
  let period = 4;
  let model;
  function change() {
    for (const button of panel.querySelectorAll("[data-coverage-period]")) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.coveragePeriod) === period));
    }
    model = coverageMatrix(history, period, select.value);
    results.innerHTML = matrixHtml(model, options.escape);
  }
  change();
  return {
    change,
    click(target) {
      const next = Number(target.closest("[data-coverage-period]")?.dataset.coveragePeriod);
      if (periods.includes(next) && next !== period) {
        period = next;
        return change();
      }
      const button = target.closest("[data-coverage-row]");
      if (!button) return;
      const active = results.querySelector('[aria-expanded="true"]');
      active?.setAttribute("aria-expanded", "false");
      results.querySelector(".ptc-dates")?.remove();
      if (active === button) return;
      const index = Number(button.dataset.coverageRow);
      const row = index === -1 ? { days: model.missing } : model.rows[index];
      button.setAttribute("aria-expanded", "true");
      button.insertAdjacentHTML("afterend", dateDetail(row, select.value, options.escape));
    },
  };
}
