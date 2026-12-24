import { formatSquadAvailabilityPeriod, normalizeSquadAvailabilityPeriod } from "./squad-availability-period.mjs";
import { summarizeSquadTrainingAvailabilityWindow } from "./squad-training-availability-summary.mjs";

const dayLength = 86_400_000;
const dateTime = (date) => Date.parse(`${date}T00:00:00Z`);
const groupFormats = {
  day: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
  month: new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }),
};

function getBreakdownUnit(period) {
  if (dateTime(period.endDate) - dateTime(period.startDate) < 31 * dayLength) return "day";
  const [fromYear, fromMonth] = period.startDate.split("-").map(Number);
  const [toYear, toMonth] = period.endDate.split("-").map(Number);
  return (toYear - fromYear) * 12 + toMonth - fromMonth < 12 ? "month" : "year";
}

function dayCountLabel(count) {
  return `${count} training day${count === 1 ? "" : "s"}`;
}

function renderBreakdown(entries, unit) {
  if (!entries.length) return "";
  const lengths = { day: 10, month: 7, year: 4 };
  const titles = { day: "Daily breakdown", month: "Monthly breakdown", year: "Yearly breakdown" };
  const groups = new Map();
  for (const entry of entries) {
    const key = entry.date.slice(0, lengths[unit]);
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  const rows = Array.from(groups, ([key, group]) => {
    const date = unit === "month" ? `${key}-01` : key;
    const timestamp = dateTime(date);
    const label = unit === "year" || !Number.isFinite(timestamp) ? key : groupFormats[unit].format(timestamp);
    const { average, count } = summarizeSquadTrainingAvailabilityWindow(group);
    const tone = average >= 85 ? "high" : average >= 65 ? "medium" : "low";
    return `<li class="squad-training-history-row is-${tone}">
      <time datetime="${key}">${label}</time>
      <span class="squad-training-history-track" aria-hidden="true"><i style="width:${average}%"></i></span>
      <strong>${average}%</strong>
      <small>${dayCountLabel(count)}</small>
    </li>`;
  });
  return `<h4>${titles[unit]}</h4><ul aria-label="${titles[unit]}">${rows.join("")}</ul>`;
}

function renderResult(entries, period) {
  const periodLabel = formatSquadAvailabilityPeriod(period);
  const { average, count } = summarizeSquadTrainingAvailabilityWindow(entries);
  return average === null
    ? `<div class="squad-training-history-empty"><strong>No training data in this period</strong><span>${periodLabel}</span></div>`
    : `<div class="squad-training-history-total">
        <div><strong>${average}%</strong><span>Average availability</span></div>
        <div><span>${periodLabel}</span><small>${dayCountLabel(count)} with data</small></div>
      </div>`;
}

export function renderSquadTrainingAvailabilityCard() {
  return `<section class="squad-training-availability-card squad-medical-support" data-squad-training-history>
    <header class="squad-training-availability-head">
      <h3>Training availability</h3>
      <select aria-label="Training availability period" data-squad-training-period></select>
    </header>
    <form class="squad-training-history-dates" data-squad-training-dates hidden>
      <label>From <input type="date" name="startDate" required /></label>
      <label>To <input type="date" name="endDate" required /></label>
      <button type="submit">Apply dates</button>
      <p role="alert" data-squad-training-date-error></p>
    </form>
    <div data-squad-training-result role="status"></div>
    <div class="squad-training-history-breakdown" data-squad-training-breakdown></div>
  </section>`;
}

function seasonRange(year, today) {
  return { startDate: `${year}-01-01`, endDate: year === today.slice(0, 4) ? today : `${year}-12-31` };
}

export function createSquadTrainingAvailabilityCard({ getToday, getHistory }) {
  let activeProfile = "";
  let selection = null;

  function bind(card, profileKey, playerId, archiveSeason) {
    if (activeProfile !== profileKey) {
      activeProfile = profileKey;
      selection = null;
    }

    const today = getToday();
    const select = card.querySelector("[data-squad-training-period]");
    const result = card.querySelector("[data-squad-training-result]");
    const breakdown = card.querySelector("[data-squad-training-breakdown]");
    if (archiveSeason?.range) {
      const { from, through } = archiveSeason.range;
      const period = { startDate: from, endDate: through };
      const entries = getHistory(playerId, through).filter(({ date }) => date >= from && date <= through);
      select.hidden = true;
      result.innerHTML = renderResult(entries, period);
      breakdown.innerHTML = renderBreakdown(entries, getBreakdownUnit(period));
      return;
    }

    const history = getHistory(playerId, today);
    const currentSeason = today.slice(0, 4);
    const seasons = Array.from(new Set([currentSeason, ...history.map(({ date }) => date.slice(0, 4))])).sort().reverse();
    const form = card.querySelector("[data-squad-training-dates]");
    const error = form.querySelector("[data-squad-training-date-error]");
    const from = form.elements.namedItem("startDate");
    const to = form.elements.namedItem("endDate");
    select.innerHTML = seasons.map((year) => `<option value="${year}">${year} season</option>`).join("")
      + '<option value="custom">Custom dates</option>';
    if (!selection || (selection.season !== "custom" && !seasons.includes(selection.season))) {
      selection = { season: currentSeason };
    }

    function showPeriod() {
      const period = selection.range ?? seasonRange(selection.season, today);
      const entries = history.filter(({ date }) => date >= period.startDate && date <= period.endDate);
      result.innerHTML = renderResult(entries, period);
      breakdown.innerHTML = renderBreakdown(entries, selection.range ? getBreakdownUnit(period) : "month");
      from.value = period.startDate;
      to.value = period.endDate;
    }

    select.value = selection.season;
    form.hidden = select.value !== "custom";
    showPeriod();

    select.addEventListener("change", () => {
      form.hidden = select.value !== "custom";
      error.textContent = "";
      if (form.hidden) {
        selection = { season: select.value };
        showPeriod();
      } else {
        from.focus();
      }
    });
    form.addEventListener("input", () => { error.textContent = ""; });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const range = normalizeSquadAvailabilityPeriod({ startDate: from.value, endDate: to.value });
      if (!range) {
        error.textContent = "Choose a start date on or before the end date.";
        return;
      }
      selection = { season: "custom", range };
      showPeriod();
    });
  }

  return { bind };
}
