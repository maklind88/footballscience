import { dateRange, indexInWeek, shiftPeriod, validDate } from "./nutrition-dates.mjs";
import {
  active, addTemplate, copy, dayDraft, discardPlan, draftPlan, equal, hasMeals, labels, level,
  lunchRows, names, planKey, publishClub, saveClubMeal, templateWeek,
} from "./nutrition-state.mjs";
import { shareable } from "./nutrition-calendar.mjs";
import { templateContent, templates } from "./nutrition-library.mjs";

export class NutritionInputError extends Error {}
function check(value, warning) {
  if (!value) throw new NutritionInputError(warning);
}

export function breakfastRange(fields, data) {
  const days = dateRange(fields.from, fields.to)
    .filter(iso => !fields.weekdays || indexInWeek(iso) < 5);
  const dates = days.filter(iso => !data.d[iso]?.m[0]);
  const summary = days.length ? `${dates.length} to add · ${days.length - dates.length} already planned` :
    "Choose a range of up to 62 days.";
  return { dates, summary };
}

function submitBatch(ctx, op, fields, next) {
  const { data, day, schedule } = ctx;
  if (op === "copyBreakfast") {
    const { dates } = breakfastRange(fields, data);
    check(dates.length, "No empty breakfasts in this range.");
    const meal = fields.source === "1" ? day.m[0] : data.b;
    check(meal, "Select a breakfast first.");
    for (const iso of dates) {
      const item = dayDraft(next, iso, schedule);
      item.m[0] = [...meal.slice(0, 4), 0];
      next.d[iso] = item;
    }
    return { date: dates[0], message: "Breakfast drafts added · " + dates.length };
  }
  if (op === "pasteLunch") {
    const { rows } = lunchRows(fields.table, data);
    check(rows.length && fields.time && fields.place, "Add a new lunch, time and location.");
    for (const [iso, title] of rows) {
      const item = dayDraft(next, iso, schedule);
      item.m[1] = [fields.time, fields.place, title, "", 0];
      if (fields.withB && data.b && !item.m[0]) item.m[0] = [...data.b.slice(0, 4), 0];
      next.d[iso] = item;
    }
    return { date: rows[0][0], message: "Lunch drafts added · " + rows.length };
  }
  if (op === "shareSelected") {
    const days = shareable(ctx).filter(iso => fields["publish" + iso]);
    check(days.length, "Select a day to share.");
    for (const iso of days) publishClub(next, iso, schedule);
    return { message: "Club menus shared · " + days.length };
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
  if (op === "saveDayMeals") {
    let changed = 0;
    let flagged = 0;
    for (const [slot, name] of names.entries()) {
      const old = day.m[slot];
      const title = fields["dish" + slot];
      const time = fields["at" + slot];
      const place = fields["venue" + slot];
      if (!title && !old && !place) continue;
      check(title, name + " needs a title. Use the individual meal editor to remove an existing meal.");
      check(time && (place || (!old && fields.defaultVenue)), "Enter a time and location for " + name.toLowerCase() + ".");
      const meal = [time, place || fields.defaultVenue, title, old?.[3] || ""];
      if (old && equal(old.slice(0, 4), meal)) continue;
      saveClubMeal(day, slot, meal);
      if (day.m[slot][4] === 2) flagged++;
      changed++;
    }
    check(changed, "Add or edit at least one meal.");
    return { message: flagged ? "Draft saved · Check changed orders with the caterer" : "Day saved as a draft" };
  }
  if (op === "saveMeal") {
    const meal = [fields.time, fields.place, fields.title, fields.details];
    check(names[k] && meal[0] && meal[1] && meal[2], "Enter a meal title, time and location.");
    saveClubMeal(day, k, meal);
    if (k === 0 && fields.regular) next.b = [...meal, 0];
    return { message: day.m[k][4] === 2 ? "Saved · Review the existing order" : "Meal saved to draft" };
  }
  if (op === "removeYes") {
    check(!day.m[k][4] || fields.catering, "Check the existing order with the caterer before removing it.");
    delete day.m[k];
    return { message: "Removed from draft · Check with caterer" };
  }
  if (op === "updateOrder") {
    day.m[k][4] = temp.order;
    return { message: "Order status updated · Menu unchanged" };
  }
  if (op === "saveNote") {
    check(fields.one, "Write one short sentence for the team.");
    day.c = temp.c;
    day.md = !!fields.md;
    day.game = !!fields.game;
    const pair = [fields.one, fields.long];
    day.a = equal(pair, next.t[level(day)]) ? null : pair;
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
    check(names[foodKind] && foodTime && foodPlace && foodTitle, "Enter a title, location and time.");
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
  if (op === "build") {
    const kit = templates(next)[Number(fields.kit)];
    check(kit || (!week && fields.kit === "-1"), "Choose a template.");
    const single = !!kit && fields.sourceDay !== "week";
    check(!single || kit.days.includes(Number(fields.sourceDay)), "Choose a day in the template.");
    const target = single ? fields.targetDay : date;
    check(validDate(target) && planKey(player.id, target) === key, "Choose a valid day this week.");
    const plan = next.plans[key] ??= {};
    const count = addTemplate(draftPlan(plan), templateContent(kit, target, fields.sourceDay));
    check(!week || count, "No new slots to add. Edit individual meals in Day.");
    return { view: !kit || single ? "day" : "", date: target,
      message: count ? "Private draft · Check the new entries before sharing" : "Private draft · Add or adapt a meal" };
  }
  const plan = next.plans[key];
  check(plan, "Open the player plan first.");
  const j = indexInWeek(date);
  if (op === "savePersonal") {
    const { ptime, pplace, ptitle, pnote, pamount, palt } = fields;
    check(week && labels[temp.slot] && ptime && pplace && ptitle, "Add time, meal title and location.");
    draftPlan(plan)[j][temp.slot] = [ptime, pplace, ptitle, pnote, pamount, palt];
    return { view: "day", message: "Saved to draft · Player app unchanged" };
  }
  if (op === "removeYes") {
    const draft = draftPlan(plan);
    delete draft[j][temp.slot];
    return { view: "day", message: active(draft) ? "Draft updated" :
      plan.live ? "No personal entries left · Use End plan to return to the club menu" : "Draft empty · Add a meal" };
  }
  if (op === "confirmShare") {
    check(active(plan.draft) && !plan.alerts?.length, "Review the plan before sharing.");
    plan.live = plan.draft;
    delete plan.draft;
    plan.ack = false;
    return { message: "Shared privately with " + player.name };
  }
  if (op === "clearReview") {
    plan.alerts = plan.alerts.filter(iso => iso !== date);
    return { message: "Personal meals kept" };
  }
  if (op === "discardYes" || op === "endYes") {
    discardPlan(next, key, op === "endYes");
    return { message: op === "endYes" ? "Plan ended · Only the team menu is visible" : "Draft discarded" };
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
      check(plan.live && fields.msg, "Write a message for an active plan.");
      (plan.chat ??= []).push({ type: "Reply", n: date, text: fields.msg });
      plan.reply = true;
    }
    return { view: "chat", date: op === "readChat" ? temp.replyDate : date, message: op === "send" ? "Reply sent to " + player.name : "" };
  }
}

// Each operation writes an isolated candidate. The mounted data changes only after server acknowledgement.
export function prepareChange(ctx, op, fields) {
  const next = copy(ctx.data);
  const action = ["copyBreakfast", "pasteLunch", "shareSelected"].includes(op) ? submitBatch :
    ctx.tab === "calendar" ? saveDay : ctx.tab === "plans" ? savePlan : saveLibrary;
  const ui = action(ctx, op, fields, next);
  check(ui, "Check the current selection and try again.");
  return { next, ui };
}

export function calendarAction(ctx, action, key) {
  const { date, day, format } = ctx;
  const k = Number(key);
  if (action === "format") return { format: key };
  if (action === "date" && validDate(key)) return { date: key };
  if (action === "period") return { date: shiftPeriod(date, format, k) };
  if (action === "mealTemplates") return { tab: "templates", library: "food" };
  if (action === "orderDay" && validDate(key)) return { date: key };
  if (action === "previewMode") return { view: "teamPreview", temp: { live: key === "live" } };
  if (action === "order") {
    const state = day.m[k][4];
    return state === 2 ? { view: "order", temp: { slot: k } } :
      { write: "updateOrder", temp: { slot: k, order: state === 0 ? 1 : 0 } };
  }
  if (action === "pending") return { write: "updateOrder", temp: { ...ctx.temp, order: 0 } };
  if (action === "ordered") return { write: "updateOrder", temp: { ...ctx.temp, order: 1 } };
  if (action === "add" || action === "edit") {
    return { view: "meal", temp: { slot: action === "add" ? names.findIndex((_, i) => !day.m[i]) : k } };
  }
  if (action === "remove") return { view: "remove", temp: { slot: k } };
  if (action === "daynote") {
    const pairs = day.a ? { [level(day)]: day.a } : {};
    return { view: "daynote", temp: { c: day.c, md: day.md, game: day.game, pairs } };
  }
  if (["repeat", "paste", "weekShare", "teamPreview", "editDay", "orders"].includes(action)) return { view: action };
  if (action === "share") return hasMeals(day) ? { write: "publish" } : { view: "withdraw" };
}
