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
  expect(() => navigate(ctx, "previewMenu", "", { menuTable: "2027-01-03|Lunch", menuColumns: "1" })).toThrow("location");
  expect(() => save(ctx)).toThrow("Preview");
});

test("Date and meal columns can move, suggested columns stay visible and training-only skips off days", () => {
  const ctx = navigate(setup(), "importMenu");
  const menuTable = "Breakfast\tDate\tSmoothie\tLunch\nOats\t2027/1/2\tMango\tRice";
  const review = navigate(ctx, "previewMenu", "", { menuTable, menuPlace: "Dining hall" });
  const day = save(review).data.d["2027-01-02"];
  expect(Object.values(day.m).map(m => m[2])).toEqual(["Oats", "Rice", "Mango"]);
  const suggested = navigate(ctx, "previewMenu", "", { menuTable: "2027-1-2|Soup", menuPlace: "Hall", menuColumns: "auto" });
  expect(renderBulk(suggested)).toContain("Check suggested columns");
  expect(save(suggested).data.d["2027-01-02"].m[1][2]).toBe("Soup");
  const copy = navigate(setup(), "copyMenu", "standard");
  copy.schedule = iso => ({ activity: iso === date ? "Training · 08:30" : "Off" });
  const selected = navigate(copy, "previewMenu", "", { from: date, to: "2026-12-31", weekday2: "on", weekday3: "on", trainingOnly: "on" });
  const result = save(selected);
  expect(result.data.d[date].m[0][2]).toBe("Standard breakfast");
  expect(result.data.d["2026-12-31"]).toBeUndefined();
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
  const ctx = setup();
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
  const menu = save(navigate(importing, "previewMenu", "", { menuTable: "2027-01-01|Lunch", menuColumns: "1", menuPlace: "Hall" }));
  expect(menu.data.catering["2027-01-01"][1].deadlineDate).toBe("2026-12-31");
  const focus = navigate(saved, "focus");
  const updated = save(focus, "saveFocus", { focusTitle: "Travel", focusInfo: "Check departure times." });
  expect(updated.data.focus[monday]).toEqual(["Travel", "Check departure times."]);
  expect(save(updated, "saveFocus", { focusTitle: "", focusInfo: "" }).data.focus[monday]).toBeUndefined();
  expect(() => save(focus, "saveFocus", { focusInfo: "No title" })).toThrow("title");
});

test("Serving defaults prefill imports without creating repeatable meals or changing menus", () => {
  const ctx = setup();
  const saved = save(ctx, "saveDefaults", {
    defaultTime0: "08:10", defaultPlace0: "Hotel", defaultTime1: "13:00", defaultTime2: "15:30",
  });
  expect(saved.data.servingDefaults).toEqual([["08:10", "Hotel"], ["13:00", ""], null, null]);
  expect(saved.data.b).toBeNull();
  expect(saved.data.d).toEqual(ctx.data.d);
  const menuTable = "Date|Breakfast|Lunch\n2027-01-01|Oats|Pasta";
  const menu = save(navigate(navigate(saved, "importMenu"), "previewMenu", "", { menuTable, menuPlace: "Club" }));
  expect(menu.data.d["2027-01-01"].m).toEqual({
    0: ["08:10", "Hotel", "Oats", "", 0], 1: ["13:00", "Club", "Pasta", "", 0],
  });
  for (const row of [["24:00", ""], ["09:00", "X".repeat(101)], ["09:00", "Club", "Title"], ["09:00"]]) {
    expect(contract.validDocument({ ...saved.data, servingDefaults: [row, null, null, null] })).toBe(false);
  }
});

test("Mixed-width imports require headings and give a reason for every skipped row", () => {
  const ctx = navigate(setup(), "importMenu");
  const rows = ["2027-01-02|Oats|Pasta", "2027-01-03|Eggs"];
  for (const menuTable of [rows.join("\n"), rows.reverse().join("\n"), "2027-01-02|A|B", "2027-01-02|A|B|C|D|E"]) {
    expect(() => navigate(ctx, "previewMenu", "", { menuTable, menuPlace: "Hall" })).toThrow("heading row");
  }
  const blank = { menuTable: "2027-01-02|Pasta", menuPlace: "Hall" };
  expect(() => navigate(ctx, "previewMenu", "", blank)).toThrow("column format");
  const dinner = save(navigate(ctx, "previewMenu", "", { ...blank, menuColumns: "3" }));
  expect(dinner.data.d["2027-01-02"].m[3][2]).toBe("Pasta");
  const menuTable = ["Date|Breakfast|Lunch", ...rows, rows[0], "2027-02-29|Coffee", "2027-01-05|||Tea"].join("\n");
  const review = navigate(ctx, "previewMenu", "", { menuTable, lunchTime: "13:00", lunchPlace: "Hotel" });
  const html = renderBulk(review);
  expect(html).toContain("Row 4 · Duplicate date");
  expect(html).toContain("Row 5 · Invalid date");
  expect(html).toContain("Row 6 · Too many columns");
  expect(save(review).data.d["2027-01-02"].m[1]).toEqual(["13:00", "Hotel", "Pasta", "", 0]);
});

test("Copy standard breakfast without a source meal, and include extra snacks in repeated days and week templates", () => {
  const ctx = setup();
  const fields = { from: "2027-01-06", to: "2027-01-06", weekday2: "on" };
  const standard = navigate(ctx, "copyMenu", "standard");
  expect(save(navigate(standard, "previewMenu", "", fields)).data.d[fields.from].m[0]).toEqual(ctx.data.b);
  const menuTable = "Date|Travel snack|Extra meal|Evening snack|Morning snack\n2026-12-30|Box|Pasta|Fruit|Shake";
  const review = navigate(navigate(ctx, "importMenu"), "previewMenu", "", { menuTable, menuPlace: "Bus" });
  expect(renderBulk(review)).toContain("Travel snack");
  const saved = save(review);
  const snack = ["20:00", "Bus", "Box", "", 0];
  expect(saved.data.d[date].m[7]).toEqual(snack);
  const day = save(navigate(navigate(saved, "copyMenu", "day"), "previewMenu", "", fields));
  expect(day.data.d[fields.from].m[7]).toEqual(snack);
  expect(day.data.d[fields.from].m[4][2]).toBe("Shake");
  const template = save(navigate(saved, "clubTemplates"), "saveClubWeek", { clubName: "Travel" });
  expect(template.data.clubWeeks[0].week[2][7]).toEqual(snack);
  const single = navigate(saved, "copyMenu", "7");
  expect(save(navigate(single, "previewMenu", "", { ...fields, copySlot: "7" })).data.d[fields.from].m).toEqual({ 7: snack });
});
