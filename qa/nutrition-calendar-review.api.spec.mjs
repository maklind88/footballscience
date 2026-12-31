import { expect, test } from "@playwright/test";
import { calendarPage, shareable } from "../src/modules/nutrition/nutrition-calendar.mjs";
import { calendarAction, prepareChange } from "../src/modules/nutrition/nutrition-actions.mjs";
import { overview, plannerAction } from "../src/modules/nutrition/nutrition-overview.mjs";
import { nutritionSchedule } from "../src/modules/nutrition/integration.mjs";
import { suggestedText } from "../src/modules/nutrition/nutrition-library.mjs";
import contract from "../api/_lib/nutrition-contract.js";
import { dayDraft, getContext, publishClub, scheduleChanged } from "../src/modules/nutrition/nutrition-state.mjs";

const date = "2027-01-06";
const tomorrow = "2027-01-07";
const monday = "2027-01-04";
const schedule = () => ({ activity: "Training · 10:00–11:30" });

function setup() {
  const data = { d: {}, p: {}, plans: {}, t: {}, focusLive: { [monday]: ["Earlier focus", "Earlier details"] } };
  const day = dayDraft(data, date, schedule);
  day.m[1] = ["12:15", "Club", "Lunch", "", 1];
  data.d[date] = day;
  data.d[tomorrow] = structuredClone(day);
  publishClub(data, date, schedule);
  return getContext({ date, data, schedule, roster: [], today: date, tab: "calendar", format: "week", view: "", temp: {} });
}

test("Sharing one change cannot include a second date or implicitly publish weekly focus", () => {
  const ctx = setup();
  ctx.data.d[date].m[1][2] = "Edited lunch";
  ctx.data.focus = { [monday]: ["New focus", "A <team> message"] };
  const single = getContext({ ...ctx, ...calendarAction(ctx, "share") });
  expect(shareable(single)).toEqual([date]);
  const html = calendarPage(single);
  expect(html).toContain(`name="publish${date}" checked`);
  expect(html).not.toContain(`name="publish${tomorrow}"`);
  expect(html).toContain("A &lt;team&gt; message");
  expect(html).not.toContain('name="shareFocus" checked');
  const { next } = prepareChange(single, "shareSelected", { ["publish" + date]: "on", ["publish" + tomorrow]: "on" });
  expect(next.p[date].m[1][2]).toBe("Edited lunch");
  expect(next.p[tomorrow]).toBeUndefined();
  expect(next.focusLive).toEqual(ctx.data.focusLive);
  const week = getContext({ ...ctx, data: next, ...calendarAction(ctx, "weekShare", "all") });
  expect(calendarPage(week)).toContain('name="shareFocus" checked');
  const shared = prepareChange(week, "shareSelected", { shareFocus: "on" }).next;
  expect(shared.focusLive[monday]).toEqual(["New focus", "A <team> message"]);
  expect(shared.p).toEqual(next.p);
});

test("Removing only weekly focus keeps shared meals visible and distinguishes draft from player view", () => {
  const ctx = setup();
  delete ctx.data.d[tomorrow];
  const preview = { ...ctx, view: "teamPreview" };
  expect(calendarPage(preview)).not.toContain("Earlier focus");
  expect(calendarPage({ ...preview, temp: { live: true } })).toContain("Earlier focus");
  const week = { ...ctx, view: "weekShare" };
  expect(calendarPage(week)).toContain("Remove weekly focus");
  const { next } = prepareChange(week, "shareSelected", { shareFocus: "on" });
  expect(next.focusLive[monday]).toBeUndefined();
  expect(next.p).toEqual(ctx.data.p);
});

