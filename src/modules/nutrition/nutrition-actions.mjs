import { saveBulk } from "./nutrition-bulk.mjs";
import { quickOrder, saveCatering } from "./nutrition-catering.mjs";
import { resolveWithPublication } from "./nutrition-request-review.mjs";
import { linkedWeeks, savePersonal } from "./nutrition-personal.mjs";
import { addDays, weekStart, shiftPeriod, validDate } from "./nutrition-dates.mjs";
import {
  active, copy, dayDraft, equal, hasMeals, level, scheduleSnapshot, scheduleChanges,
  labels, openRequests, planKey, publishClub, saveClubMeal, templateWeek,
} from "./nutrition-state.mjs";
import { shareable } from "./nutrition-calendar.mjs";
import { templates } from "./nutrition-library.mjs";
import { applyWeek } from "./nutrition-week-model.mjs";

export class NutritionInputError extends Error {}
function check(value, warning) {
  if (!value) throw new NutritionInputError(warning);
}

function submitBatch(ctx, op, fields, next) {
  const { schedule } = ctx;
  if (op === "shareSelected") {
    const days = shareable(ctx).filter(iso => fields["publish" + iso]);
    check(days.length || fields.shareFocus, "Select at least one change to share.");
    if (fields.shareFocus) {
      const monday = weekStart(ctx.date);
      next.focusLive ??= {};
      if (next.focus?.[monday]) next.focusLive[monday] = [...next.focus[monday]];
      else delete next.focusLive[monday];
    }
    for (const iso of days) publishClub(next, iso, schedule);
    return { message: days.length ? "Club menus shared · " + days.length : "Weekly focus updated" };
  }
}

function saveDay(ctx, op, fields, next) {
  const { date, temp, schedule } = ctx;
  const day = dayDraft(next, date, schedule);
  const k = temp.slot;
  if (op === "publish" || op === "withdrawYes") {
    check(ctx.edited && (op === "publish") === hasMeals(day), "Check the menu before sharing.");
    publishClub(next, date, schedule);
    return { message: op === "publish" ? "Club menu shared with the team" : "Club menu unpublished" };
  }
  next.d[date] = day;
  if (op === "confirmTiming") {
    day.reviewed = scheduleSnapshot(schedule(date));
    return { message: "Schedule reviewed · Existing meal times and message kept" };
  }
  if (op === "saveDayMeals") {
    let changed = 0;
    let flagged = 0;
    for (const [slot, name] of labels.entries()) {
      const old = day.m[slot];
      const title = fields["dish" + slot];
      const time = fields["at" + slot];
      const place = fields["venue" + slot];
      if (title === undefined || (!title && !old)) continue;
      check(title, name + " needs a title. Use the individual meal editor to remove an existing meal.");
      check(time && (place || (!old && fields.defaultVenue)), "Enter a time and location for " + name.toLowerCase() + ".");
      // A title change is a new dish. Only carry the previous description
      // across when staff explicitly chose to reuse it.
      const description = fields["description" + slot];
      const sameTitle = title === old?.[2];
      const keep = sameTitle || fields["reuse" + slot] || description !== old?.[3];
      const text = keep ? description ?? (sameTitle ? old?.[3] : "") : "";
      const meal = [time, place || fields.defaultVenue, title, text || ""];
      if (old && equal(old.slice(0, 4), meal)) continue;
      saveClubMeal(day, slot, meal);
      if (day.m[slot][4] === 2) flagged++;
      changed++;
    }
    check(changed, "Add or edit at least one meal.");
    return { message: flagged ? "Draft saved · Check changed orders with the caterer" : "Day saved as a draft" };
  }
  if (op === "saveMeal") {
    const old = day.m[k];
    const stale = old && fields.title !== old[2] && fields.details === old[3] && !fields.reuseDetails;
    const meal = [fields.time, fields.place, fields.title, stale ? "" : fields.details || ""];
    check(labels[k] && meal[0] && meal[1] && meal[2], "Enter a meal title, time and location.");
    saveClubMeal(day, k, meal);
    if (k === 0 && fields.regular) next.b = [...meal, 0];
    return { message: day.m[k][4] === 2 ? "Saved · Review the existing order" : "Meal saved to draft" };
  }
  if (op === "removeYes") {
    check(!day.m[k][4] || fields.catering, "Check the existing order with the caterer before removing it.");
    delete day.m[k];
    if (next.catering?.[date]) delete next.catering[date][k];
    return { message: "Removed from draft · Check with caterer" };
  }
  if (op === "undoOrder") {
    const undo = ctx.undo;
    check(undo && date === undo.date && day.m[undo.slot]?.[4] === undo.set, "Review the current order status first.");
    day.m[undo.slot][4] = undo.previous;
    if (!undo.hadDetails && next.catering?.[date]) delete next.catering[date][undo.slot];
    return { message: "Previous order status restored" };
  }
  if (op === "updateOrder") {
    const undo = { date, slot: k, previous: day.m[k][4], set: temp.order, hadDetails: !!next.catering?.[date]?.[k] };
    if (temp.order === 1 && next.serviceDefaults?.[k] && !next.catering?.[date]?.[k]) {
      ((next.catering ??= {})[date] ??= {})[k] = { ...next.serviceDefaults[k], deadlineDate: addDays(date, -1) };
    }
    day.m[k][4] = temp.order;
    return { undo, message: labels[k] + (temp.order ? " marked ordered" : " moved to To order") };
  }
  if (op === "saveNote") {
    check(fields.one || (temp.fromSchedule && level(temp) < 0), "Write one short sentence for the team.");
    const { current, timing } = scheduleChanges(next, date, schedule);
    const prior = day.reviewed || next.p[date];
    day.reviewed = timing ? { ...current, activity: prior.activity || "", away: !!prior.away } : current;
    day.c = temp.c;
    day.md = !!fields.md;
    day.game = !!fields.game;
    day.extra = day.md || day.game ? 0 : Number(fields.extra || 0);
    const pair = [fields.one, fields.long];
    day.a = !fields.one || equal(pair, next.t[level(day)]) ? null : pair;
    return { message: "Day message saved" };
  }
}

