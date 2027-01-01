import { expect, test } from "@playwright/test";
import contract from "../api/_lib/nutrition-contract.js";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

test("Planner carries the selected date across week, day, month and the shared team comparison", async ({ page }, testInfo) => {
  const { server } = await installSdpAppFixture(page, { role: "admin" });
  const scope = { ok: true, actorId: server.actor.id, teamId: "22222222-3333-4444-8555-666666666666" };
  const state = {
    ...scope, version: 0, today: "2026-12-30", roster: [],
    data: { d: {}, p: {}, plans: {}, b: null, t: {}, saved: [], foods: [] },
  };
  await page.route("**/api/nutrition**", async route => {
    const req = route.request();
    if (new URL(req.url()).searchParams.get("view") === "access") return route.fulfill({ json: scope });
    if (req.method() === "POST") {
      const { data, version } = req.postDataJSON();
      expect(version).toBe(state.version);
      expect(contract.validDocument(data)).toBe(true);
      expect(contract.validChanges(state.data, data, state.roster)).toBe(true);
      state.version++;
      state.data = data;
    }
    return route.fulfill({ json: state });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?workspace=nutrition");
  await waitForStorageHealthApp(page);
  const pane = page.locator("#fs-nutrition-suite");
  const click = async name => {
    await pane.getByRole("button", { name, exact: true }).click({ timeout: 6000 });
    await expect(pane).not.toHaveAttribute("aria-busy", "true");
  };
  const field = name => pane.locator(`[name="${name}"]`);
  const inApp = pane.locator(".club-preview");
  const friday = "2027-01-01";
  await expect(pane.locator(".days.month [aria-pressed=true]")).toHaveAttribute("data-key", state.today);
  await click("Week");
  await click("Plan meals · Jan 1");
  await field("defaultVenue").fill("Hotel");
  await field("dish0").fill("Oats");
  await field("dish1").fill("Chicken wrap");
  await field("dish3").fill("Salmon and rice");
  await pane.locator(".day-extras > summary").click();
  await field("dish7").fill("Travel fruit");
  await field("venue7").fill("Team bus");
  await click("Save draft");
  await expect(pane.locator(".extra-services")).toContainText("Travel fruit");
  await click("Check orders · Jan 1 · 4 to order");
  await click("Day");
  await expect(pane.locator(".days.day [aria-pressed=true]")).toHaveAttribute("data-key", friday);
  await expect(pane.locator("aside")).toContainText("Travel fruit");
  await expect(inApp).toContainText("No club meals shared");
  await click("Share day");
  await click("Share selected");
  await expect(inApp).toContainText("Team bus");
  const symbols = pane.locator("aside .menurow svg.n-meal-art");
  await expect(symbols).toHaveCount(4);
  const previewSymbol = inApp.locator(".meal-symbol").first();
  await expect(previewSymbol).toBeVisible();
  for (const size of ["width", "height"]) {
    const previewSize = await previewSymbol.evaluate((node, prop) => getComputedStyle(node)[prop], size);
    await expect(symbols.first()).toHaveCSS(size, previewSize);
  }
  await click("Edit Lunch");
  await field("title").fill("Lentil soup");
  await click("Save meal");
  await expect(pane.locator("aside")).toContainText("Lentil soup");
  await expect(inApp).toContainText("Chicken wrap");
  await expect(inApp).not.toContainText("Lentil soup");
  await click("Previous period");
  await expect(pane.locator(".daytitle")).toContainText("Dec 31");
  await expect(inApp).not.toContainText("Team bus");
  await click("Next period");
  await expect(pane.locator(".daytitle")).toContainText("Jan 1");
  const view = pane.getByRole("group", { name: "Calendar view" });
  const buttonPositions = () => view.getByRole("button").evaluateAll(buttons => buttons.map(button => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return [x, y, width, height].map(Math.round);
  }));
  for (const width of [1470, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 880 });
    await expect(pane.locator(".nbar .n-calendar-view + .n-settings")).toBeVisible();
    await expect(view.getByRole("button")).toHaveCount(3);
    const positions = await buttonPositions();
    const settings = await pane.locator(".n-settings").boundingBox();
    const [x, y, w, h] = positions[2];
    expect(settings.x - x - w).toBeGreaterThanOrEqual(0);
    expect(settings.x - x - w).toBeLessThan(24);
    expect(Math.abs(settings.y + settings.height / 2 - y - h / 2)).toBeLessThan(2);
    for (const mode of ["Week", "Month", "Day"]) {
      await click(mode);
      await expect(view.getByRole("button", { name: mode })).toHaveAttribute("aria-pressed", "true");
      await expect(pane.locator(".days." + mode.toLowerCase() + " [aria-pressed=true]")).toHaveAttribute("data-key", friday);
      expect(await buttonPositions()).toEqual(positions);
    }
    if ([1470, 1024, 390, 320].includes(width)) {
      await page.screenshot({ path: testInfo.outputPath("toolbar-" + width + ".png"), clip: { x: 0, y: 0, width, height: 440 } });
    }
    await expect.poll(() => pane.evaluate(el => Math.max(el.scrollWidth - el.clientWidth,
      el.getBoundingClientRect().right - document.documentElement.clientWidth))).toBeLessThanOrEqual(1);
  }
  await click("Month");
  await expect(pane.locator(".period")).toHaveText("January 2027");
  await click("Repeat breakfast");
  await expect(field("copySlot")).toHaveValue("0");
  await click("Cancel");
  await click("Settings");
  await click("Education");
  await click("Recovery");
  await expect(pane.locator(".n-lesson")).toContainText("Default team message for recovery days");
  await click("Use suggested text");
  await expect(field("shortText")).toHaveValue(/Recovery sessions/);
  await expect(field("longText")).toHaveValue(/pickup time/);
  expect(state.data.t).toEqual({});
  expect(state.data.p[friday].m[1][2]).toBe("Chicken wrap");
  expect(state.version).toBe(3);
});
