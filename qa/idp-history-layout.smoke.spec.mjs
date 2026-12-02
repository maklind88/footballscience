import { expect, test } from "@playwright/test";

test("IDP History keeps update dates, details and older entries readable", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const profile = { playerId: "history-test", playerName: "History Test" };
  const focuses = [{ id: "focus-1", title: "Back shoulder timing", description: "Attack the blindside run after the first pressing cue." }];
  const milestones = Array.from({ length: 7 }, (_, index) => ({
    id: `update-${index}`,
    title: index === 6 ? "Current focus created" : `Development update ${index + 1}`,
    ...(index === 6 ? { focusId: "focus-1" } : {}),
    createdBy: "coach-1",
    occurredOn: `2026-11-${20 + index}`,
  }));
  await page.route("**/__idp-history-test", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>',
  }));
  await page.route("**/api/idp?*", (route) => {
    const action = new URL(route.request().url()).searchParams.get("action");
    return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, focuses, milestones } });
  });
  await page.goto("/__idp-history-test");
  await page.evaluate(async () => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    module.render({
      ui: { idpWorkspace: root }, win: window, canEdit: () => true,
      users: [{ id: "coach-1", name: "Test Coach", role: "coach" }],
    });
  });
  await page.locator('[data-idp-player="history-test"]').click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.locator(".idp-river-panel");
  const items = history.getByRole("listitem");
  const showEarlier = history.locator("[data-idp-timeline-more]");
  const first = items.first();
  const date = first.locator("time");
  const title = first.getByRole("heading", { name: "Current focus created" });
  await expect(history.getByRole("heading", { name: "History", exact: true })).toBeVisible();
  await expect(history.getByText("7 updates", { exact: true })).toBeVisible();
  await expect(items).toHaveCount(5);
  await expect(date).toHaveText("26 Nov 2026");
  await expect(date).toHaveAttribute("datetime", "2026-11-26");
  await expect(first.getByText("By Test Coach")).toBeVisible();
  await expect(first.getByText("Back shoulder timing")).toBeVisible();
  await expect(first.getByText(focuses[0].description)).toBeVisible();
  expect((await title.boundingBox()).x).toBeGreaterThan((await date.boundingBox()).x);
  await expect(showEarlier).toHaveText(/Show 2 earlier updates/);
  await showEarlier.press("Enter");
  await expect(items).toHaveCount(7);
  await expect(items.last().locator("time")).toHaveText("20 Nov 2026");

  await page.setViewportSize({ width: 390, height: 800 });
  expect((await title.boundingBox()).y).toBeGreaterThan((await date.boundingBox()).y);
  expect(await history.evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true);
  await showEarlier.click();
  await expect(items).toHaveCount(5);
  await expect(showEarlier).toBeFocused();
});
