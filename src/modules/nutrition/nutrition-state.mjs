import { questionIndexes } from "./nutrition-conversation-state.mjs";
import { indexInWeek, weekStart } from "./nutrition-dates.mjs";

export const sections = { calendar: "Meal Planner", plans: "Player Plans", education: "Education", templates: "Templates" };
export const names = ["Breakfast", "Lunch", "Snack", "Dinner"];
export const labels = [...names, "Morning snack", "Evening snack", "Extra meal", "Travel snack"];
export const times = ["07:30", "12:15", "15:30", "18:30", "09:30", "20:30", "11:15", "20:00"];
export const levels = ["Green", "Yellow", "Orange", "Red", "MD−1", "Match day", "MD+1", "Travel", "Off day", "Recovery"];
export const levelTitle = k => levels[k] + (k < 4 ? " day" : "");
export const orderNames = ["To order", "Ordered", "Review order"];
export const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const copy = value => structuredClone(value);
export const hasMeals = day => !!day && Object.keys(day.m).length > 0;
export const level = day => day.game ? 5 : day.md ? 4 : day.extra || day.c;

// Keep the schedule snapshot independent of the nutritionist's choice of day
// and message. A deliberate override is valid until its source changes.
export function scheduleSnapshot(value) {
  return { activity: value?.activity || "", away: !!value?.away, c: value?.c ?? -1,
    md: !!value?.md, game: !!value?.game, extra: value?.extra || 0 };
}

export function dayDraft(data, iso, schedule) {
  const context = schedule(iso) || {};
  const day = data.d[iso];
  return {
    ...(day?.reviewed ? { reviewed: day.reviewed } : !day && !data.p?.[iso] ? { reviewed: scheduleSnapshot(context) } : {}),
    m: day?.m ?? {},
    c: day?.c ?? context.c ?? -1,
    md: day?.md ?? !!context.md,
    game: day?.game ?? !!context.game,
    extra: day?.extra ?? context.extra ?? 0,
    a: day?.a ?? null,
    activity: context.activity || "",
    away: !!context.away,
  };
}

export const education = (data, day) => day.a || data.t[level(day)] || ["", ""];

export function publicDay(data, iso, schedule) {
  const day = dayDraft(data, iso, schedule);
  if (!hasMeals(day)) return null;
  const m = Object.fromEntries(Object.entries(day.m).map(([k, meal]) => [k, meal.slice(0, 4)]));
  delete day.reviewed;
  return { ...day, m, a: [...education(data, day)] };
}

export function scheduleChanges(data, iso, schedule) {
  const shown = data.p[iso];
  const reviewed = data.d[iso]?.reviewed;
  const current = scheduleSnapshot(schedule(iso));
  const previous = reviewed ?? shown;
  const timing = !!previous && ((previous.activity || "") !== current.activity || !!previous.away !== current.away);
  // Legacy snapshots only contain timing. Avoid questioning manual colors
  // when no training source has ever been available for a published menu.
  const source = reviewed?.c !== undefined ? reviewed : shown;
  const prior = scheduleSnapshot(source);
  const load = !!source && (reviewed?.c !== undefined || level(current) >= 0 || !!current.activity) &&
    ["c", "md", "game", "extra"].some(k => prior[k] !== current[k]);
  return { timing, load, current };
}

export function scheduleChanged(data, iso, schedule) {
  if (!hasMeals(data.d[iso])) return false;
  const { timing, load } = scheduleChanges(data, iso, schedule);
  return timing || load;
}

export function changed(data, iso, schedule) {
  const live = data.p[iso];
  const next = publicDay(data, iso, schedule);
  if (!hasMeals(live)) return !!next;
  return !next || (live.extra || 0) !== next.extra || ["c", "md", "game", "a", "m", "activity", "away"].some(key =>
    !equal(next[key], live[key] ?? (key === "away" ? false : ""))
  );
}

export function dayOrder(day) {
  const meals = Object.values(day.m);
  if (!meals.length) return -1;
  if (meals.some(meal => meal[4] === 2)) return 2;
  return meals.every(meal => meal[4] === 1) ? 1 : 0;
}

