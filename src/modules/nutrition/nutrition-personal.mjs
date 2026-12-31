import { addDays, dateRange, indexInWeek, shortDate, validDate, weekDays, weekStart } from "./nutrition-dates.mjs";
import { active, copy, equal, labels, newWeek, personal, planKey, record, templateWeek } from "./nutrition-state.mjs";
import { templates, templateContent } from "./nutrition-library.mjs";
import { NutritionInputError } from "./nutrition-actions.mjs";

function check(condition, message) {
  if (!condition) throw new NutritionInputError(message);
}

const supported = date => validDate(date) && /^20/.test(date) && /^20/.test(weekStart(date));
export const defaultRange = date => [weekStart(date), addDays(weekStart(date), 6)];
export const planDates = ({ date, plan }) => plan?.draftRange || plan?.range || defaultRange(date);
export const within = (iso, [from, to]) => iso >= from && iso <= to;
export const datesIn = range => dateRange(range[0], range[1], 84);
export const profileOf = ctx => Object.hasOwn(ctx.data.profiles || {}, ctx.player.id) ? ctx.data.profiles[ctx.player.id] : {};
export const due = ctx => !!profileOf(ctx).review && profileOf(ctx).review <= ctx.today;
export const needsCheck = ctx => !!profileOf(ctx).allergy || due(ctx);

function validRange(fields) {
  const range = [fields.from, fields.to];
  check(range.every(supported) && datesIn(range).length, "Choose dates in order, up to 12 weeks.");
  return range;
}

