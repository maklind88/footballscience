import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import contract from "../api/_lib/nutrition-contract.js";
import { dayDraft } from "../src/modules/nutrition/nutrition-state.mjs";

const mon = "2026-12-28", wed = "2026-12-30", fri = "2027-01-01", sat = "2027-01-02";
const training = [mon, wed, fri];
const event = (type, date, time, title = "Team") => ({ id: date, type, date, time, title });
const schedule = [...training.map(date => event("training", date, "10:15")),
  event("match", sat, "19:15", "Away vs Test Opponent"), event("off", "2027-01-03", "09:00")];

async function staff(page, { events = schedule, prior, role = "performance", fail, scheduleGate } = {}) {
  const { server } = await installSdpAppFixture(page, { role });
  const scope = { ok: true, actorId: server.actor.id, teamId: "22222222-3333-4444-8555-666666666666" };
  const data = { d: {}, p: {}, plans: {}, b: null, t: {}, saved: [], foods: [] };
  prior?.(data);
  const state = { ...scope, version: 0, today: wed, roster: [], data };
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() !== "GET") return route.fallback();
    if (scheduleGate) await scheduleGate;
    const entries = {
      "football-schedule-v1": JSON.stringify({ events }),
      "football-periodization-v2": JSON.stringify({ days: { [wed]: { sessionType: "Training", physicalLoad: "Moderate" } } }),
    };
    const metadata = Object.fromEntries(Object.keys(entries).map(key => [key, {
      revision: 1, organizationId: "set-pieces-org", moduleId: key.split("-")[1],
    }]));
    return route.fulfill({ json: { ok: true, entries, metadata } });
  });
  await page.route("**/api/nutrition**", route => {
    const req = route.request();
    const view = new URL(req.url()).searchParams.get("view");
    if (view === "access") return route.fulfill({ json: scope });
    if (view === "updates") return route.fulfill({ json: { ...scope, version: state.version, rows: [] } });
    if (req.method() === "POST") {
      if (fail) return route.fulfill({ status: fail, json: { ok: false } });
      const body = req.postDataJSON();
      expect(body.version).toBe(state.version);
      expect(contract.validDocument(body.data)).toBe(true);
      expect(contract.validChanges(state.data, body.data, state.roster)).toBe(true);
      state.data = body.data;
      state.version++;
    }
    return route.fulfill({ json: state });
  });
  await page.goto("/?workspace=nutrition");
  if (!scheduleGate) await waitForStorageHealthApp(page);
  const pane = page.locator("#fs-nutrition-suite");
  const btn = name => pane.getByRole("button", { name, exact: true });
  const click = async name => {
    await btn(name).click({ timeout: 6000 });
    await expect(pane).not.toHaveAttribute("aria-busy", "true");
  };
  const field = name => pane.locator('[name="' + name + '"]');
  const meal = (date, k) => field("meal-" + date + "-" + k);
  return { state, pane, btn, click, field, meal };
}

test("A direct link picks up a late team schedule without Refresh and keeps the selected date", async ({ page }) => {
  const gate = Promise.withResolvers();
  const { state, pane, click, btn } = await staff(page, { scheduleGate: gate.promise });
  try {
    await expect(btn("Plan week")).toBeVisible();
    await pane.locator('.days.month [data-key="2026-12-31"]').click();
    await expect(pane.locator('.days.month [data-key="' + wed + '"]')).not.toHaveAttribute("aria-label", /Yellow day/);
  } finally { gate.resolve(); }
  await expect(pane.locator('.days.month [data-key="' + wed + '"]')).toHaveAttribute("aria-label", /Yellow day/);
  await expect(pane.locator(".days.month [aria-pressed=true]")).toHaveAttribute("data-key", "2026-12-31");
  await click("Plan week");
  await expect(pane.locator(".nw-row:visible")).toHaveCount(4);
  expect(state.version).toBe(0);
});

