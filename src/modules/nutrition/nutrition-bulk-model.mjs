import { addDays, dateRange, indexInWeek, validDate, weekDays, weekStart } from "./nutrition-dates.mjs";
import { dayDraft, equal, hasMeals, labels, names, saveClubMeal, times } from "./nutrition-state.mjs";
import { NutritionInputError } from "./nutrition-actions.mjs";

function requireInput(value, message) {
  if (!value) throw new NutritionInputError(message);
}

const withinCalendar = iso => validDate(iso) && iso.startsWith("20");
const validTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const draftMeal = meal => [...meal.slice(0, 4), 0];
export const defaultMeal = (data, slot) => (slot === 0 && data.b) || data.defaults?.[slot] || null;
// A serving time alone can prefill a form, but is never a meal to repeat or publish.
export function mealPrefill(data, slot) {
  const serving = data.servingDefaults?.[slot] || [times[slot], ""];
  return defaultMeal(data, slot) || [...serving, "", ""];
}
export const mealCount = week => week.reduce((n, meals) => n + Object.keys(meals).length, 0);

export function clubWeek({ data, date }) {
  return weekDays(date).map(iso => Object.fromEntries(Object.entries(data.d[iso]?.m || {})
    .map(([slot, meal]) => [slot, draftMeal(meal)])));
}

function spreadsheetDate(value) {
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/);
  const iso = value.match(/^(20\d\d)[-/](\d{1,2})[-/](\d{1,2})$/);
  const parts = us ? [us[3], us[1], us[2]] : iso?.slice(1);
  return parts ? parts.map(part => part.padStart(2, "0")).join("-") : value;
}

const aliases = new Map([
  ["frukost", 0], ["breakfast menu", 0], ["lunch menu", 1], ["snacks", 2], ["mellanmål", 2],
  ["smoothie", 2], ["snack / smoothie", 2], ["middag", 3], ["dinner menu", 3],
  ["am snack", 4], ["pm snack", 2], ["evening snacks", 5], ["travel snacks", 7],
]);

function importedRows({ data }, fields) {
  const raw = fields.menuTable || "";
  requireInput(raw.length <= 50000 && !raw.includes("\0"), "Paste up to 50,000 characters of plain text.");
  const found = new Map();
  const skipped = [];
  const reasons = [];
  const lines = raw.split(/\r\n?|\n/).flatMap((line, index) => line.trim() ?
    [{ number: index + 1, cells: line.split(line.includes("\t") ? "\t" : "|").map(s => s.trim()) }] : []);
  const headings = labels.map(label => label.toLowerCase());
  let columns;
  const dateIndex = lines[0]?.cells.findIndex(label => /^(date|datum|service date|meal date)$/i.test(label)) ?? -1;
  let inferred = "";
  if (dateIndex >= 0) {
    for (const { cells } of lines) cells.unshift(cells.splice(dateIndex, 1)[0] || "");
    columns = lines.shift().cells.slice(1).map(label => {
      const name = label.toLowerCase().replace(/\s+/g, " ");
      return aliases.get(name) ?? headings.indexOf(name);
    });
    requireInput(columns.length && !columns.includes(-1) && new Set(columns).size === columns.length,
      "Use Date followed by unique meal headings. Choose from " + labels.join(", ") + ".");
  } else {
    const width = lines[0]?.cells.length;
    requireInput(!width || ([2, 5].includes(width) && lines.every(line => line.cells.length === width)),
      "Add a heading row such as Date | Breakfast | Lunch. Without headings, every row needs the same one or four meal columns.");
    const auto = fields.menuColumns === "auto";
    const format = auto ? width === 5 ? "full" : "1" : fields.menuColumns || "";
    requireInput(!width || (width === 2 ? /^[0-7]$/.test(format) : format === "full"),
      "Choose the column format for rows without headings, or add a heading row.");
    columns = format === "full" ? [0, 1, 2, 3] : [Number(format)];
    if (auto) inferred = columns.map(k => labels[k]).join(" · ");
  }
  for (const { number, cells: [first, ...cells] } of lines) {
    const date = spreadsheetDate(first);
    const reason = !withinCalendar(date) ? "Invalid date" : found.has(date) ? "Duplicate date" :
      cells.length > columns.length ? "Too many columns" : !cells.some(Boolean) ? "No meal entered" :
      cells.some(value => value.length > 100) ? "Meal name exceeds 100 characters" : "";
    if (reason) {
      skipped.push(number);
      reasons.push(`Row ${number} · ${reason}`);
      continue;
    }
    const meals = {};
    cells.forEach((title, i) => {
      if (!title) return;
      const slot = columns[i];
      const defaults = mealPrefill(data, slot);
      const place = (slot === 1 && fields.lunchPlace) || defaults?.[1] || fields.menuPlace;
      const time = (slot === 1 && fields.lunchTime) || defaults?.[0] || times[slot];
      requireInput(validTime(time), "Enter a valid serving time for " + labels[slot] + ".");
      requireInput(place && place.length <= 100, "Enter a fallback location or set meal defaults.");
      meals[slot] = [time, place, title, "", 0];
    });
    const breakfast = defaultMeal(data, 0);
    if (!meals[0] && fields.addBreakfast && breakfast && !data.d[date]?.m[0] && !data.p[date]?.m[0]) {
      meals[0] = draftMeal(breakfast);
    }
    found.set(date, meals);
  }
  requireInput(found.size || !reasons.length, reasons.slice(0, 3).join(". "));
  requireInput(found.size && found.size <= 62, "Paste 1–62 valid dates. Use one row per date and up to 100 characters per meal.");
  const rows = Array.from(found, ([date, meals]) => ({ date, meals })).sort((a, b) => a.date.localeCompare(b.date));
  return { rows, skipped, reasons, inferred };
}

