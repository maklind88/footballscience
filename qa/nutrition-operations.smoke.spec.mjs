import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import contract from "../api/_lib/nutrition-contract.js";
import { dayDraft } from "../src/modules/nutrition/nutrition-state.mjs";

const today = "2026-12-30";

async function planner(page, configure = () => {}) {
  const { server } = await installSdpAppFixture(page, { role: "admin" });
  const data = { d: {}, p: {}, plans: {}, b: ["07:30", "Club", "Oats", "", 0], t: {}, saved: [], foods: [] };
  configure(data);
  expect(contract.validDocument(data)).toBe(true);
  const state = { data, version: 0, today, roster: [{ id: "club/77", name: "QA Player", number: "77" }] };
  const scope = { ok: true, actorId: server.actor.id, teamId: "22222222-3333-4444-8555-666666666666" };
  await page.route("**/api/nutrition**", async route => {
    const request = route.request();
    if (new URL(request.url()).searchParams.get("view") === "access") return route.fulfill({ json: scope });
    if (request.method() === "POST") {
      const update = request.postDataJSON();
      expect(update.version).toEqual(state.version);
      expect(contract.validDocument(update.data)).toBe(true);
      expect(contract.validChanges(state.data, update.data, state.roster)).toBe(true);
      state.data = update.data;
      state.version++;
    }
    return route.fulfill({ json: { ...scope, ...state } });
  });
  await page.goto("/?workspace=nutrition");
  await waitForStorageHealthApp(page);
  const pane = page.locator("#fs-nutrition-suite");
  const button = name => pane.getByRole("button", { name, exact: typeof name === "string" });
  const field = name => pane.locator('[name="' + name + '"]');
  const click = async name => {
    await button(name).click({ timeout: 5000 });
    await expect(pane).not.toHaveAttribute("aria-busy", "true");
  };
  return { state, pane, click, button, field };
}

test("Mixed columns need headings. Repeating an extra meal and standard breakfast leaves shared menus unchanged", async ({ page }) => {
  const { pane, state, click, field } = await planner(page);
  await click("Import menu");
  await field("menuPlace").fill("Bus");
  await field("menuTable").fill("2026-12-30|Pasta|Snack\n2026-12-31|Salad");
  await click("Preview import");
  await expect(pane.locator(".error")).toContainText("heading row");
  expect(state.version).toBe(0);
  await field("menuTable").fill("Date\tLunch\tTravel snack\n2026-12-30\tPasta\tSnack\n2026-12-31\tSalad\t\n2026-12-31\tDup\t");
  await pane.getByText("Lunch time and location", { exact: true }).click();
  await field("lunchTime").fill("13:15");
  await field("lunchPlace").fill("Hotel");
  await click("Preview import");
  await expect(pane).toContainText("Row 4 · Duplicate date");
  await expect(pane.locator(".nb-extra")).toContainText("Travel snack");
  await click("Add to drafts");
  expect(state.data.d[today].m[1]).toEqual(["13:15", "Hotel", "Pasta", "", 0]);
  await click("Copy & repeat");
  await click("Single meal");
  await field("copySlot").selectOption("7");
  await field("to").fill("2026-12-31");
  await click("Preview copies");
  await click("Add to drafts");
  expect(state.data.d["2026-12-31"].m[7]).toEqual(["20:00", "Bus", "Snack", "", 0]);
  await click("Copy & repeat");
  await click("Standard breakfast");
  await field("to").fill("2026-12-31");
  await click("Preview copies");
  await click("Add to drafts");
  expect(state.data.d["2026-12-31"].m[0]).toEqual(state.data.b);
  expect(state.data.p).toEqual({});
});

test("Review descriptions when renaming meals and choose which locations to change", async ({ page }) => {
  const { pane, state, click, field } = await planner(page, data => {
    const day = dayDraft(data, today, () => ({}));
    day.m[0] = ["08:00", "Club", "Eggs", "Eggs with toast", 0];
    day.m[1] = ["12:00", "Club", "Chicken pasta", "Roast chicken", 1];
    day.m[2] = ["15:00", "Bus", "Fruit", "", 0];
    data.d[today] = day;
  });
  await click("Edit day");
  await field("defaultVenue").fill("Hotel");
  await pane.getByText("Apply location to selected meals", { exact: true }).click();
  await field("applyVenue2").uncheck();
  await click("Apply location");
  await expect(field("venue0")).toHaveValue("Hotel");
  await expect(field("venue1")).toHaveValue("Hotel");
  await expect(field("venue2")).toHaveValue("Bus");
  await field("dish1").fill("Lentil soup");
  await expect(field("description1")).toBeVisible();
  await expect(field("description1")).toHaveValue("");
  await field("reuse1").check();
  await expect(field("description1")).toHaveValue("Roast chicken");
  await field("reuse1").uncheck();
  await field("description1").fill("With rice");
  await click("Save draft");
  expect(state.data.d[today].m[1]).toEqual(["12:00", "Hotel", "Lentil soup", "With rice", 2]);
  expect(state.data.d[today].m[0][3]).toBe("Eggs with toast");
  await click("Edit Breakfast");
  await field("title").fill("Oatmeal");
  await expect(field("details")).toHaveValue("");
  await click("Save meal");
  expect(state.data.d[today].m[0][3]).toBe("");
  expect(state.data.p).toEqual({});
});

test("Catering reopens incomplete orders, resets filtered selections and exports only chosen supplier rows", async ({ page }) => {
  const { pane, state, click, button, field } = await planner(page, data => {
    const day = dayDraft(data, today, () => ({}));
    day.m[0] = ["07:00", "Club", "Buffet", "", 1];
    day.m[1] = ["12:00", "Club", "Pasta", "", 0];
    day.m[7] = ["20:00", "Bus", "Travel box", "", 0];
    data.d[today] = day;
    const details = { count: 20, deadlineDate: "2026-12-29", deadline: "12:00" };
    data.catering = { [today]: { 1: { ...details, supplier: "Club kitchen" }, 7: { ...details, supplier: "Travel kitchen" } } };
  });
  await click("Catering");
  await click(/Edit order · Breakfast/);
  await expect(field("caSupplier")).toHaveValue("");
  await click("Reopen order");
  expect(state.data.d[today].m[0][4]).toBe(0);
  expect(state.data.catering[today][0]).toBeUndefined();
  await click("Select week");
  await click("PDF");
  await expect(pane).toContainText("multiple suppliers");
  await expect(pane).toContainText("1 incomplete");
  await click("Back");
  await click("Travel kitchen");
  await expect(pane).toContainText("Selection cleared");
  await expect(button("Excel")).toHaveCount(0);
  await click("Select filtered meals");
  await click(/^To order/);
  await expect(button("PDF")).toHaveCount(0);
  await click("Select filtered meals");
  await click("Excel");
  await expect(pane.locator(".ca-sheet")).toContainText("Travel snack · Travel box");
  await expect(pane.locator(".ca-sheet")).not.toContainText("Pasta");
  const exported = page.waitForEvent("download");
  await click("Download Excel");
  const workbook = await readFile(await (await exported).path(), "utf8");
  expect(workbook).toContain("Travel box");
  expect(workbook).not.toMatch(/Pasta|Buffet|Club kitchen/);
  expect(state.version).toBe(1);
  expect(state.data.p).toEqual({});
});