for (const typing of [false, true]) {
  test("Late training dates in an open week " + (typing ? "preserve unsaved meals and require review" : "load automatically"), async ({ page }) => {
    const gate = Promise.withResolvers();
    const { state, pane, click, meal } = await staff(page, { scheduleGate: gate.promise });
    try {
      await click("Plan week");
      await expect(pane.locator(".nw-row:visible")).toHaveCount(7);
      if (typing) await meal(wed, 1).fill("Lunch");
    } finally { gate.resolve(); }
    await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated());
    expect(state.version).toBe(0);
    if (typing) {
      await expect(meal(wed, 1)).toHaveValue("Lunch");
      await click("Review week");
      await expect(pane.locator(".nw .error")).toContainText("schedule changed");
      await click("Save draft");
      expect(state.data.p).toEqual({});
      await expect(meal(wed, 1)).toHaveValue("Lunch");
      await expect(pane.locator(".nw .time-warning")).toHaveCount(1);
    }
    await expect(pane.locator(".nw-row:visible")).toHaveCount(4);
    await expect(pane.locator(".nw")).toContainText("Training · 10:15");
  });
}

test("First week from the month, paste, repeat, review, save, partial share and return to the selected date", async ({ page }, info) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { state, pane, click, field, meal, btn } = await staff(page);
  await expect(btn("Month")).toHaveAttribute("aria-pressed", "true");
  await expect(pane.locator(".n-metrics")).toHaveCount(0);
  await pane.locator('.days.month [data-key="2026-12-31"]').click();
  await click("Plan week");
  await expect(pane.locator(".nw-period")).toContainText("Dec 28 – Jan 3");
  await expect(pane.locator(".nw-row:visible")).toHaveCount(4);
  await expect(field("weekVenue")).toHaveValue("Club");
  await expect(btn("Save draft")).toBeDisabled();
  await expect(btn("Review week")).toBeDisabled();
  await expect(meal(sat, 7)).toBeVisible();
  await expect(field("time-" + sat + "-3")).toHaveValue("21:45");
  await expect(field("place-" + sat + "-7")).toHaveValue("Team bus");
  await expect(pane.locator(".nw")).not.toContainText("Test Opponent");
  await expect(pane.locator(".nw")).toContainText("Yellow day");
  await page.screenshot({ path: info.outputPath("desktop.png") });
  await meal(mon, 0).fill("Oats");
  await click("Paste from Excel");
  await field("menuTable").fill("Date|Lunch\n2027-01-05|Wrong week");
  await click("Fill week");
  await expect(pane.locator(".nw-issue")).toContainText("outside this week");
  await field("menuTable").fill("Date\tBreakfast\tLunch\tSmoothie\n12/28/2026\tOther\tSalad\tFruit\n12/30/2026\t\tWrap\t\n1/1/2027\t\tPasta\t");
  await click("Fill week");
  await click("Repeat breakfast on training days");
  for (const date of training) await expect(meal(date, 0)).toHaveValue("Oats");
  await expect(meal(sat, 0)).toHaveValue("");
  await expect(meal(mon, 2)).toHaveValue("Fruit");
  await meal(sat, 3).fill("Rice");
  await meal(sat, 7).fill("Snack pack");
  await field("weekVenue").fill("Club cafe");
  await expect(field("place-" + mon + "-0")).toHaveValue("Club cafe");
  await expect(field("place-" + sat + "-7")).toHaveValue("Team bus");
  const row = pane.locator('[data-date="' + wed + '"]');
  await row.locator(".nw-more > summary").click();
  await row.getByRole("button", { name: "Use suggestion" }).click();
  await click("Review week");
  expect(state.version).toBe(0);
  await expect(btn("Share 4 days with team")).toBeEnabled();
  await click("Edit week");
  await expect(meal(mon, 1)).toHaveValue("Salad");
  await click("Save draft");
  expect(state.version).toBe(1);
  expect(state.data.p).toEqual({});
  expect(state.data.d[wed].a[0]).toBeTruthy();
  expect(Object.keys(state.data.d)).toEqual([...training, sat]);
  expect(state.data.d[sat].m[7]).toEqual(["17:45", "Team bus", "Snack pack", "", 0]);
  await expect(btn("Save draft")).toBeDisabled();
  await expect(meal(wed, 1)).toHaveValue("Wrap");
  await meal(wed, 1).fill("Wrap & soup");
  await click("Review week");
  await field("publish" + sat).uncheck();
  await expect(pane.locator(".nw-total")).toContainText("3 days · 7 meals");
  await click("Edit week");
  await click("Review week");
  await expect(field("publish" + sat)).not.toBeChecked();
  await page.screenshot({ path: info.outputPath("review.png") });
  await click("Share 3 days with team");
  expect(state.version).toBe(2);
  expect(state.data.p[wed].m[1]).toEqual(["12:15", "Club cafe", "Wrap & soup", ""]);
  expect(state.data.d[mon].m[0][4]).toBe(0);
  expect(state.data.plans).toEqual({});
  expect(state.data.p[sat]).toBeUndefined();
  await expect(pane.locator(".days.month [aria-pressed=true]")).toHaveAttribute("data-key", "2026-12-31");
  await click("Edit week");
  await click("Review week");
  await click("Share 1 day with team");
  expect(Object.keys(state.data.p)).toHaveLength(4);
  await click("Edit week");
  await click("Back to month");
  await expect(pane.locator(".period")).toHaveText("December 2026");
});

