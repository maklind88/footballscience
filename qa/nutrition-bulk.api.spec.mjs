import { expect, test } from "@playwright/test";
import contract from "../api/_lib/nutrition-contract.js";
import { bulkAction, renderBulk, saveBulk } from "../src/modules/nutrition/nutrition-bulk.mjs";
import { NutritionInputError } from "../src/modules/nutrition/nutrition-actions.mjs";
import { addDays } from "../src/modules/nutrition/nutrition-dates.mjs";
import { dayDraft, publicDay } from "../src/modules/nutrition/nutrition-state.mjs";

const date = "2026-12-30";
const monday = "2026-12-28";
const lunch = ["12:15", "Club", "Original lunch", "Original details", 1];

function setup() {
  const schedule = () => ({ c: 1, activity: "Training", game: false, away: false });
  const data = {
    d: {}, p: {}, plans: {}, t: {}, b: ["07:30", "Club", "Standard breakfast", "Buffet", 0],
    saved: [], foods: [], focusLive: { [monday]: ["Previous", "Shared"] },
  };
  const day = dayDraft(data, date, schedule);
  day.m[1] = [...lunch];
  data.d[date] = day;
  data.p[date] = publicDay(data, date, schedule);
  return { data, date, day, schedule, temp: {}, tab: "calendar" };
}

function navigate(ctx, action, key = "", fields = {}) {
  const result = bulkAction(ctx, action, key, fields);
  expect(result).toBeTruthy();
  return { ...ctx, ...result };
}

function save(ctx, op = "applyMenu", fields = {}) {
  const before = structuredClone(ctx.data);
  const next = structuredClone(ctx.data);
  const ui = saveBulk(ctx, op, fields, next);
  expect(contract.validDocument(next)).toBe(true);
  expect(ctx.data).toEqual(before);
  expect(next.p).toEqual(before.p);
  expect(next.focusLive).toEqual(before.focusLive);
  expect(next.plans).toEqual(before.plans);
  return { ...ctx, ...ui, data: next };
}

test("Import a full month of Excel cells with optional breakfast, correct dates and no player publication", () => {
  const ctx = navigate(setup(), "importMenu");
  const lines = Array.from({ length: 31 }, (_, i) => [addDays("2026-12-01", i), "", "Meal " + i, "Fruit", "Dinner"].join("\t"));
  const menuTable = ["Date\tBreakfast\tLunch\tSnack\tDinner", ...lines, lines[5], "2026-02-29\tInvalid"].join("\r\n");
  const review = navigate(ctx, "previewMenu", "", { menuTable, addBreakfast: "on", menuPlace: "Kitchen" });
  expect(renderBulk(review)).toContain("123 meals to draft");
  expect(renderBulk(review)).toContain("Skipped rows · 33, 34");
  const { data } = save(review);
  expect(Object.keys(data.d)).toHaveLength(31);
  expect(data.d[date].m[0]).toEqual(ctx.data.b);
  expect(data.d[date].m[1]).toEqual(lunch);
  expect(data.d[date].m[2]).toEqual(["15:30", "Kitchen", "Fruit", "", 0]);
  expect(data.d["2026-12-31"].m[3][2]).toEqual("Dinner");
  const replaced = save(navigate(review, "menuPolicy", "replace"));
  expect(replaced.data.d[date].m[1]).toEqual(["12:15", "Kitchen", "Meal 29", "", 2]);
  expect(replaced.data.p[date].m[1]).toEqual(lunch.slice(0, 4));
});

test("Flexible headers, pipes and short US dates preserve blanks and reject unsafe input", () => {
  const ctx = navigate(setup(), "importMenu");
  const menuTable = "Date | Dinner | Snack\n12/30/2026 | <b>menu</b> | ";
  const review = navigate(ctx, "previewMenu", "", { menuTable, menuPlace: "Restaurant" });
  expect(renderBulk(review)).toContain("&lt;b&gt;menu&lt;/b&gt;");
  expect(renderBulk(review)).not.toContain("<b>menu</b>");
  expect(renderBulk(navigate(review, "editBulk"))).toContain("Date | Dinner | Snack");
  expect(save(review).data.d[date].m).toEqual({ 1: lunch, 3: ["18:30", "Restaurant", "<b>menu</b>", "", 0] });
  for (const bad of ["", "Date|Dinner|Dinner", "13/3/2026|Lunch", "2027-02-29|Test", "2027-01-03|" + "x".repeat(101)]) {
    expect(() => navigate(ctx, "previewMenu", "", { menuTable: bad, menuPlace: "Club" })).toThrow(NutritionInputError);
  }
  expect(() => navigate(ctx, "previewMenu", "", { menuTable: "2027-01-03|Lunch" })).toThrow("location");
  expect(() => save(ctx)).toThrow("Preview");
});

