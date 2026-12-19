import { expect, test } from "@playwright/test";

test("IDP waits for player details before deciding whether to show empty goals", async ({ page }) => {
  const player = { id: "p1", name: "Sam Park", position: "Goalkeeper" };
  const profile = { playerId: player.id, playerName: player.name, position: player.position };
  const focus = { id: "f1", playerId: player.id, title: "Save selection", focusLevel: "main", status: "Active" };
  const dashboard = Promise.withResolvers();
  const detail = Promise.withResolvers();
  let playerLoads = 0;
  await page.route("**/__idp-loading", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/src/modules/idp/idp.css"><main id="idpWorkspace"></main>',
  }));
  await page.route("**/api/idp?*", async (route) => {
    const action = new URL(route.request().url()).searchParams.get("action");
    if (action === "dashboard") return route.fulfill({ json: await dashboard.promise });
    if (action === "player") {
      playerLoads++;
      return route.fulfill({ json: await detail.promise });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto("/__idp-loading");
  await page.evaluate(async (player) => {
    const idp = await import("/src/modules/idp/index.mjs");
    const root = document.querySelector("#idpWorkspace");
    root.addEventListener("click", idp.handleClick);
    idp.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => true,
      getPlayerProfilesState: () => ({ players: [player] }) });
  }, player);
  const request = page.waitForRequest("**/api/idp?action=player&*");
  await page.getByRole("button", { name: player.name, exact: true }).click();
  await request;
  const panel = page.locator(".idp-player-profile");
  await expect(page.getByRole("heading", { name: player.name })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Squad" })).toBeVisible();
  await expect(panel.locator(".idp-goals-board, .idp-development-slot-empty, .idp-workflow-board")).toHaveCount(0);
  await expect(panel.locator('[aria-busy="true"]')).toBeVisible();
  await expect(page.locator(".idp-stage-actions")).toHaveCount(0);
  dashboard.resolve({ players: [{ profile, focus, overallStatus: "On Track" }] });
  await expect(page.locator(".idp-profile-header-status")).toHaveText("On Track");
  await expect(panel.locator(".idp-goals-board, .idp-development-slot-empty")).toHaveCount(0);
  await panel.getByRole("button", { name: "Goals", exact: true }).click();
  await expect(panel.locator(".idp-goals-board")).toHaveCount(0);
  await panel.getByRole("button", { name: "IDP", exact: true }).click();
  detail.resolve({ profile, focuses: [focus] });
  await expect(panel.getByText(focus.title, { exact: true })).toBeVisible();
  await expect(panel.locator('[aria-busy="true"], .idp-profile-goal-panel')).toHaveCount(0);
  await expect(page.locator(".idp-stage-actions")).toBeVisible();
  expect(playerLoads).toBe(1);
});