function saveLibrary(ctx, op, fields, next) {
  if (op === "eduSave") {
    check(fields.shortText, "Add one short sentence.");
    next.t[ctx.edu] = [fields.shortText, fields.longText];
    return { message: "Message saved · Review matching drafts before sharing" };
  }
  if (op === "saveFood") {
    const { foodKind, foodTitle, foodTime, foodPlace, foodDetails } = fields;
    check(labels[foodKind] && foodTime && foodPlace && foodTitle, "Enter a title, location and time.");
    next.foods.push({ k: Number(foodKind), m: [foodTime, foodPlace, foodTitle, foodDetails, 0] });
    return { message: "Meal template saved" };
  }
  if (op === "applyFood") {
    const { target } = fields;
    check(validDate(target), "Choose a date.");
    const { k, m } = next.foods[ctx.temp.k];
    const day = dayDraft(next, target, ctx.schedule);
    check(!day.m[k], "This meal already exists. Choose a different date.");
    day.m[k] = [...m.slice(0, 4), 0];
    next.d[target] = day;
    return { tab: "calendar", date: target, message: "Meal added to draft" };
  }
}

function savePlan(ctx, op, fields, next) {
  const { player, date, temp, week } = ctx;
  check(player && ctx.roster.some(row => row.id === player.id), "Choose a player.");
  const key = planKey(player.id, date);
  const plan = next.plans[key];
  check(plan, "Open the player plan first.");
  if (op === "resolveRequest" || op === "reopenRequest") {
    const i = temp.index;
    check(Number.isInteger(i) && plan.chat?.[i]?.type === "Adjustment", "Open the request first.");
    const resolved = new Set(plan.resolved);
    if (op === "resolveRequest") resolved.add(i);
    else resolved.delete(i);
    plan.resolved = [...resolved];
    if (i === plan.chat.length - 1) plan.pending = false;
    return { view: "chat", replyTarget: null, declining: false, message: op === "resolveRequest" ? "Adjustment resolved" : "Adjustment reopened" };
  }
  if (op === "clearReview") {
    plan.alerts = plan.alerts.filter(iso => iso !== date);
    return { message: "Personal meals kept" };
  }
  if (op === "storeWeek") {
    const name = fields.tplName;
    check(name && !templates(next).some(t => t.name.toLowerCase() === name.toLowerCase()), "Give your template a unique name.");
    check(active(week), "Add a meal before saving a template.");
    next.saved.push({ name, week: templateWeek(week) });
    return { message: "Saved under Templates · Player plans" };
  }
  if (op === "readChat" || op === "send") {
    plan.pending = false;
    if (op === "send") {
      check(!(plan.chat?.length >= 100), "This week’s conversation has reached its message limit.");
      check((plan.live || plan.chat?.length) && fields.msg, "Write a reply to this player.");
      const index = fields.answerTo !== undefined && fields.answerTo !== "" ? Number(fields.answerTo) : null;
      if (index !== null) {
        const original = plan.chat?.[index];
        check(Number.isInteger(index) && original?.n === date && original.type !== "Reply", "Choose the message to reply to.");
        if (fields.decline) {
          check(original.type === "Adjustment" && !plan.resolved?.includes(index), "Choose an open request.");
          plan.resolved = [...(plan.resolved || []), index];
        }
      }
      check(!fields.decline || index !== null, "Choose an open request.");
      (plan.chat ??= []).push({ type: "Reply", n: date, text: fields.msg,
        ...(index !== null && { replyTo: index }), ...(fields.decline && { declined: true }) });
      plan.reply = true;
    }
    return { view: "chat", date: op === "readChat" ? temp.replyDate : date, ...(op === "send" && { replyTarget: null, declining: false }), message: op === "send" ? "Reply sent to " + player.name + (openRequests(plan).length ? " · Change request still open" : "") : "" };
  }
}