test("Copy a week or repeat one meal on chosen weekdays without copying order state or stale deadlines", () => {
  const ctx = setup();
  ctx.data.catering = { [date]: { 1: { supplier: "Kitchen", count: 40, deadline: "14:00", deadlineDate: "2026-12-29" } } };
  ctx.day.m[2] = ["15:30", "Kitchen", "Fruit", "", 1];
  const fields = { from: "2026-12-30", to: "2027-01-13", weekday0: "on", weekday2: "on" };
  const whole = navigate(ctx, "copyMenu");
  const copied = save(navigate(whole, "previewMenu", "", fields));
  expect(Object.keys(copied.data.d)).toEqual([date, "2027-01-06", "2027-01-13"]);
  expect(copied.data.d["2027-01-06"].m[1][4]).toBe(0);
  expect(copied.data.d["2027-01-13"].m[2][2]).toBe("Fruit");
  expect(copied.data.catering["2027-01-06"][1].deadlineDate).toBe("2027-01-05");
  expect(copied.data.catering["2027-01-06"][1].count).toBe(40);
  const single = navigate(ctx, "copyMenu", "1");
  expect(renderBulk(single)).toContain("Meal to repeat");
  const repeated = save(navigate(single, "previewMenu", "", { ...fields, copySlot: "1" }));
  expect(Object.keys(repeated.data.d)).toEqual([date, "2027-01-04", "2027-01-06", "2027-01-11", "2027-01-13"]);
  expect(repeated.data.d["2027-01-04"].m[2]).toBeUndefined();
  expect(() => navigate(whole, "previewMenu", "", { ...fields, to: "2027-04-30" })).toThrow("62");
});

test("Club weeks and match-day templates copy only team content to drafts", () => {
  const ctx = navigate(setup(), "clubTemplates");
  const saved = save(ctx, "saveClubWeek", { clubName: "Match week" });
  expect(saved.data.clubWeeks[0].week[2][1]).toEqual([...lunch.slice(0, 4), 0]);
  expect(() => save(saved, "saveClubWeek", { clubName: "match week" })).toThrow("unique");
  const target = "2027-01-08";
  const picked = navigate(saved, "useClubWeek", "0");
  expect(save(navigate(picked, "previewMenu", "", { target })).data.d["2027-01-06"].m[1][2]).toBe("Original lunch");
  for (const kind of ["home", "away"]) {
    const game = navigate(ctx, "useGameDay", kind);
    expect(renderBulk(game)).toContain("Game date");
    const fields = { target, gameTime3: "18:00", gameTitle3: "Dinner", gamePlace3: "Hotel" };
    const result = save(navigate(game, "previewMenu", "", fields));
    expect(result.data.d[target].m).toEqual({ 3: ["18:00", "Hotel", "Dinner", "", 0] });
  }
});

test("Defaults can be configured by slot, weekly focus is a Monday-keyed draft", () => {
  const ctx = navigate(setup(), "defaults");
  const fields = {
    defaultMeal0: "Porridge", defaultTime0: "08:15", defaultPlace0: "Kitchen",
    defaultCount1: "30", defaultSupplier1: "Catering", defaultDeadline1: "15:00",
  };
  const saved = save(ctx, "saveDefaults", fields);
  expect(saved.data.defaults).toEqual([["08:15", "Kitchen", "Porridge", "", 0], null, null, null]);
  expect(saved.data.b).toEqual(saved.data.defaults[0]);
  expect(saved.data.serviceDefaults[1]).toEqual({ count: 30, supplier: "Catering", deadline: "15:00" });
  expect(() => save(ctx, "saveDefaults", { ...fields, defaultCount1: "10000" })).toThrow("portions");
  const importing = navigate(saved, "importMenu");
  const menu = save(navigate(importing, "previewMenu", "", { menuTable: "2027-01-01|Lunch", menuPlace: "Hall" }));
  expect(menu.data.catering["2027-01-01"][1].deadlineDate).toBe("2026-12-31");
  const focus = navigate(saved, "focus");
  const updated = save(focus, "saveFocus", { focusTitle: "Travel", focusInfo: "Check departure times." });
  expect(updated.data.focus[monday]).toEqual(["Travel", "Check departure times."]);
  expect(save(updated, "saveFocus", { focusTitle: "", focusInfo: "" }).data.focus[monday]).toBeUndefined();
  expect(() => save(focus, "saveFocus", { focusInfo: "No title" })).toThrow("title");
});
