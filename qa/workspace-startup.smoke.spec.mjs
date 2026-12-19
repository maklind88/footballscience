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

test("IDP program files can arrive during startup without running the workspace early", async ({ page, baseURL }) => {
  await installSetPiecesCentralFixture(page);
  const paths = [];
  const entry = "/src/modules/idp/index.mjs";
  const sheet = "/src/modules/idp/idp.css";
  page.on("request", request => paths.push(new URL(request.url())));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/app-runtime.js*", async route => {
    await gate;
    await route.continue();
  });
  await page.route("**/api/idp?*", route => route.fulfill({ json: { players: [], sync: { revision: 1 } } }));
  try {
    await page.goto(new URL("/?workspace=idp", baseURL).href, { waitUntil: "commit" });
    await expect.poll(() => [entry, sheet].every(path => paths.some(url => url.pathname === path))).toBe(true);
    expect(paths.some(url => url.pathname === "/api/idp")).toBe(false);
    await expect(page.locator("#hubShell")).toBeHidden();
  } finally {
    release();
  }
  await expect(page.locator("[data-idp-search]")).toBeVisible();
  const version = await page.evaluate(() => window.__assetVersion);
  for (const path of [entry, sheet]) {
    expect(paths.filter(url => url.pathname === path).map(url => url.searchParams.get("v"))).toEqual([version]);
  }
});

test("direct Home takes precedence over the last workspace and never hints IDP", async ({ page, baseURL }) => {
  await installSetPiecesCentralFixture(page);
  await page.addInitScript(() => sessionStorage.setItem("football-workspace-last-active-local-v1", "idp"));
  await measureWorkspaceStartup(page, baseURL, "home");
  await expect(page.locator('link[rel=modulepreload][href*="/idp/index.mjs"]')).toHaveCount(0);
});
