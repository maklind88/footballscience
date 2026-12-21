import { continuationSeasons } from "./domain.mjs";
import { areaLabel, button, caption, displayDate, e, frequency, nextReview, seasonLabel } from "./ui.mjs";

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

// A fixture in the schedule can prompt a question. Only a check-in confirms the milestone.
function matchPrompt(item, due) {
  return due ? `Has match ${item.nextMatch} been played?` : nextReview(item);
}

function when(item, today, due) {
  if (item.cadence === "matches-5") return e(matchPrompt(item, due));
  const date = displayDate(item.dueDate);
  if (item.dueDate < today) return `<span class="sr-late">Overdue</span>${caption(date)}`;
  if (item.dueDate === today) return `Today${caption(date)}`;
  return e(date);
}

function conversation(state, item, group) {
  const earlier = group === "earlier" && seasonLabel(state.model, item.seasonId);
  const action = group === "upcoming" ? button("open-follow", "View", item.id) : nextAction(state, item);
  return `<div class="sr-row">
    <div class="sr-when">${when(item, state.today, group === "due")}</div>
    <div><p class="sr-summary">${e(item.agreement)}</p>
      ${caption(earlier, frequency(item), item.contact)}</div>
    ${action}
  </div>`;
}

function group(state, key, title, items, limit) {
  if (!items.length) return "";
  const expandable = key === "due" && items.length > limit;
  const expanded = expandable && Boolean(state.showAllDue);
  const shown = expanded ? items : items.slice(0, limit);
  const control = expandable
    ? `<button type="button" class="sr-link" data-sr-action="toggle-due" aria-expanded="${expanded}" aria-controls="sr-due-rows">${expanded ? "Show less" : "Show all " + items.length}</button>`
    : items.length > limit ? caption(`Showing ${shown.length} of ${items.length}`) : "";
  const milestone = key !== "earlier" && items.find(item => item.cadence === "matches-5");
  const shortcut = milestone && !shown.includes(milestone)
    ? button("open-follow", matchPrompt(milestone, key === "due") + " · View match follow-ups", milestone.id, "sr-link") : "";
  return `<section class="sr-agenda-group sr-agenda-${key}">
    <div class="sr-agenda-heading"><h3>${title}</h3>${control}</div>
    <div${expandable ? ' id="sr-due-rows"' : ""}>${shown.map(item => conversation(state, item, key)).join("")}${shortcut}</div>
  </section>`;
}

function nextConversations(state) {
  const open = agenda(state);
  const older = earlierOpen(state);
  if (!open.length && !older.length) return "";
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
  // Keep the next date and any earlier work visible even with a long due list.
  const dueLimit = upcoming.length || older.length ? 2 : 3;
  const futureLimit = Math.max(1, (older.length ? 2 : 3) - Math.min(due.length, dueLimit));
  return `<section class="sr-panel sr-agenda"><div class="sr-between">
    <h2>Next conversations</h2>${button("page", "All follow-ups", "follow", "sr-link")}</div>
    ${group(state, "due", "Due now", due, dueLimit)}
    ${group(state, "upcoming", "Upcoming", upcoming, futureLimit)}
    ${group(state, "earlier", "Still open from earlier seasons", older, Math.max(1, 3 - open.length))}
  </section>`;
}

export function toggleDue(root, state) {
  state.showAllDue = !state.showAllDue;
  root.querySelector(".sr-agenda").outerHTML = nextConversations(state);
  root.querySelector("[data-sr-action=toggle-due]")?.focus({ preventScroll: true });
}

function latest({ model, season, parsed }) {
  const notes = model.reflections.filter(n => !n.archivedAt && n.seasonId === season.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 3);
  if (!notes.length) return "";
  const areas = model.document?.seasonId === season.id ? parsed : null;
  return `<section class="sr-panel sr-recent"><div class="sr-between">
    <h2>Latest reflections</h2>${button("page", "View all", "reflections", "sr-link")}</div>
    ${notes.map(n => `<button type="button" class="sr-row sr-note" data-sr-action="note" data-ref="${e(n.id)}">
      ${caption(displayDate(n.date), n.category, areaLabel(areas, n.area))}<span class="sr-summary">${e(n.text)}</span>
    </button>`).join("")}</section>`;
}

export function overviewActivity(state, prior = "") {
  const next = nextConversations(state);
  const notes = latest(state);
  if (next || notes || state.model.document?.seasonId === state.season.id) return next + prior + notes;
  return `<section class="sr-panel sr-start">
    <h2>What’s worth remembering?</h2>
    <p>Use <strong>Add Reflection</strong> to capture a decision, why you made it and what to check next.</p>
  </section>` + prior;
}
