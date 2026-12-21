import { continuationSeasons } from "./domain.mjs";
import { button, seasonLabel } from "./ui.mjs";

function byNextReview(a, b) {
  if (a.cadence === "matches-5") return b.cadence === "matches-5" ? a.nextMatch - b.nextMatch : 1;
  if (b.cadence === "matches-5") return -1;
  return a.dueDate.localeCompare(b.dueDate);
}

export function agenda({ model, season }) {
  return model.followUps.filter(item => item.seasonId === season.id && item.status === "open")
    .sort(byNextReview);
}

export function earlierOpen({ model, season }) {
  const prior = new Set(model.seasons.filter(s => s.endsOn < season.startsOn).map(s => s.id));
  return model.followUps.filter(item => prior.has(item.seasonId) && item.status === "open")
    .sort(byNextReview);
}

export function nextAction({ model, season, today }, item) {
  if (item.seasonId === season.id) {
    const primary = button("checkin", "Check in", item.id, "sr-primary");
    const allowMove = item.cadence !== "matches-5" && item.dueDate && today <= season.endsOn &&
      item.history.at(-1)?.date !== season.endsOn && !(today === season.endsOn && item.dueDate === today);
    return allowMove ? `<div class="sr-tools sr-due-actions">${primary}${button("reschedule", "Reschedule", item.id, "sr-link")}</div>` : primary;
  }
  if (continuationSeasons(model, item).some(s => s.id === season.id)) return button("reschedule", "Reschedule", item.id);
  return button("open-follow", "Open " + seasonLabel(model, item.seasonId), item.id);
}

// A scheduled match can prompt a question. Only a check-in confirms it.
export function splitAgenda(state) {
  const open = agenda(state);
  const matches = state.season.startsOn <= state.today && open.some(item => item.cadence === "matches-5")
    ? state.matchCount?.(state.season) : null;
  const due = [], upcoming = [];
  for (const item of open) {
    const ready = item.cadence === "matches-5"
      ? Number.isSafeInteger(matches) && Number.isSafeInteger(item.nextMatch) && item.nextMatch > 0 &&
        item.nextMatch % 5 === 0 && matches >= item.nextMatch
      : item.dueDate <= state.today;
    (ready ? due : upcoming).push(item);
  }
  return { due, upcoming };
}