test("Changed schedules are flagged before sharing and staff review metadata stays private", () => {
  const later = () => ({ activity: "Training · 10:15–11:45" });
  const ctx = getContext({ ...setup(), schedule: later });
  const html = calendarPage(ctx);
  expect(html).toContain("Keep meal times");
  expect(html).toContain("10:00–11:30");
  expect(html).toContain("10:15–11:45");
  const single = { ...ctx, ...calendarAction(ctx, "share") };
  expect(calendarPage(single)).not.toContain(`name="publish${date}" checked`);
  const { next } = prepareChange(ctx, calendarAction(ctx, "keepTimes").write, {});
  expect(next.p[date]).toEqual(ctx.data.p[date]);
  expect(scheduleChanged(next, date, later)).toBe(false);
  const checked = { ...single, data: next };
  expect(calendarPage(checked)).toContain(`name="publish${date}" checked`);
  const result = prepareChange(checked, "shareSelected", { ["publish" + date]: "on" }).next;
  expect(result.p[date].activity).toBe(later().activity);
  expect(result.p[date]).not.toHaveProperty("reviewed");
  expect(result.p[date].m[1]).toEqual(["12:15", "Club", "Lunch", ""]);
});

test("The weekly planner shows extra meals only when present and checks all services in order status", () => {
  const ctx = setup();
  ctx.data.d[tomorrow].m[3] = ["19:30", "Team hotel", "Pasta & salad", "", 0];
  ctx.data.d[tomorrow].m[7] = ["17:00", "Bus", "Fruit", "", 2];
  const html = calendarPage(ctx);
  expect(html.match(/class="extra-services"/g)).toHaveLength(1);
  expect(html).not.toContain("Add dinner · Jan 6");
  expect(html).toContain("Edit lunch · Jan 6 · Lunch · 12:15");
  expect(html).toContain("Check orders · Jan 6 · Ordered");
  expect(html).toContain("Check orders · Jan 7 · 1 to review");
  expect(html).toContain("1 to review · 1 to order");
  expect(calendarPage({ ...ctx, format: "month" })).toContain("1 to review · 1 to order");
  expect(html).toContain('class="calendar with-dinner"');
  expect(html.indexOf("Edit travel snack")).toBeLessThan(html.indexOf("Edit dinner"));
  expect(html).toContain("Pasta &amp; salad");
  expect(html).toContain('data-act="editDay" data-key="' + monday + '"');
  expect(calendarAction(ctx, "editDay", monday)).toEqual({ view: "editDay", date: monday });
  expect(overview(ctx)).toContain("To order · 1");
  expect(overview(ctx)).toContain("Needs review · 1");
  expect(overview(ctx)).not.toContain("Messages");
});

test("Day view moves one date at a time and its team preview excludes drafts, staff notes and personal details", () => {
  const ctx = setup();
  ctx.data.d[date].m[1][2] = "Unshared lunch";
  ctx.data.profiles = { x: { note: "Private profile" } };
  ctx.data.plans["x/" + monday] = { chat: [{ text: "Private reply" }] };
  const day = getContext({ ...ctx, ...calendarAction(ctx, "format", "day") });
  expect(calendarAction(day, "period", "1")).toEqual({ date: tomorrow });
  const html = calendarPage(day);
  expect(html.match(/class="date[ "]/g)).toHaveLength(7);
  expect(html).toContain("Unshared lunch");
  const comparison = html.split('class="club-preview"')[1];
  expect(comparison).toContain("Team menu · In app now");
  expect(comparison).toContain("<b>Lunch</b>");
  expect(comparison).not.toMatch(/Unshared lunch|Private profile|Private reply|New focus/);
  expect(comparison).toContain("Earlier focus");
});

test("Monthly breakfast shortcut reuses a planned meal or existing defaults and never manufactures one", () => {
  const ctx = { ...setup(), format: "month" };
  expect(calendarPage(ctx)).not.toContain("Repeat breakfast");
  ctx.data.b = ["07:30", "Club", "Breakfast", "", 0];
  expect(calendarPage(ctx)).toContain('data-act="copyMenu" data-key="standard"');
  ctx.day.m[0] = ["07:00", "Hotel", "Buffet", "", 1];
  expect(calendarPage(ctx)).toContain('data-act="copyMenu" data-key="0"');
});

