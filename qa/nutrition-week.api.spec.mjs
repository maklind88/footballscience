import { expect, test } from "@playwright/test";
import { nutritionSchedule } from "../src/modules/nutrition/integration.mjs";
import { prepareChange } from "../src/modules/nutrition/nutrition-actions.mjs";
import { dayDraft, getContext, newWeek, publishClub } from "../src/modules/nutrition/nutrition-state.mjs";
import { fieldName, kickoffTimes, suggestedService, weekPaste, weekRows } from "../src/modules/nutrition/nutrition-week-model.mjs";
import { reviewPage, weekPage } from "../src/modules/nutrition/nutrition-week.mjs";

const mon = "2027-01-04", tue = "2027-01-05", wed = "2027-01-06";
function setup(schedule = () => ({})) {
  const data = { d: {}, p: {}, plans: {}, t: {}, b: null, saved: [], foods: [] };
  return getContext({ tab: "calendar", view: "planWeek", format: "month", date: tue,
    temp: {}, today: mon, schedule, roster: [], data });
}
const fields = (date, title) => ({
  [fieldName(date, 1, "meal")]: title, [fieldName(date, 1, "place")]: "Club",
  [fieldName(date, 1, "time")]: "12:15",
});

test("Viewing a blank week creates nothing, even with a saved breakfast or educational text", () => {
  const ctx = setup();
  ctx.data.b = ["08:00", "Club", "Usual", "", 0];
  ctx.data.t[1] = ["Day message", "More"];
  const original = structuredClone(ctx.data);
  expect(weekRows(ctx).filter(r => r.included)).toHaveLength(7);
  expect(weekPage(ctx)).not.toContain('value="Usual"');
  expect(() => prepareChange(ctx, "saveWeekMeals", fields(mon, ""))).toThrow(/Add a meal/);
  expect(() => prepareChange(ctx, "saveWeekMeals", { ["why-" + mon]: "Note" })).toThrow(/Add a meal/);
  expect(ctx.data).toEqual(original);
});

test("Training with travel is planned separately. Private travel and off days stay out of repeats", () => {
  const event = (date, type, extra) => ({ id: date + type, date, type, time: "09:00", title: "Team", ...extra });
  const schedule = nutritionSchedule({ schedule: [event(mon, "training"), event(mon, "travel"),
    event(tue, "training"), event(tue, "travel", { isPrivate: true }), event(wed, "off")] });
  const [first, second, third] = weekRows(setup(schedule));
  expect(first).toMatchObject({ included: true, away: true, training: false });
  expect(second).toMatchObject({ included: true, away: false, training: true });
  expect(third).toMatchObject({ included: false, training: false });
  expect(suggestedService({}, first.day, 7)).toEqual(["20:00", "Team bus"]);
  expect(suggestedService({}, second.day, 1)).toEqual(["12:15", "Club"]);
});

test("Away kickoffs keep meal suggestions on the same date and respect custom serving times", () => {
  const game = { game: true, away: true, activity: "Away game · 19:15" };
  expect(suggestedService({}, game, 3)).toEqual(["21:45", "Stadium"]);
  expect(suggestedService({}, game, 7)).toEqual(["17:45", "Team bus"]);
  const data = { servingDefaults: { 3: ["22:00", "Lobby"] } };
  expect(suggestedService(data, game, 3)).toEqual(["22:00", "Lobby"]);
  expect(kickoffTimes({ ...game, away: false })).toEqual({});
  expect(kickoffTimes({ ...game, activity: "Away game" })).toEqual({});
  const late = kickoffTimes({ ...game, activity: "Away game · 22:00" });
  expect(late[2]).toBe("19:00");
  expect(late[3]).toBeUndefined();
});

test("Week paste accepts three meal columns and rejects an entire invalid or ambiguous batch", () => {
  const ctx = setup();
  const [row] = weekPaste(ctx, "1/4/2027\tA\tB\tC");
  expect(row.date).toBe(mon);
  expect(Object.values(row.meals).map(m => m[2])).toEqual(["A", "B", "C"]);
  expect(() => weekPaste(ctx, "Date|Lunch\n1/4/2027|A\n1/4/2027|B")).toThrow(/Duplicate/);
  expect(() => weekPaste(ctx, "Date|Lunch\n1/4/2027|A\n1/3/2027|B")).toThrow(/outside this week/);
  expect(() => weekPaste(ctx, "Date|Lunch\n1/4/2027|A\n1/33/2027|B")).toThrow(/Invalid date/);
  expect(() => weekPaste(ctx, "Date|Unknown\n1/4/2027|A")).toThrow(/headings/);
  expect(ctx.data.d).toEqual({});
});

test("Schedule alerts appear only on the affected date, which must be selected explicitly", () => {
  const ctx = setup(() => ({ activity: "Training · 10:15" }));
  const earlier = () => ({ activity: "Training · 08:00" });
  for (const iso of [mon, tue]) {
    const day = dayDraft(ctx.data, iso, iso === mon ? earlier : ctx.schedule);
    day.m[1] = ["12:15", "Club", "Lunch", "", 0];
    ctx.data.d[iso] = day;
  }
  const html = weekPage(ctx);
  expect(html.match(/Schedule changed/g)).toHaveLength(1);
  expect(html.indexOf("Schedule changed")).toBeLessThan(html.indexOf('data-date="' + tue + '"'));
  expect(html).not.toContain("Keep meal times");
  const review = reviewPage({ ...ctx, view: "weekCheck", temp: { weekFields: {} } });
  expect(review).not.toContain('name="publish' + mon + '" checked');
  expect(review).toContain('name="publish' + tue + '" checked');
});

test("Week edits cannot erase a saved dish or replace a player's individual meal", () => {
  const ctx = setup();
  const d = dayDraft(ctx.data, mon, ctx.schedule);
  d.m[1] = ["12:15", "Club", "Original", "Old description", 1];
  ctx.data.d[mon] = d;
  publishClub(ctx.data, mon, ctx.schedule);
  const key = "player/" + mon;
  const live = newWeek();
  live[0][1] = ["12:30", "Club", "Private", ""];
  ctx.data.plans[key] = { live };
  const original = structuredClone(ctx.data);
  expect(() => prepareChange(ctx, "saveWeekMeals", fields(mon, ""))).toThrow(/remove a saved meal/);
  const weekFields = { ...fields(mon, "Changed"), ...fields(tue, "Unshared") };
  const draft = prepareChange(ctx, "saveWeekMeals", weekFields).next;
  expect(draft.p).toEqual(original.p);
  expect(draft.plans).toEqual(original.plans);
  expect(draft.d[mon].m[1]).toEqual(["12:15", "Club", "Changed", "", 2]);
  const review = { ...ctx, view: "weekCheck", temp: { weekFields } };
  expect(reviewPage(review)).toContain("1 personal plan will");
  const { next } = prepareChange(review, "publishWeek", { ["publish" + mon]: "on" });
  expect(next.plans[key]).toEqual({ live, alerts: [mon] });
  expect(next.p[mon].m[1]).toEqual(["12:15", "Club", "Changed", ""]);
  expect(next.p[tue]).toBeUndefined();
  expect(next.d[tue].m[1][2]).toBe("Unshared");
  expect(ctx.data).toEqual(original);
});