// Each operation writes an isolated candidate. The mounted data changes only after server acknowledgement.
export function prepareChange(ctx, op, fields) {
  if (ctx.tab === "plans" && ["archivePlanYes", "revokePlanYes"].includes(op)) {
    const week = weekStart(ctx.date);
    const create = op === "archivePlanYes";
    const item = ctx.player?.archives?.find(row => row.id === ctx.temp.archiveId && row.weeks.includes(week));
    check(create ? ctx.plan?.live && ctx.player.linked === true : item, "Refresh and check this player’s plan.");
    const next = { playerId: ctx.player.id, week, ...(create ? { action: "archive" } : { action: "revoke", id: item.id }) };
    return { op, next, ui: { message: create ? "Plan archived for this player" : "Plan hidden from the player’s archive" } };
  }
  const next = copy(ctx.data);
  if (op === "saveWeekMeals" && ctx.view === "planWeek") {
    const { edits, flagged } = applyWeek(ctx, fields, next);
    check(edits, "Add a meal or change a saved menu before saving.");
    return { op, next, ui: { view: "planWeek", temp: { venue: fields.weekVenue }, message: flagged ?
      "Draft saved · Review changed orders with the caterer" : "Week saved as a draft · Players see no changes yet" } };
  }
  if (op === "publishWeek" && ctx.view === "weekCheck") {
    const { flagged } = applyWeek(ctx, ctx.temp.weekFields, next);
    const ui = submitBatch({ ...ctx, data: next }, "shareSelected", fields, next);
    if (flagged) ui.message += " · Review changed orders with the caterer";
    return { op, next, ui };
  }
  const action = op === "shareSelected" ? submitBatch :
    ctx.tab === "calendar" ? saveDay : ctx.tab === "plans" ? savePlan : saveLibrary;
  const ui = saveBulk(ctx, op, fields, next) || saveCatering(ctx, op, fields, next)
    || (ctx.tab === "plans" && savePersonal(ctx, op, fields, next)) || action(ctx, op, fields, next);
  check(ui, "Check the current selection and try again.");
  if (op === "confirmShare") resolveWithPublication(linkedWeeks(ctx), next, fields);
  return { next, ui, op };
}

export function calendarAction(ctx, action, key) {
  const { date, day, format } = ctx;
  const k = Number(key);
  if (action === "teamPreview" && validDate(key)) return { date: key, view: "teamPreview" };
  if (action === "weekShare") return { view: action, temp: { all: key === "all" } };
  if (action === "format") return { format: key };
  if (action === "date" && validDate(key)) return { date: key };
  if (action === "period") return { date: shiftPeriod(date, format, k) };
  if (action === "orderDay" && validDate(key)) return { date: key };
  if (action === "previewMode") return { view: "teamPreview", temp: { live: key === "live" } };
  if (action === "undoOrder" && ctx.undo) return { write: action };
  if (action === "order") {
    const state = day.m[k][4];
    return state === 2 ? { view: "order", temp: { slot: k } } :
      state === 0 ? quickOrder(ctx, k) : { write: "updateOrder", temp: { slot: k, order: 0 } };
  }
  if (action === "pending") return { write: "updateOrder", temp: { ...ctx.temp, order: 0 } };
  if (action === "ordered") return quickOrder(ctx, ctx.temp.slot);
  if (action === "add" || action === "edit") {
    return { view: "meal", temp: { slot: action === "add" ? labels.findIndex((_, i) => !day.m[i]) : k } };
  }
  if (action === "remove") return { view: "remove", temp: { slot: k } };
  if (action === "useSchedule") {
    return { view: "daynote", temp: { ...scheduleSnapshot(ctx.schedule(date)), pairs: {}, fromSchedule: true } };
  }
  if (action === "daynote") {
    const pairs = day.a ? { [level(day)]: day.a } : {};
    return { view: "daynote", temp: { c: day.c, md: day.md, game: day.game, extra: day.extra, pairs } };
  }
  if (action === "editDay" && validDate(key)) return { view: action, date: key };
  if (["weekShare", "teamPreview", "editDay", "orders"].includes(action)) return { view: action };
  if (action === "keepTimes") return { write: "confirmTiming" };
  if (action === "share") return hasMeals(day) ? { view: "weekShare", temp: { single: true } } : { view: "withdraw" };
}
