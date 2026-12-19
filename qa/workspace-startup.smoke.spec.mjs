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
    const boards = [];
    page.on("request", request => {
      const file = new URL(request.url()).pathname.split("/").pop();
      if (["idp-player-board-pitch.css", "idp-board-toolbox.css"].includes(file)) boards.push(file);
    });
    const times = await measureWorkspaceStartup(page, baseURL, workspace);
    expect(Object.keys(times).sort()).toEqual(["app", "data", "shell", "together", "view", "workspace"]);
    expect(times.workspace).toBe(workspace);
    expect(times.view).toBeGreaterThanOrEqual(times.shell);
    expect(times.together).toBeGreaterThanOrEqual(Math.max(times.app, times.view, times.data));
    await expect(page.locator(".platform-boot-screen")).toBeHidden();
    await expect(page.locator(workspace === "home" ? "#dashboardSchedulePreview" : "[data-idp-player='test']")).toBeVisible();
    if (workspace === "idp") await expect(page.locator("#idp-profile-focus-styles")).toHaveJSProperty("rel", "stylesheet");
    expect(boards.sort()).toEqual(["idp-board-toolbox.css", "idp-player-board-pitch.css"]);
    expect(await page.evaluate(() => window.__qaWorkspaceStart)).toEqual(times);
  });
}

test("a central response during the first IDP request lets the player list paint before rebuilding", async ({ page }) => {
  await installSetPiecesCentralFixture(page);
  const central = Promise.withResolvers();
  const dashboard = Promise.withResolvers();
  await page.addInitScript(() => {
    const order = window.__qaIdpOrder = [];
    let reloading;
    Object.defineProperty(window, "__footballScienceCentralReloading", {
      get: () => reloading,
      set(value) { reloading = value; if (value) order.push("rebuild"); },
    });
    window.addEventListener("footballscience:central-state-ready", () => order.push("ready"));
    function observeList() {
      if (document.querySelector('#idpWorkspace [data-idp-player="ordered"]')?.getClientRects().length) {
        order.push("list");
      } else requestAnimationFrame(observeList);
    }
    requestAnimationFrame(observeList);
  });
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() === "GET") await central.promise;
    await route.fallback();
  });
  await page.route("**/api/idp?*", async route => {
    await dashboard.promise;
    await route.fulfill({ json: {
      players: [{ profile: { playerId: "ordered", playerName: "QA Player" } }], sync: { revision: 1 },
    } });
  });
  try {
    await page.goto("/?workspace=idp", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#idpWorkspace .idp-notice.is-loading")).toBeVisible();
    central.resolve();
    await page.waitForFunction(() => window.__qaIdpOrder.includes("ready"));
    dashboard.resolve();
    await page.waitForFunction(() => window.__qaIdpOrder.includes("rebuild") && window.__qaIdpOrder.includes("list"));
    expect(await page.evaluate(() => window.__qaIdpOrder)).toEqual(["ready", "list", "rebuild"]);
  } finally {
    central.resolve();
    dashboard.resolve();
  }
});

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
  await page.route("**/api/idp?*", route => route.fulfill({ json: {
    players: [{ profile: { playerId: "startup-test", playerName: "QA Player" } }], sync: { revision: 1 },
  } }));
  try {
    await page.goto(new URL("/?workspace=idp", baseURL).href, { waitUntil: "commit" });
    await expect.poll(() => [entry, sheet].every(path => paths.some(url => url.pathname === path))).toBe(true);
    expect(paths.some(url => url.pathname === "/api/idp")).toBe(false);
    await expect(page.locator("#hubShell")).toBeHidden();
  } finally {
    release();
  }
  await expect(page.locator("[data-idp-search]")).toBeVisible();
  await expect(page.locator('#idpWorkspace [data-idp-player="startup-test"]')).toBeVisible();
  expect(paths.filter(url => /\/(idp-clip-sharing\.mjs|playerClipDeliveryService\.js|trackingBenchmarkStateService\.js)$/.test(url.pathname))).toEqual([]);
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

test("a stale preview link never preloads an inaccessible workspace", async ({ page }) => {
  await installSetPiecesCentralFixture(page);
  const requests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/scouting-workspace.")) requests.push(request.url());
  });
  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(page.locator("#dashboardSchedulePreview")).toBeVisible();
  expect(requests).toEqual([]);
});

for (const preview of [true, false]) {
  test(`a slow IDP start precedes optional background work (preview access ${preview})`, async ({ page }) => {
    const fixture = await installSetPiecesCentralFixture(page);
    if (preview) {
      await page.route("**/api/admin-users**", route =>
        new URL(route.request().url()).searchParams.get("me") === "1"
          ? route.fulfill({ json: { ok: true, user: fixture.actor, canPreviewWorkspaces: true } })
          : route.fallback());
    }
    const requests = [];
    page.on("request", request => {
      const { pathname } = new URL(request.url());
      if (["/scouting-workspace.js", "/transfer-room.js"].includes(pathname)) requests.push(pathname);
    });
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/src/modules/idp/index.mjs*", async route => {
      await gate;
      await route.continue();
    });
    await page.route("**/api/idp?*", route => route.fulfill({ json: { players: [], sync: { revision: 1 } } }));
    try {
      await page.goto("/?workspace=idp", { waitUntil: "domcontentloaded" });
      await expect(page.locator("#idpWorkspace .idp-loading-panel")).toBeVisible();
      // Let both legacy idle timers expire while the module is still pending.
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 1500)));
      expect(requests).toEqual([]);
    } finally {
      release();
    }
    await expect(page.locator("[data-idp-player], .idp-empty-row").first()).toBeVisible();
    await expect(page.locator(".idp-notice.is-loading, .idp-notice.is-warning")).toHaveCount(0);
    expect(requests).toEqual([]);
    await page.locator("[data-idp-search]").click();
    if (preview) {
      await expect.poll(() => requests).toEqual(["/scouting-workspace.js", "/transfer-room.js"]);
    } else {
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 2100)));
      expect(requests).toEqual([]);
    }
  });
}
