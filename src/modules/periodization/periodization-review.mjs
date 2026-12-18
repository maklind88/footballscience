import { normalizePeriodizationMultiValue } from "./periodization-state.mjs";

export function getIsoWeekNumber(date) {
  const utcDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  return Math.ceil(((utcDate - yearStart) / 86400000 + 1) / 7);
}

export function renderWeeklyFocus(model, escape, hasTraining = false, canPlan = false) {
  const entries = [
    ["Match phases", model.focusLabel],
    ["Sub phases", model.subFocusLabel],
    ["Peak training load", model.activeDays.filter(item => !item.isMatchDay && item.loadScore)
      .sort((a, b) => b.loadScore - a.loadScore)[0]?.day.physicalLoad],
  ].filter(([, value]) => value);
  const start = escape(model.days[0].dateValue);
  const plan = entries.length ? `<dl class="periodization-week-focus">
    ${entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join("")}
  </dl>` : '<p class="pwr-status">No weekly focus planned.</p>';
  return `<section id="periodization-focus-${start}" data-week-focus="${start}" hidden>
    <div class="pwr-toolbar">
      <div class="pwr-modes" role="group" aria-label="Weekly Focus">
        <button type="button" data-week-mode="plan" aria-pressed="true">Plan</button>
        ${hasTraining ? '<button type="button" data-week-mode="review" aria-pressed="false">Review</button>' : ""}
        <button type="button" data-week-mode="coverage" aria-pressed="false">Coverage</button>
      </div>
      <label hidden>GPS metric<select data-week-metric></select></label>
    </div>
    <div data-week-plan>${plan}
      ${canPlan ? `<div class="pf-planner">
        <button type="button" data-focus-toggle aria-controls="pf-${start}" aria-expanded="false">
          Tactical Focus Planner<i aria-hidden="true"></i>
        </button>
        <div id="pf-${start}" data-focus-panel hidden></div>
      </div>` : ""}
    </div>
    ${hasTraining ? '<div data-week-review role="region" aria-label="Weekly Review" hidden></div>' : ""}
    <div data-week-coverage role="region" aria-label="Tactical Coverage" hidden></div>
  </section>`;
}

export function tacticalHistory(dateValue, days) {
  const start = new Date(dateValue + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - 27);
  const first = start.toISOString().slice(0, 10);
  const phases = new Map();
  let count = 0;
  for (let offset = 0; offset < 28; offset++) {
    const cursor = start.toISOString().slice(0, 10);
    const values = normalizePeriodizationMultiValue(days?.[cursor]?.matchPhases);
    if (values.length) count++;
    for (const phase of values) {
      if (!phases.has(phase)) phases.set(phase, []);
      phases.get(phase).push(cursor);
    }
    start.setUTCDate(start.getUTCDate() + 1);
  }
  return { first, count, phases };
}

export function renderDayReview({ dateValue, days, escape, planned, physicalLoad }) {
  const { first, count, phases } = tacticalHistory(dateValue, days);
  const format = value => new Date(value + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const history = [...phases].sort((a, b) => b[1].length - a[1].length).map(([name, dates]) =>
    `<tr><th scope="row">${escape(name)}</th><td>${dates.length}</td><td>${format(dates.at(-1))}</td></tr>`
  ).join("");
  return `<details class="periodization-disclosure" data-periodization-review="${escape(dateValue)}">
    <summary>Review</summary>
    <div class="periodization-review-tabs" role="group" aria-label="Review type">
      <button type="button" data-periodization-review-tab="session" aria-pressed="true">Session</button>
      <button type="button" data-periodization-review-tab="tactics" aria-pressed="false">Tactical focus</button>
    </div>
    <div data-periodization-review-panel="session">
      <p>${escape([planned, physicalLoad && "Load: " + physicalLoad].filter(Boolean).join(" · ") || "No session planned")}</p>
      <div data-periodization-comparison aria-live="polite"></div>
    </div>
    <div data-periodization-review-panel="tactics" hidden>
      <p>Last 4 weeks · ${format(first)} - ${format(dateValue)} · ${count} planned ${count === 1 ? "day" : "days"} with a focus</p>
      ${history ? `<table><thead><tr><th>Match phase</th><th>Days</th><th>Last planned</th></tr></thead><tbody>${history}</tbody></table>` : ""}
    </div>
  </details>`;
}

export function bindPeriodizationReview(board, options) {
  let current;
  board?.addEventListener?.("toggle", async ({ target }) => {
    if (!target.matches?.("[data-periodization-review]")) return;
    const panel = target.querySelector("[data-periodization-comparison]");
    panel.replaceChildren();
    current = null;
    if (!target.open) return;
    const date = target.dataset.periodizationReview;
    const scope = options?.getScope?.();
    if (!scope) return;
    const ticket = current = {};
    const valid = () => ticket === current && target.isConnected && target.open && options.getScope() === scope;
    const events = options.getEvents(date).filter(event => event?.date === date && event.id &&
      ["training", "recovery", "match"].includes(event.type));
    if (!events.length) {
      panel.textContent = "No linked Schedule activity.";
      return;
    }
    panel.textContent = "Loading comparison…";
    try {
      const { loadComparison } = await import("./periodization-comparison.mjs");
      if (!valid()) return;
      const html = await loadComparison(date, events, options);
      if (valid()) panel.innerHTML = html;
    } catch {
      if (valid()) panel.textContent = "Performance data is unavailable.";
    }
  }, true);
}
