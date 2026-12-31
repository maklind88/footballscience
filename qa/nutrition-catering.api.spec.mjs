import { test, expect } from "@playwright/test";
import { cateringAction, cateringRows, renderCatering, saveCatering } from "../src/modules/nutrition/nutrition-catering.mjs";
import { cateringPaper, cateringWorkbook } from "../src/modules/nutrition/nutrition-catering-exports.mjs";

const date = "2026-12-31";
const nextDay = "2027-01-01";
const id = date + "/1";
const defaults = { count: 19, supplier: "Club", deadline: "16:00" };
const details = { caSupplier: "New Kitchen", caCount: "22", caDate: date, caTime: "09:45" };

function fixture() {
  const d = {
    [date]: { m: {
      0: ["08:00", "Hotel", "Fruit", "Staff note", 1],
      1: ["12:00", "Club", "Pasta", "", 2],
      3: ["18:00", "Club", "Soup", "", 0],
    } },
    [nextDay]: { m: { 1: ["12:30", "Café", "Toast", "", 0] } },
  };
  const data = { d, p: { [date]: { m: { 1: ["12:00", "Live venue", "Published title", ""] } } },
    plans: { player: { chat: ["Private note"] } }, serviceDefaults: Array(4).fill(defaults) };
  return { data, date, today: date, roster: [{ name: "Secret player" }], view: "catering", temp: {} };
}

const click = (ctx, action, key) => Object.assign(ctx, cateringAction(ctx, action, key, {}));

test("Catering keeps a separate staff order, checks deadlines and reflags changed orders", () => {
  const ctx = fixture();
  click(ctx, "catering", id);
  expect(renderCatering(ctx)).toContain("Active roster · 1");
  const next = structuredClone(ctx.data);
  for (const bad of [{ caCount: "0" }, { caCount: "1.5" }, { caCount: "10000" }, { caSupplier: " " },
    { caDate: "2026-12-32" }, { caDate: nextDay }, { caTime: "12:00" }, { caTime: "10:65" }]) {
    expect(() => saveCatering(ctx, "caSave", { ...details, ...bad }, next)).toThrow();
  }
  expect(next).toEqual(ctx.data);
  saveCatering(ctx, "caOrdered", details, next);
  expect(next.catering[date][1]).toEqual({ count: 22, supplier: "New Kitchen", deadlineDate: date, deadline: "09:45" });
  expect(next.d[date].m[1][4]).toBe(1);
  expect(ctx.data.d[date].m[1][4]).toBe(2);
  expect(next.p).toEqual(ctx.data.p);
  expect(next.plans).toEqual(ctx.data.plans);
  const revised = structuredClone(next);
  saveCatering({ ...ctx, data: next }, "caSave", { ...details, caCount: "21" }, revised);
  expect(revised.d[date].m[1][4]).toBe(2);
  saveCatering({ ...ctx, data: next }, "caReopen", details, revised);
  expect(revised.d[date].m[1][4]).toBe(0);
});

test("Catering scopes selection to filtered dates and snapshots explicit defaults on confirmation", () => {
  const ctx = fixture();
  click(ctx, "caSelect", date);
  expect(ctx.temp.picked).toHaveLength(3);
  click(ctx, "caFilter", "todo");
  expect(ctx.temp.picked).toEqual([]);
  click(ctx, "caSelect", "week");
  expect(ctx.temp.picked).toEqual([date + "/3", nextDay + "/1"]);
  const next = structuredClone(ctx.data);
  expect(() => saveCatering(ctx, "caConfirm", {}, next)).toThrow();
  click(ctx, "caPreview", "confirm");
  expect(renderCatering(ctx)).toContain("Confirm ordered · 2");
  saveCatering(ctx, "caConfirm", {}, next);
  expect(next.d[date].m[1][4]).toBe(2);
  expect(next.d[nextDay].m[1][4]).toBe(1);
  expect(next.catering[nextDay][1]).toEqual({ ...defaults, deadlineDate: date });
  delete ctx.data.serviceDefaults;
  const incomplete = structuredClone(ctx.data);
  expect(renderCatering(ctx)).toContain("Complete order details");
  expect(() => saveCatering(ctx, "caConfirm", {}, incomplete)).toThrow();
  expect(incomplete).toEqual(ctx.data);
});

test("Catering previews and native workbook select club fields and keep formula-like cells as text", async () => {
  const ctx = fixture();
  ctx.data.catering = { [date]: { 1: { ...defaults, supplier: "=Evil()<b>&", deadlineDate: date, deadline: "09:00" } } };
  click(ctx, "caToggle", id);
  click(ctx, "caPreview", "Excel");
  expect(renderCatering(ctx)).not.toMatch(/Fruit|Toast|Secret player|Private note/);
  const rows = cateringRows(ctx.data, [date]);
  const blob = cateringWorkbook(rows);
  const xml = await blob.text();
  expect(xml.startsWith("PK")).toBe(true);
  expect(xml).toContain("xl/worksheets/sheet1.xml");
  expect(xml).toContain('t="inlineStr" s="0"><is><t xml:space="preserve">=Evil()&lt;b&gt;&amp;');
  expect(xml).toContain('<c t="n"><v>19</v></c>');
  for (const output of [xml, cateringPaper(rows)]) {
    expect(output).toContain("=Evil()&lt;b&gt;&amp;");
    expect(output).not.toMatch(/<f>|Published title|Private note|Staff note|Secret player/);
  }
});

test("Filter changes require re-selection and exports show supplier scope, incomplete orders and extra slots", () => {
  const ctx = fixture();
  ctx.data.d[date].m[7] = ["21:30", "Bus", "Travel box", "", 1];
  ctx.data.catering = { [date]: { 7: { ...defaults, supplier: "Road & Air", deadlineDate: date } } };
  click(ctx, "caSelect", "week");
  click(ctx, "caPreview", "PDF");
  expect(renderCatering(ctx)).toContain("multiple suppliers");
  expect(renderCatering(ctx)).toContain("2 incomplete");
  click(ctx, "caBack");
  click(ctx, "caSupplierFilter", "/Road & Air");
  expect(renderCatering(ctx)).toContain("Selection cleared");
  expect(renderCatering(ctx)).not.toContain("caPreview");
  expect(() => click(ctx, "caPreview", "Excel")).toThrow("Select meals");
  click(ctx, "caSelect", "week");
  expect(ctx.temp.picked).toEqual([date + "/7"]);
  click(ctx, "caPreview", "Excel");
  expect(renderCatering(ctx)).toContain("Travel snack · Travel box");
  expect(renderCatering(ctx)).not.toMatch(/Pasta|Fruit|Toast|multiple suppliers/);
  click(ctx, "caBack");
  click(ctx, "caFilter", "ordered");
  expect(() => click(ctx, "caPreview", "PDF")).toThrow("Select meals");
});

test("Reopening an order needs no details and never invents a supplier", () => {
  const ctx = fixture();
  click(ctx, "catering", date + "/0");
  expect(renderCatering(ctx)).toContain('formnovalidate data-submit="caReopen"');
  const next = structuredClone(ctx.data);
  saveCatering(ctx, "caReopen", {}, next);
  expect(next.d[date].m[0][4]).toBe(0);
  expect(next.catering).toBeUndefined();
  expect(next.p).toEqual(ctx.data.p);
});
