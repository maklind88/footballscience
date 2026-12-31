import { addDays, dateRange, indexInWeek, validDate, weekDays, weekStart } from "./nutrition-dates.mjs";
import { dayDraft, equal, hasMeals, names, saveClubMeal, times } from "./nutrition-state.mjs";
import { NutritionInputError } from "./nutrition-actions.mjs";

function requireInput(value, message) {
  if (!value) throw new NutritionInputError(message);
}

const withinCalendar = iso => validDate(iso) && iso.startsWith("20");
const validTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const draftMeal = meal => [...meal.slice(0, 4), 0];
export const defaultMeal = (data, slot) => (slot === 0 && data.b) || data.defaults?.[slot] || null;
export const mealCount = week => week.reduce((n, meals) => n + Object.keys(meals).length, 0);

export function clubWeek({ data, date }) {
  return weekDays(date).map(iso => Object.fromEntries(Object.entries(data.d[iso]?.m || {})
    .map(([slot, meal]) => [slot, draftMeal(meal)])));
}

function spreadsheetDate(value) {
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/);
  return us ? [us[3], us[1].padStart(2, "0"), us[2].padStart(2, "0")].join("-") : value;
}

function importedRows({ data }, fields) {
  const raw = fields.menuTable || "";
  requireInput(raw.length <= 50000 && !raw.includes("\0"), "Paste up to 50,000 characters of plain text.");
  const found = new Map();
  const skipped = [];
  let columns;
  const labels = names.map(label => label.toLowerCase());
  for (const [index, line] of raw.split(/\r\n?|\n/).entries()) {
    if (!line.trim()) continue;
    const [first, ...cells] = line.split(line.includes("\t") ? "\t" : "|").map(s => s.trim());
    if (!found.size && !columns && /^(date|datum)$/i.test(first)) {
      columns = cells.map(label => labels.indexOf(label.toLowerCase()));
      requireInput(columns.length && !columns.includes(-1) && new Set(columns).size === columns.length,
        "Use Date followed by Breakfast, Lunch, Snack or Dinner. Each heading can appear once.");
      continue;
    }
    const date = spreadsheetDate(first);
    // The legacy editor trims trailing whitespace, including trailing empty Excel cells.
    columns ??= cells.length === 1 ? [1] : [0, 1, 2, 3];
    if (!withinCalendar(date) || found.has(date) || cells.length > columns.length ||
      !cells.some(Boolean) || cells.some(value => value.length > 100)) {
      skipped.push(index + 1);
      continue;
    }
    const meals = {};
    cells.forEach((title, i) => {
      if (!title) return;
      const slot = columns[i];
      const defaults = defaultMeal(data, slot);
      const place = defaults?.[1] || fields.menuPlace;
      requireInput(place && place.length <= 100, "Enter a fallback location or set meal defaults.");
      meals[slot] = [defaults?.[0] || times[slot], place, title, "", 0];
    });
    const breakfast = defaultMeal(data, 0);
    if (!meals[0] && fields.addBreakfast && breakfast && !data.d[date]?.m[0] && !data.p[date]?.m[0]) {
      meals[0] = draftMeal(breakfast);
    }
    found.set(date, meals);
  }
  requireInput(found.size && found.size <= 62, "Paste 1–62 valid dates. Use one row per date and up to 100 characters per meal.");
  const rows = Array.from(found, ([date, meals]) => ({ date, meals })).sort((a, b) => a.date.localeCompare(b.date));
  return { rows, skipped };
}

function copyRows({ data, date, temp }, fields) {
  const single = temp.single;
  const slot = Number(fields.copySlot);
  requireInput(!single || (names[slot] && data.d[date]?.m[slot]), "Choose a meal from the selected day.");
  const dates = dateRange(fields.from, fields.to);
  requireInput(dates.length && dates.every(withinCalendar), "Select a period of 1–62 days.");
  const rows = [];
  for (const target of dates) {
    const index = indexInWeek(target);
    if (!fields["weekday" + index]) continue;
    const source = single ? date : addDays(weekStart(date), index);
    if (source === target || !hasMeals(data.d[source])) continue;
    const meals = data.d[source].m;
    rows.push({ date: target, meals: single ? { [slot]: meals[slot] } : meals, source });
  }
  requireInput(rows.length, "Choose weekdays with meals and dates outside the source period.");
  return { rows };
}

export function gameSource({ date, data, schedule }, away) {
  const source = Object.keys(data.d).filter(iso => {
    const d = data.d[iso];
    return iso !== date && hasMeals(d) && d.game && (d.away ?? !!schedule(iso)?.away) === away;
  }).sort().reverse().find(iso => iso < date);
  const meals = source ? data.d[source].m : Object.fromEntries(names.flatMap((_, k) => {
    const m = defaultMeal(data, k);
    return m ? [[k, m]] : [];
  }));
  return { source, meals };
}

