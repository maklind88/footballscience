import { test, expect } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";
import { measureWorkspaceStartup } from "./helpers/workspace-startup.mjs";

test.use({ serviceWorkers: "block" });

for (const workspace of ["home", "idp"]) {
  test(`startup records the first visible ${workspace} frame with a restored session`, async ({ page, baseURL }) => {
    await installSetPiecesCentralFixture(page);
    await page.route("**/api/idp?*", route => route.fulfill({ json: {
      players: [{ profile: { playerId: "test", playerName: "QA Player" }, overallStatus: "On Track" }],
      sync: { revision: 1 },
    } }));
    const times = await measureWorkspaceStartup(page, baseURL, workspace);
    expect(Object.keys(times).sort()).toEqual(["app", "data", "shell", "together", "view", "workspace"]);
    expect(times.workspace).toBe(workspace);
    expect(times.view).toBeGreaterThanOrEqual(times.shell);
    expect(times.together).toBeGreaterThanOrEqual(Math.max(times.app, times.view, times.data));
    await expect(page.locator(".platform-boot-screen")).toBeHidden();
    await expect(page.locator(workspace === "home" ? "#dashboardSchedulePreview" : "[data-idp-player='test']")).toBeVisible();
    expect(await page.evaluate(() => window.__qaWorkspaceStart)).toEqual(times);
  });
}
