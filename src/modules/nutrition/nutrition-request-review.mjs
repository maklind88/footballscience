import { equal, labels, openRequests } from "./nutrition-state.mjs";
import { indexInWeek, shortDate } from "./nutrition-dates.mjs";
import { checkbox, clean } from "./nutrition-renderer.mjs";

// Exact slot from a player's meal-specific question. Free text stays generic.
export function requestSlot(message) {
  const [label, time] = message.text.split(" · ");
  return /^\d\d:\d\d$/.test(time || "") ? labels.indexOf(label) : -1;
}

function relatedChanges(group) {
  return group.flatMap(({ plan, key, date }) => openRequests(plan).flatMap(request => {
    const day = indexInWeek(request.n);
    const prior = plan.live?.[day] || {}, after = plan.draft?.[day] || {};
    const k = requestSlot(request);
    const changed = labels.filter((_, slot) => (k < 0 || slot === k) && !equal(prior[slot], after[slot]));
    return changed.length ? [{ key, request, field: "close-" + date + "-" + request.index, changed }] : [];
  }));
}

export function resolutionChoices(group) {
  const choices = relatedChanges(group);
  if (!choices.length) return "";
  return `<fieldset class="ni-resolve"><legend>Resolve with this update?</legend>
    <small>Only select requests this change addresses. The player will see the status.</small>
    ${choices.map(({ request, field, changed }) => checkbox(shortDate(request.n) + " · " + changed.join(", ") +
      " — " + clean(request.text), field, false)).join("")}</fieldset>`;
}

export function resolveWithPublication(group, next, fields) {
  for (const { key, request, field } of relatedChanges(group)) {
    const plan = next.plans[key];
    if (fields[field] !== "on" || !plan?.chat?.[request.index]) continue;
    plan.resolved = [...new Set([...(plan.resolved || []), request.index])];
    if (request.index === plan.chat.length - 1) plan.pending = false;
  }
}