function copyRows({ data, date, temp, schedule }, fields) {
  const { single, standard } = temp;
  const breakfast = defaultMeal(data, 0);
  requireInput(!standard || breakfast, "Save a standard breakfast first.");
  const slot = Number(fields.copySlot);
  requireInput(!single || (labels[slot] && data.d[date]?.m[slot]), "Choose a meal from the selected day.");
  const dates = dateRange(fields.from, fields.to);
  requireInput(dates.length && dates.every(withinCalendar), "Select a period of 1–62 days.");
  const rows = [];
  for (const target of dates) {
    const index = indexInWeek(target);
    if (!fields["weekday" + index]) continue;
    if (fields.trainingOnly && (standard || single && slot === 0)) {
      const activity = schedule(target)?.activity || "";
      if (!/^(Training\b|Activation\b|Two sessions\b)/.test(activity)) continue;
    }
    if (standard) {
      rows.push({ date: target, meals: { 0: breakfast } });
      continue;
    }
    const source = single || temp.day ? date : addDays(weekStart(date), index);
    if (source === target || !hasMeals(data.d[source])) continue;
    const meals = data.d[source].m;
    rows.push({ date: target, meals: single ? { [slot]: meals[slot] } : meals, source });
  }
  requireInput(rows.length, fields.trainingOnly ? "No team training on these dates. Check your selection." :
    "Choose weekdays with meals and dates outside the source period.");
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
    for (const [k, label] of labels.entries()) {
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
  const { rows, skipped = [], reasons = [], inferred = "" } = source(ctx, fields);
  const writes = [];
  let conflicts = 0, unchanged = 0;
  for (const row of rows) {
    requireInput(withinCalendar(row.date), "Choose a date within the supported calendar.");
    row.items = labels.map((_, k) => {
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
  return { rows, skipped, reasons, conflicts, unchanged, writes, inferred };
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
  const meals = [], service = [], serving = [];
  for (const [k, name] of names.entries()) {
    const title = fields["defaultMeal" + k];
    const place = fields["defaultPlace" + k];
    const time = fields["defaultTime" + k];
    const details = fields["defaultDetails" + k] || "";
    const count = Number(fields["defaultCount" + k]);
    const supplier = fields["defaultSupplier" + k];
    const deadline = fields["defaultDeadline" + k];
    if (title || details) {
      requireInput(title && place && validTime(time) && title.length <= 100 && place.length <= 100 && details.length <= 400,
        name + " needs a title, location and time.");
      meals.push([time, place, title, details, 0]);
    } else meals.push(null);
    if (!title && (place || (time != null && time !== times[k]))) {
      requireInput(validTime(time) && (place || "").length <= 100, name + " needs a valid time and location.");
      serving.push([time, place || ""]);
    } else serving.push(null);
    if (fields["defaultCount" + k] || supplier || deadline) {
      requireInput(Number.isInteger(count) && count > 0 && count <= 9999 && supplier && supplier.length <= 100 && validTime(deadline),
        name + " needs 1–9,999 portions, a supplier and an order deadline.");
      service.push({ count, supplier, deadline });
    } else service.push(null);
  }
  next.defaults = meals;
  if (serving.some(Boolean)) next.servingDefaults = serving;
  else delete next.servingDefaults;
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
