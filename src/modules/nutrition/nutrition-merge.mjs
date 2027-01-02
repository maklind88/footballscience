import { copy, equal } from "./nutrition-state.mjs";

// Only unsent edits are eligible for one retry. Never replay a publish, delete,
// order, message or read receipt. A conflicting edit always needs review.
const drafts = new Set(["saveMeal", "savePersonal", "saveDayMeals", "saveWeekMeals", "saveNote", "saveProfile", "build", "applyDates",
  "reuseWeek", "saveFood", "eduSave", "applyFood", "storeWeek"]);
const activity = ["ack", "pending", "reply", "chat"];

function content(plan) {
  const value = { ...plan };
  for (const key of activity) delete value[key];
  return value;
}

export function mergeDraft(op, before, draft, current) {
  if (!drafts.has(op)) return;
  const { plans, ...base } = before;
  const { plans: latest, ...rest } = current;
  if (!latest || !equal(base, rest)) return;
  const next = copy(draft);
  for (const key of new Set([...Object.keys(plans), ...Object.keys(latest)])) {
    const old = plans[key], updated = latest[key], candidate = next.plans[key];
    if (equal(old, updated)) continue;
    if (!equal(content(old), content(updated))) return;
    if (equal(old, candidate)) {
      if (updated) next.plans[key] = copy(updated);
      else delete next.plans[key];
      continue;
    }
    if (!candidate || !updated) return;
    for (const field of activity) {
      if (!equal(candidate[field], old?.[field])) return;
      if (Object.hasOwn(updated, field)) candidate[field] = copy(updated[field]);
      else delete candidate[field];
    }
  }
  return next;
}
