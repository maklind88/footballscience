import { dateLabel, programDates, programInjury } from "./medical-rtp-program-resources-renderer.mjs";

export function renderInjuryShortcut(player, plans, today, text, squadStatus) {
  if (!plans.length) {
    if (!["injured", "rehab", "managed"].includes(squadStatus?.key)) return "";
    return `<div class="medical-injury-shortcut">
      <strong>${text(squadStatus.label)} &middot; No active plan</strong>
      <button type="button" class="medical-injury-edit" data-medical-modal-tab="plan">Create plan</button>
    </div>`;
  }
  // Prefer the current plan, then the last ended one. Do not infer a new injury from an old plan.
  const rank = plan => plan.startDate > today ? 2 : plan.endDate < today ? 1 : 0;
  const ranked = plans.slice().sort((a, b) =>
    rank(a) - rank(b) || (rank(a) === 1 ? b.endDate.localeCompare(a.endDate) : a.startDate.localeCompare(b.startDate)));
  const label = plan => plan.startDate > today ? "Upcoming" : plan.endDate < today ? "Ended" : "Active";
  const first = ranked[0];
  const choice = ranked.length === 1
    ? `<div><strong>${text(programInjury(first))}</strong><small>${label(first)} &middot; ${programDates(first)}</small></div>`
    : `<select aria-label="Saved injury">${ranked.map(plan =>
      `<option value="${text(plan.id)}">${text(plan.injuryType)} &middot; ${label(plan)} ${dateLabel(rank(plan) === 2 ? plan.startDate : plan.endDate)}${plan.bodyArea ? " / " + text(plan.bodyArea) : ""}</option>`
    ).join("")}</select>`;
  return `<div class="medical-injury-shortcut" data-injury-player="${text(player.id)}">
    ${choice}
    <button type="button" class="medical-injury-edit" data-medical-edit-injury-plan="${text(first.id)}">Edit injury</button>
  </div>`;
}