test("Previous week fills empty home cells only, other days, changed orders and responsive editing", async ({ page }, info) => {
  const { state, pane, click, meal, field, btn } = await staff(page, { role: "admin", prior(data) {
    const last = dayDraft(data, "2026-12-21", () => ({}));
    last.m = { 0: ["08:00", "Club", "Eggs", "With toast", 1], 1: ["12:15", "Club", "Soup", "", 1] };
    data.d["2026-12-21"] = last;
    const current = dayDraft(data, mon, () => ({ activity: "Training · 10:15" }));
    current.m[1] = ["11:55", "Lounge", "Salad", "Peppers", 1];
    data.d[mon] = current;
  } });
  await click("Edit week");
  await click("Copy last week");
  await expect(meal(mon, 0)).toHaveValue("Eggs");
  await expect(meal(mon, 1)).toHaveValue("Salad");
  await meal(mon, 1).fill("Rice");
  await expect(field("details-" + mon + "-1")).toHaveValue("");
  await click(/Other days/);
  await expect(pane.locator(".nw-row:visible")).toHaveCount(7);
  await meal("2026-12-29", 2).fill("Smoothie");
  await click("Hide empty days");
  await expect(meal("2026-12-29", 2)).toBeVisible();
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 840 });
    await expect.poll(() => pane.evaluate(el => Math.max(el.scrollWidth - el.clientWidth,
      document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBeLessThanOrEqual(1);
    if (width === 390) await page.screenshot({ path: info.outputPath("phone.png") });
  }
  await click("Save draft");
  expect(state.data.d[mon].m[0]).toEqual(["07:30", "Club", "Eggs", "With toast", 0]);
  expect(state.data.d[mon].m[1]).toEqual(["11:55", "Lounge", "Rice", "", 2]);
  expect(state.data.d["2026-12-29"].m[2][2]).toBe("Smoothie");
  await click("Back to month");
  await expect(btn("Month")).toHaveAttribute("aria-pressed", "true");
  await click("Edit week");
  await click("Next week");
  await expect(pane.locator(".nw-period")).toContainText("Jan 4 – Jan 10");
  await click("Previous week");
  await click("Back to month");
  await expect(pane.locator(".days.month [aria-pressed=true]")).toHaveAttribute("data-key", wed);
});

test("Unfinished menus survive a cancelled navigation and a conflicting save", async ({ page }) => {
  const { pane, meal, click, btn } = await staff(page, { fail: 409 });
  await click("Plan week");
  await meal(mon, 1).fill("Lunch");
  page.once("dialog", dialog => dialog.dismiss());
  await click("Next week");
  await expect(meal(mon, 1)).toHaveValue("Lunch");
  await click("Save draft");
  await expect(pane.locator(".nflash")).toContainText("newer version");
  await expect(meal(mon, 1)).toHaveValue("Lunch");
  await expect(btn("Review week")).toBeDisabled();
  await expect(btn("Refresh")).toBeEnabled();
});