export function saveClubMeal(day, slot, meal) {
  const old = day.m[slot];
  const review = old?.[4] && !equal(meal, old.slice(0, 4));
  day.m[slot] = [...meal, review ? 2 : old?.[4] || 0];
}

// Chat history is append-only. A reply can concern a different meal.
export const openRequests = plan => (plan?.chat || []).flatMap((message, index) =>
  message.type === "Adjustment" && !plan.resolved?.includes(index) ? [{ ...message, index }] : []);

export function unansweredQuestions(plan) {
  return [...questionIndexes(plan?.chat)].reverse().map(index => ({ ...plan.chat[index], index }));
}

export const conversationSubject = plan => unansweredQuestions(plan)[0] || openRequests(plan)[0] || plan?.chat?.at(-1);

export const planKey = (id, iso) => id + "/" + weekStart(iso);
export const record = (data, id, iso) => data.plans[planKey(id, iso)];
export const personal = plan => plan?.draft || plan?.live;
export const planStatus = plan => plan?.draft ? (plan.live ? "Changes" : "Draft") : plan?.live ? "Shared" : "Team menu";
export const active = week => !!week && week.some(day => Object.keys(day).length > 0);
export const newWeek = () => Array.from({ length: 7 }, () => ({}));

// Sharing and the pre-share summary must identify exactly the same affected plans.
export function affectedPlans(data, iso, next) {
  const before = data.p[iso]?.m || {};
  const suffix = "/" + weekStart(iso);
  const j = indexInWeek(iso);
  return Object.entries(data.plans).filter(([key, plan]) => key.endsWith(suffix) && labels.some((_, k) =>
    (plan.live?.[j][k] || plan.draft?.[j][k]) && !equal(before[k], next?.m[k])
  )).map(([, plan]) => plan);
}

export function publishClub(data, iso, schedule) {
  const next = publicDay(data, iso, schedule);
  for (const plan of affectedPlans(data, iso, next)) {
    plan.alerts = [...new Set([...(plan.alerts || []), iso])].sort();
  }
  if (next) data.d[iso].reviewed = scheduleSnapshot(schedule(iso));
  else if (data.d[iso]) delete data.d[iso].reviewed;
  if (next) data.p[iso] = next;
  else delete data.p[iso];
}

export function mealRows(iso, week, club) {
  const shared = club?.m || {};
  const own = week?.[indexInWeek(iso)] || {};
  return Object.entries({ ...shared, ...own })
    .map(([k, meal]) => ({ k: Number(k), meal, own: !!own[k], replaced: !!own[k] && !!shared[k] }))
    .sort((a, b) => a.meal[0].localeCompare(b.meal[0]));
}

export function addTemplate(week, incoming) {
  let count = 0;
  incoming.forEach((day, index) => {
    for (const [slot, meal] of Object.entries(day)) {
      if (week[index][slot]) continue;
      week[index][slot] = [...meal];
      count++;
    }
  });
  return count;
}

export function templateWeek(source) {
  const week = copy(source);
  for (const day of week) for (const meal of Object.values(day)) meal[3] = "";
  return week;
}

export function discardPlan(data, key, end) {
  const plan = data.plans[key];
  delete plan.draft;
  delete plan.draftRange;
  if (end) {
    delete plan.live;
    delete plan.range;
    plan.ack = false;
    plan.pending = false;
    plan.reply = false;
  }
  if (!plan.live) {
    plan.alerts = [];
    if (!plan.chat?.length) delete data.plans[key];
  }
}

export function draftPlan(plan) {
  plan.draft ??= copy(plan.live || newWeek());
  return plan.draft;
}

export function getContext(ctx) {
  const { data, date, roster, schedule, player } = ctx;
  const plan = player ? record(data, player.id, date) : null;
  const alerts = roster.filter(row => {
    const info = record(data, row.id, date);
    return info?.pending || info?.alerts?.length || openRequests(info).length || unansweredQuestions(info).length;
  });
  const shared = roster.filter(row => record(data, row.id, date)?.live).length;
  return {
    ...ctx, plan, week: personal(plan), alerts, shared,
    day: dayDraft(data, date, schedule),
    published: data.p[date],
    edited: changed(data, date, schedule),
  };
}
