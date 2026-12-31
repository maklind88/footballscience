import { equal, labels } from "./nutrition-state.mjs";
import { showDate, weekDays } from "./nutrition-dates.mjs";
import { button, clean, mealInfo, tag } from "./nutrition-renderer.mjs";
import { defaultRange } from "./nutrition-personal.mjs";
import { periodName } from "./nutrition-personal-forms.mjs";

const fields = ["Time", "Location", "Meal", "Note", "Portion", "Alternative"];

// Only compare the published personal menu with the candidate for this player.
// A club meal has no personal notes, portions or alternatives.
function differences(before, after) {
  return fields.map((field, index) => {
    if ((before[index] || "") === (after[index] || "")) return "";
    const from = clean(before[index] || "None");
    const to = clean(after[index] || "None");
    return `<div class="plan-field"><small>${field}</small>
      <span><del>${from}</del> <span aria-hidden="true">→</span> <strong>${to}</strong></span></div>`;
  }).join("");
}

function mealChange(k, before, after, club) {
  if (equal(before, after)) return "";
  const label = labels[k];
  if (!after) {
    const replacement = club ? `Restores ${clean(club[2])} · ${clean(club[0])} · ${clean(club[1])}` : "No club meal posted";
    return `<div class="review-item">${tag("Removed", "wait")} ${label} · ${clean(before[2])}<small>${replacement}</small></div>`;
  }
  if (before) {
    return `<div class="review-item">${tag("Changed")} ${label} · ${clean(after[2])}
      ${differences(before, after)}</div>`;
  }
  return `<div class="review-item">${tag("Added")} ${label} · ${clean(after[2])}
    <small>${clean(after[0])} · ${clean(after[1])}${club ? " · Replaces " + clean(club[2]) : ""}</small>
    ${mealInfo({ meal: after, own: true })}</div>`;
}

export function reviewDifferences(data, date, plan) {
  const prior = plan.range || defaultRange(date);
  const current = plan.draftRange || prior;
  const range = plan.live && !equal(prior, current)
    ? `<div class="plan-field"><small>Dates</small><span><del>${periodName(prior)}</del> → <strong>${periodName(current)}</strong></span></div>`
    : "";
  const days = weekDays(date).map((iso, j) => {
    const entries = labels.map((_, k) => mealChange(k, plan.live?.[j][k], plan.draft[j][k], data.p[iso]?.m[k])).join("");
    if (!entries) return "";
    return `<section class="review-day">
      <div class="between"><h4>${showDate(iso)}</h4>${button("Edit day", "pickDay", iso, "ghost", `aria-label="Edit ${showDate(iso)}"`)}</div>
      ${entries}</section>`;
  }).join("");
  return range + days;
}
