import { expect, test } from "@playwright/test";
import { calendarPage, shareable } from "../src/modules/nutrition/nutrition-calendar.mjs";
import { calendarAction, prepareChange } from "../src/modules/nutrition/nutrition-actions.mjs";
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
