import { addDays, showDate, weekDays } from "./nutrition-dates.mjs";
import { dayDraft, education, equal, hasMeals, labels, saveClubMeal, times } from "./nutrition-state.mjs";
import { mealPrefill, reviewMenu } from "./nutrition-bulk-model.mjs";
import { NutritionInputError } from "./nutrition-actions.mjs";

export const isTravel = day => !!(day.away || day.extra === 7 || /travel/i.test(day.activity));
export const isTraining = day => !isTravel(day) && day.extra !== 8 && !day.game &&
  /^(Training\b|Activation\b|Two sessions\b)/.test(day.activity);
export const scheduled = day => !!(day.activity || day.game || isTravel(day)) && day.extra !== 8 && !/^off\b/i.test(day.activity);
const reject = message => { throw new NutritionInputError(message); };
const validTime = time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
export const fieldName = (iso, k, key) => key + "-" + iso + "-" + k;

// Only propose same-day service times. Never shift existing meals or user-defined times.
export function kickoffTimes(day) {
  if (!day.game || !day.away) return {};
  const found = day.activity?.match(/\b([01]\d|2[0-3]):([0-5]\d)\b/);
  if (!found) return {};
  const start = Number(found[1]) * 60 + Number(found[2]);
  const clock = mins => String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0");
  const suggested = {};
  const before = start - 180, after = start + 150;
  if (before >= 300) suggested[before < 600 ? 0 : before < 855 ? 1 : 2] = clock(before);
  if (after < 1440) suggested[after < 855 ? 1 : after < 1050 ? 2 : 3] = clock(after);
  // Keep a suggested pickup out of the match itself, including the travel snack.
  times.forEach((value, k) => {
    const [h, m] = value.split(":").map(Number);
    const minutes = h * 60 + m;
    if (!suggested[k] && minutes >= start - 60 && minutes < after && start >= 90) {
      suggested[k] = clock(start - 90);
    }
  });
  return suggested;
}

export function suggestedService(data, day, k) {
  const [time, venue] = mealPrefill(data, k);
  const away = isTravel(day);
  const suggested = !data.servingDefaults?.[k] && !data.defaults?.[k] && !(k === 0 && data.b)
    ? kickoffTimes(day)[k] : "";
  const location = venue && !(away && venue === "Club") ? venue :
    !away ? "Club" : k === 7 ? "Team bus" : day.away && k === 3 ? "Stadium" : "Hotel";
  return [suggested || time || times[k], location];
}

// Use the same day snapshots as the calendar, including manually chosen day types.
export function weekRows(ctx) {
  const { date, data, schedule } = ctx;
  const rows = weekDays(date).map(iso => {
    const day = dayDraft(data, iso, schedule);
    const fields = ctx.temp?.weekFields || {};
    const previous = data.d[addDays(iso, -7)];
    return {
      iso, day, previous, away: isTravel(day), training: isTraining(day),
      included: scheduled(day) || hasMeals(day) || hasMeals(data.p[iso]) ||
        labels.some((_, k) => fields[fieldName(iso, k, "meal")]),
    };
  });
  if (!rows.some(r => r.included)) {
    for (const r of rows) r.included = r.day.extra !== 8 && !/^off\b/i.test(r.day.activity);
  }
  return rows;
}

// A weekly paste is intentionally narrower than the month importer. Refuse a partial
// import rather than silently dropping dates or mapping an unknown meal heading.
export function weekPaste(ctx, text) {
  const lines = text.split(/\r?\n/).filter(s => s.trim());
  const columns = lines[0]?.split(lines[0].includes("\t") ? "\t" : "|") || [];
  const header = columns.some(cell => /^(date|datum|service date|meal date)$/i.test(cell.trim()));
  if (!header && columns.length === 4) lines.unshift("Date|Breakfast|Lunch|Snack");
  const result = reviewMenu({ ...ctx, view: "importMenu" }, {
    menuTable: lines.join("\n"), menuPlace: "Club", menuColumns: "auto",
  });
  if (result.reasons.length) reject(result.reasons.slice(0, 3).join(". "));
  const days = weekDays(ctx.date);
  if (result.rows.some(row => !days.includes(row.date))) {
    reject("Some dates are outside this week. Use Import menu in the calendar for multiple weeks.");
  }
  return result.rows;
}

function updateDish(row, k, fields) {
  const { iso, day } = row;
  const read = key => fields[fieldName(iso, k, key)];
  const title = read("meal"), old = day.m[k];
  if (title === undefined || (!title && !old)) return false;
  const error = details => reject(showDate(iso) + " · " + labels[k] + " · " + details);
  if (!title) error("Use the day’s meal editor to remove a saved meal.");
  const [time, place] = [read("time"), read("place")];
  if (!validTime(time) || !place || place.length > 100 || title.length > 100) error("Check the name, time and location.");
  let details = read("details") ?? old?.[3] ?? "";
  if (old && old[2] !== title && old[3] === details && !read("reuse")) details = "";
  if (details.length > 400) error("Shorten the description.");
  const meal = [time, place, title, details];
  if (old && equal(old.slice(0, 4), meal)) return false;
  saveClubMeal(day, k, meal);
  return true;
}

// Apply to a detached copy only. Blank days, published data, catering records and
// individual plans are left untouched. Only explicitly selected days can be published.
export function applyWeek(ctx, fields, next) {
  let edits = 0, flagged = false;
  for (const row of weekRows({ ...ctx, data: next })) {
    const { day, iso } = row;
    let touched = false;
    for (const k of labels.keys()) {
      if (!updateDish(row, k, fields)) continue;
      if (day.m[k][4] === 2) flagged = true;
      touched = true;
    }
    const note = fields["why-" + iso];
    const pair = education(next, day);
    if (note !== undefined && note !== pair[0]) {
      if (!hasMeals(day)) reject(showDate(iso) + " · Add a meal before saving a day message.");
      if (note.length > 160) reject(showDate(iso) + " · Shorten the day message.");
      day.a = [note, note ? pair[1] : ""];
      touched = true;
    }
    if (!touched) continue;
    next.d[iso] = day;
    edits++;
  }
  return { edits, flagged };
}