function templateRows(ctx, fields) {
  const { data, temp } = ctx;
  const date = fields.target;
  requireInput(withinCalendar(date), "Choose a valid target date.");
  if (temp.game) {
    const meals = {};
    const original = gameSource(ctx, temp.game === "away").meals;
    for (const [k, label] of names.entries()) {
      const title = fields["gameTitle" + k];
      if (!title) continue;
      const time = fields["gameTime" + k];
      const place = fields["gamePlace" + k];
      requireInput(validTime(time) && place && place.length <= 100 && title.length <= 100,
        "Enter a time and location for " + label.toLowerCase() + ".");
      meals[k] = [time, place, title, title === original[k]?.[2] ? original[k][3] : "", 0];
    }
    requireInput(Object.keys(meals).length, "Add at least one meal.");
    return { rows: [{ date, meals }] };
  }
  const kit = data.clubWeeks?.[temp.index];
  requireInput(kit, "Choose a saved club week.");
  return { rows: weekDays(date).flatMap((iso, i) => Object.keys(kit.week[i]).length ? [{ date: iso, meals: kit.week[i] }] : []) };
}

// Rebuild the candidate from the source fields on both preview and submit.
// Only the draft side is writable. No player content or order status is copied.
export function reviewMenu(ctx, fields, replace = false) {
  const { data, view } = ctx;
  const source = view === "importMenu" ? importedRows : view === "copyMenu" ? copyRows : templateRows;
  const { rows, skipped = [] } = source(ctx, fields);
  const writes = [];
  let conflicts = 0, unchanged = 0;
  for (const row of rows) {
    requireInput(withinCalendar(row.date), "Choose a date within the supported calendar.");
    row.items = names.map((_, k) => {
      const incoming = row.meals[k];
      if (!incoming) return null;
      const existing = data.d[row.date]?.m[k];
      const old = existing || data.p[row.date]?.m[k];
      const same = !!existing && equal(existing.slice(0, 4), incoming.slice(0, 4));
      if (same) unchanged++;
      else if (old) conflicts++;
      if (!same && (!old || replace)) writes.push({ date: row.date, k, incoming, source: row.source });
      return { incoming, old, same };
    });
  }
  return { rows, skipped, conflicts, unchanged, writes };
}

function applyMenu(ctx, next) {
  const { temp, schedule } = ctx;
  requireInput(temp.review, "Preview the menu first.");
  const { writes } = reviewMenu(ctx, temp.fields, temp.replace);
  requireInput(writes.length, "There are no new meals to add.");
  let flagged = false;
  for (const { date, k, incoming, source } of writes) {
    const d = dayDraft(next, date, schedule);
    saveClubMeal(d, k, incoming.slice(0, 4));
    if (d.m[k][4] === 2) flagged = true;
    next.d[date] = d;
    const service = (source && ctx.data.catering?.[source]?.[k]) || ctx.data.serviceDefaults?.[k];
    // Existing delivery arrangements belong to the target date. Never reuse an old deadline date.
    if (service && !next.catering?.[date]?.[k]) {
      const { count, supplier, deadline } = service;
      ((next.catering ??= {})[date] ??= {})[k] = { count, supplier, deadline, deadlineDate: addDays(date, -1) };
    }
  }
  return { tab: "calendar", format: "week", date: writes[0].date,
    message: writes.length + (writes.length === 1 ? " meal saved" : " meals saved") +
      " to draft" + (flagged ? " · Review changed orders" : " · Shared menus unchanged") };
}

function saveDefaults(fields, next) {
  const meals = [], service = [];
  for (const [k, name] of names.entries()) {
    const title = fields["defaultMeal" + k];
    const place = fields["defaultPlace" + k];
    const time = fields["defaultTime" + k];
    const details = fields["defaultDetails" + k] || "";
    const count = Number(fields["defaultCount" + k]);
    const supplier = fields["defaultSupplier" + k];
    const deadline = fields["defaultDeadline" + k];
    if (title || place || details) {
      requireInput(title && place && validTime(time) && title.length <= 100 && place.length <= 100 && details.length <= 400,
        name + " needs a title, location and time.");
      meals.push([time, place, title, details, 0]);
    } else meals.push(null);
    if (fields["defaultCount" + k] || supplier || deadline) {
      requireInput(Number.isInteger(count) && count > 0 && count <= 9999 && supplier && supplier.length <= 100 && validTime(deadline),
        name + " needs 1–9,999 portions, a supplier and an order deadline.");
      service.push({ count, supplier, deadline });
    } else service.push(null);
  }
  next.defaults = meals;
  next.b = meals[0];
  next.serviceDefaults = service;
  return { message: "Defaults saved for new meals" };
}

export function saveBulk(ctx, op, fields, next) {
  if (op === "applyMenu") return applyMenu(ctx, next);
  if (op === "saveDefaults") return saveDefaults(fields, next);
  if (op === "saveFocus") {
    const title = fields.focusTitle;
    const description = fields.focusInfo || "";
    requireInput(!description || title, "Add a title or clear both fields to remove the focus.");
    requireInput((title || "").length <= 70 && description.length <= 400, "Shorten the weekly focus.");
    const monday = weekStart(ctx.date);
    if (title) (next.focus ??= {})[monday] = [title, description];
    else if (next.focus) delete next.focus[monday];
    return { message: "Weekly focus saved to draft" };
  }
  if (op === "saveClubWeek") {
    const name = fields.clubName;
    const week = clubWeek(ctx);
    requireInput(mealCount(week), "Add a meal before saving a template.");
    requireInput(name && name.length <= 60 && !next.clubWeeks?.some(t => t.name.toLowerCase() === name.toLowerCase()),
      "Give your club week a unique name.");
    (next.clubWeeks ??= []).push({ name, week });
    return { view: "clubTemplates", message: "Club week saved" };
  }
}