// The weekly records remain authoritative. A range only links the weeks reviewed together.
export function linkedWeeks(ctx, mode = "draft") {
  const range = mode === "draft" ? planDates(ctx) : ctx.plan?.range || defaultRange(ctx.date);
  const pid = ctx.player.id;
  return Object.entries(ctx.data.plans).flatMap(([key, plan]) => {
    if (key.slice(0, -11) !== pid || !plan[mode]) return [];
    const date = key.slice(-10);
    const bounds = (mode === "draft" && plan.draftRange) || plan.range || defaultRange(date);
    return equal(range, bounds) ? [{ key, date, plan }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

function saveProfile(ctx, fields, next) {
  const row = {};
  for (const name of ["diet", "allergy", "source", "focus", "alternative", "notes", "review"]) {
    row[name] = fields[name]?.trim() || "";
    check(row[name].length <= (name === "notes" ? 400 : 160), "Shorten the profile text.");
  }
  check(!row.review || supported(row.review), "Enter a valid review date.");
  check(!row.allergy || (row.source && fields.verified), "Record the source and confirm the allergy information.");
  next.profiles = { ...next.profiles, [ctx.player.id]: row };
  if (!Object.values(row).some(Boolean)) delete next.profiles[ctx.player.id];
  return { message: "Private profile saved" };
}

function clearRecord(next, key, end = false) {
  const plan = next.plans[key];
  delete plan.draft;
  delete plan.draftRange;
  if (end) {
    delete plan.live;
    delete plan.range;
    plan.ack = false;
  }
  if (!plan.live) {
    if (!plan.chat?.length) delete next.plans[key];
    else plan.alerts = [];
  }
}

function draftAt(next, id, iso, range) {
  const plan = next.plans[planKey(id, iso)] ??= {};
  plan.draft ??= copy(plan.live || newWeek());
  plan.draftRange = range;
  return plan.draft[indexInWeek(iso)];
}

// Keep existing dates intact. Only extend the weekly pattern into newly included dates.
function planRange(ctx, fields, next) {
  const bounds = validRange(fields);
  const sequence = datesIn(bounds);
  const current = planDates(ctx);
  const id = ctx.player.id;
  const changed = new Set(sequence.map(weekStart));
  const previous = ctx.week ? [...linkedWeeks(ctx), ...linkedWeeks(ctx, "live")] : [];
  const prior = new Set(previous.map(item => item.date));
  for (const monday of new Set([...prior, ...changed])) {
    const existing = record(ctx.data, id, monday);
    check(!personal(existing) || prior.has(monday),
      "Another plan starts the week of " + shortDate(monday) + ". Choose dates outside that week.");
    check(!existing?.draft || equal(existing.draftRange || existing.range || defaultRange(monday), current),
      "Review the other draft for " + shortDate(monday) + " before changing dates.");
  }
  const pattern = newWeek();
  if (ctx.week) {
    for (const iso of datesIn(current)) {
      if (!prior.has(weekStart(iso))) continue;
      const i = indexInWeek(iso);
      const row = personal(record(ctx.data, id, iso))?.[i];
      if (row) pattern[i] = row;
    }
  }
  for (const monday of new Set([...changed, ...prior])) {
    const key = planKey(id, monday);
    if (!changed.has(monday) && !next.plans[key]?.live) {
      clearRecord(next, key);
      continue;
    }
    const week = weekDays(monday).map((iso, i) => {
      if (!within(iso, bounds)) return {};
      if (within(iso, current)) return copy(personal(record(ctx.data, id, iso))?.[i] || {});
      return fields.repeat ? copy(pattern[i]) : {};
    });
    const row = next.plans[key] ??= {};
    row.draft = week;
    row.draftRange = bounds;
  }
  return within(ctx.date, bounds) ? ctx.date : bounds[0];
}

function addMeals(next, id, target, range, week, repeat) {
  let count = 0;
  for (const iso of datesIn(range)) {
    if (!repeat && weekStart(iso) !== weekStart(target)) continue;
    const source = week[indexInWeek(iso)];
    for (const [slot, meal] of Object.entries(source)) {
      const row = draftAt(next, id, iso, range);
      if (row[slot]) continue;
      row[slot] = copy(meal);
      count++;
    }
  }
  return count;
}

function build(ctx, fields, next) {
  const kit = templates(next)[Number(fields.kit)];
  check(kit || (!ctx.week && fields.kit === "-1"), "Choose a template.");
  const single = kit && fields.sourceDay !== "week";
  check(!single || kit.days.includes(Number(fields.sourceDay)), "Choose a day in the template.");
  const date = ctx.week ? ctx.date : planRange(ctx, fields, next);
  const target = single ? fields.targetDay : date;
  const range = ctx.week ? planDates(ctx) : validRange(fields);
  check(supported(target) && within(target, range), "Choose a day in the plan period.");
  if (kit) {
    const count = addMeals(next, ctx.player.id, target, range, templateContent(kit, target, fields.sourceDay), !ctx.week && !single);
    check(count, "No new slots to add. Check your dates or edit individual meals in Day.");
  }
  return { view: single || !kit ? "day" : "", date: target, message: "Private draft saved" };
}

export function reuseOptions(ctx) {
  return [-7, 0].flatMap(delta => {
    const date = addDays(weekStart(ctx.date), delta);
    const next = addDays(date, 7);
    const source = personal(record(ctx.data, ctx.player.id, date));
    if (!active(source)) return [];
    const target = record(ctx.data, ctx.player.id, next);
    const bounds = planDates({ plan: target, date: next });
    const available = weekDays(next).flatMap((iso, i) => !within(iso, bounds) ? [] :
      Object.entries(source[i]).filter(([k]) => !personal(target)?.[i][k]).map(([k, m]) => ({ iso, title: m[2], k })));
    return [{ date, next, bounds, available, source }];
  });
}

function reuse(ctx, fields, next) {
  const choice = reuseOptions(ctx).find(item => item.date === fields.source);
  check(choice?.available.length, "Choose a week with available slots.");
  const { source, bounds, next: target, available } = choice;
  addMeals(next, ctx.player.id, target, bounds, templateWeek(source), false);
  return { date: available[0].iso, message: "Copied to draft · " + available.length + " meals" };
}

export function matchingDays(ctx) {
  return datesIn(planDates(ctx)).filter(iso => iso >= ctx.date && indexInWeek(iso) === indexInWeek(ctx.date));
}

function saveMeal(ctx, fields, next, remove) {
  const { player, date, temp: { slot } } = ctx;
  const { ptime, pplace, ptitle, pnote = "", pamount = "", palt = "" } = fields;
  const range = planDates(ctx);
  check(labels[slot] && within(date, range), "Choose a day in the plan period.");
  check(remove ? ctx.week?.[indexInWeek(date)][slot] : ptitle && ptime && pplace, "Add time, meal title and location.");
  const dates = fields.repeat && !remove ? matchingDays(ctx) : [date];
  const selected = remove ? [] : Object.keys(fields).filter(key => key.startsWith("also:") && fields[key]).map(key => key.slice(5));
  const allowed = weekDays(date);
  for (const iso of selected) {
    check(iso !== date && allowed.includes(iso) && within(iso, range), "Choose another day in this week and plan period.");
  }
  let skipped = 0;
  for (const iso of [...dates, ...selected]) {
    const target = record(ctx.data, player.id, iso);
    check(!personal(target) || equal(planDates({ plan: target, date: iso }), range), "Another plan uses this week. Review its dates first.");
    const existing = personal(target)?.[indexInWeek(iso)][slot];
    if (iso !== date && existing && !fields.replace && !selected.includes(iso)) { skipped++; continue; }
    const row = draftAt(next, player.id, iso, range);
    if (remove) delete row[slot];
    else row[slot] = [ptime, pplace, ptitle, pnote, pamount, palt];
  }
  return { ...mealDestination(ctx), message: skipped ? "Draft saved · Existing meals kept: " + skipped : "Saved to draft · Player app unchanged" };
}

function share(ctx, fields, next) {
  const group = linkedWeeks(ctx);
  check(group.some(({ plan }) => active(plan.draft) || plan.live), "Add a personal meal first.");
  check(!group.some(({ plan }) => plan.alerts?.length), "Review club menu changes before sharing.");
  check(!needsCheck(ctx) || fields.reviewed, "Review the profile and confirm the meal choices.");
  for (const { key } of group) {
    const plan = next.plans[key];
    if (!active(plan.draft)) {
      clearRecord(next, key, !!plan.live);
      continue;
    }
    const priorRange = plan.range || defaultRange(key.slice(-10));
    const nextRange = plan.draftRange || priorRange;
    if (!equal(plan.live, plan.draft) || !equal(priorRange, nextRange)) plan.ack = false;
    plan.live = plan.draft;
    plan.range = nextRange;
    delete plan.draft;
    delete plan.draftRange;
  }
  const destination = group.find(({ plan }) => active(plan.draft));
  if (!destination) return { message: "Personal meals removed · The reviewed dates now follow the club menu" };
  const date = currentSharedDate(ctx, next, destination.date);
  return { date, message: "Shared privately with " + ctx.player.name };
}

function currentSharedDate(ctx, next, fallback) {
  if (record(next, ctx.player.id, ctx.date)?.live && within(ctx.date, planDates(ctx))) return ctx.date;
  const week = record(next, ctx.player.id, fallback).live;
  const i = week.findIndex(day => Object.keys(day).length);
  return addDays(fallback, i);
}

function stop(ctx, next, end) {
  const live = end ? linkedWeeks(ctx, "live") : [];
  for (const { key } of linkedWeeks(ctx)) clearRecord(next, key);
  for (const { key } of live) clearRecord(next, key, true);
  return { message: end ? "Plan ended · Other weeks and messages kept" : "Draft discarded" };
}

function mealDestination(ctx) {
  return { view: ctx.planReturn ?? "day", fromInbox: !!ctx.planFromInbox, planReturn: null, planFromInbox: false };
}

// Remember how the editor was opened, even after switching the meal type.
function openMeal(ctx, date, slot) {
  check(weekDays(ctx.date).includes(date) && Number.isInteger(slot) && labels[slot] &&
    within(date, planDates(ctx)), "Choose a meal in this week's plan.");
  const view = ["chat", "inbox", "day"].includes(ctx.view) ? ctx.view : "";
  return { view: "meal", date, temp: { slot }, planReturn: view, planFromInbox: !!ctx.fromInbox };
}

export function personalAction(ctx, action, key, fields) {
  if (action === "archivePlan" && ctx.plan?.live && ctx.player.linked === true) return { view: action };
  if (action === "revokePlan" && ctx.player?.archives?.some(row => row.id === key && row.weeks.includes(weekStart(ctx.date)))) {
    return { view: action, temp: { archiveId: key } };
  }
  if (action === "cancelPersonal") return mealDestination(ctx);
  if (action === "openPersonal") {
    const [date, slot] = key.split("/");
    check(/^[0-7]$/.test(slot), "Choose a valid meal.");
    return openMeal(ctx, date, Number(slot));
  }
  if (action === "meal") return openMeal(ctx, ctx.date, Number(key));
  if (action === "removeMeal") return { view: "removeMeal", temp: ctx.temp };
  if (action === "newMeal") {
    const day = ctx.week?.[indexInWeek(ctx.date)];
    const slot = labels.findIndex((_, i) => !day?.[i] && !ctx.published?.m[i]);
    if (slot !== -1) return openMeal(ctx, ctx.date, slot);
    return { view: "day", message: "All slots are filled. Select a meal to edit." };
  }
  if (action === "copyToDraft") return { write: "reuseWeek", temp: { source: key } };
  if (["profile", "planDates", "reuse"].includes(action)) return { view: action };
  if (action === "checkDates") {
    const bounds = validRange(fields);
    return { view: "checkDates", temp: { bounds, repeat: !!fields.repeat } };
  }
  if (action === "review" && ctx.view === "reviewShare") {
    const date = linkedWeeks(ctx).find(({ plan }) => plan.alerts?.length)?.plan.alerts[0];
    if (date) return { view: "review", date };
  }
}

export function savePersonal(ctx, op, fields, next) {
  if (!["saveProfile", "applyDates", "reuseWeek", "savePersonal", "build", "removeYes", "confirmShare", "discardYes", "endYes"].includes(op)) return;
  check(ctx.player && ctx.roster.some(row => row.id === ctx.player.id), "Choose a player.");
  if (op === "saveProfile") return saveProfile(ctx, fields, next);
  if (op === "applyDates") {
    const { bounds: [from, to], repeat } = ctx.temp;
    const date = planRange(ctx, { from, to, repeat }, next);
    return { date, view: "day", message: "Dates saved to draft" };
  }
  if (op === "reuseWeek") return reuse(ctx, ctx.temp, next);
  if (op === "build") return build(ctx, fields, next);
  if (op === "savePersonal" || op === "removeYes") return saveMeal(ctx, fields, next, op === "removeYes");
  if (op === "confirmShare") return share(ctx, fields, next);
  return stop(ctx, next, op === "endYes");
}