test("Review a new load at the same time and preserve deliberate manual choices across shares", () => {
  const { data } = setup();
  data.foods = []; data.saved = []; data.b = null;
  const training = c => () => ({ ...schedule(), c });
  const low = training(0);
  const red = training(3);
  data.d[date].c = 0;
  data.t = { 0: ["Light practice", ""], 3: ["After practice", "Read more"] };
  publishClub(data, date, low);
  const ctx = getContext({ ...setup(), data, schedule: red });
  expect(plannerAction(ctx)).toContain("Review changes");
  expect(calendarPage(ctx)).toContain("Use schedule");
  const edit = { ...ctx, ...calendarAction(ctx, "useSchedule") };
  expect(calendarPage(edit)).toContain("After practice");
  const updated = prepareChange(edit, "saveNote", { one: "After practice", long: "Read more" }).next;
  expect(updated.p[date].a[0]).toBe("Light practice");
  expect(updated.d[date].c).toBe(3);
  expect(scheduleChanged(updated, date, red)).toBe(false);
  expect(contract.validDocument(updated)).toBe(true);
  const kept = prepareChange(ctx, "confirmTiming", {}).next;
  publishClub(kept, date, red);
  expect(kept.p[date].c).toBe(0);
  expect(kept.p[date]).not.toHaveProperty("reviewed");
  expect(scheduleChanged(kept, date, red)).toBe(false);
  expect(scheduleChanged(kept, date, training(1))).toBe(true);
  expect(contract.validDocument(kept)).toBe(true);
});

test("Recovery uses its own educational template and fully shared weeks lead to a read-only overview", () => {
  const source = nutritionSchedule({ schedule: [{ date, type: "recovery", time: "10:00" }] });
  const ctx = setup();
  ctx.data = { d: {}, p: {}, t: { 9: ["Recovery today", ""] }, plans: {}, b: null, saved: [], foods: [] };
  ctx.schedule = source;
  expect(plannerAction(ctx)).toContain("Plan week");
  const day = dayDraft(ctx.data, date, source);
  day.m[0] = ["08:00", "Club", "Oats", "", 0];
  ctx.data.d[date] = day;
  expect(plannerAction(ctx)).toContain("Share changes");
  publishClub(ctx.data, date, source);
  expect(ctx.data.p[date].a[0]).toBe("Recovery today");
  expect(plannerAction(ctx)).toContain("Week shared");
  expect(plannerAction(ctx)).not.toContain("primary");
  expect(contract.validDocument(ctx.data)).toBe(true);
  const edit = { ...ctx, ...calendarAction(getContext(ctx), "daynote") };
  expect(calendarPage(getContext(edit))).toContain("Recovery today");
  expect(calendarPage(getContext(edit))).not.toContain(suggestedText[9][0]);
  ctx.data.t = {};
  expect(calendarPage(getContext(edit))).toContain(suggestedText[9][0]);
  expect(ctx.data.p[date].a[0]).toBe("Recovery today");
  const templates = Object.fromEntries(suggestedText.map((value, k) => [k, value]));
  expect(contract.validDocument({ ...ctx.data, t: templates })).toBe(true);
});

test("Renaming a dish never carries its description without explicit confirmation", () => {
  const ctx = setup();
  ctx.data.d[date].m[1] = ["12:15", "Club", "Chicken pasta", "Grilled chicken", 1];
  const fields = { dish1: "Lentil soup", at1: "12:15", venue1: "Club", description1: "Grilled chicken" };
  const changed = prepareChange(ctx, "saveDayMeals", fields).next;
  publishClub(changed, date, schedule);
  expect(changed.p[date].m[1]).toEqual(["12:15", "Club", "Lentil soup", ""]);
  expect(changed.d[date].m[1][4]).toBe(2);
  const kept = prepareChange(ctx, "saveDayMeals", { ...fields, reuse1: "on" }).next;
  expect(kept.d[date].m[1][3]).toBe("Grilled chicken");
});
