import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

const origin = "https://startup.test";
const versionKey = "footballscience-build-version";
const publicAsset = /^\/(?:(?:src|assets)\/(?:[\w-]+\/)*)?[\w.-]+\.(?:m?js|css|png|svg|webp|woff2?|webmanifest)$/;

async function expectHome(page, build) {
  await page.waitForFunction(version => window.__assetVersion === version &&
    window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated() &&
    document.body.dataset.activeWorkspace === "home" && !document.body.classList.contains("is-booting"), build);
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
}

async function prepareStartup(page) {
  // A non-local origin exercises version checks. Only the fixture and public files on disk can respond.
  const assets = [];
  let documents = 0;
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== "GET") return route.abort();
    if (url.pathname === "/") {
      documents++;
      return route.fulfill({ path: fileURLToPath(new URL("../index.html", import.meta.url)) });
    }
    if (!publicAsset.test(url.pathname)) return route.abort();
    assets.push(url);
    return route.fulfill({ path: fileURLToPath(new URL(".." + url.pathname, import.meta.url)) });
  });
  await installSetPiecesCentralFixture(page);
  await page.addInitScript(key => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, "dpl_PreviousStartupVersion");
  }, versionKey);

  return { assets, documents: () => documents };
}

test("One signed-in start per build, with preload while the profile is checked and no duplicate styles", async ({ page }) => {
  const { assets, documents } = await prepareStartup(page);
  let buildId = "dpl_CurrentStartupVersion";
  let configReads = 0;
  await page.route("**/api/client-config*", route => {
    configReads++;
    return route.fulfill({ json: { ok: true, buildId, url: "https://qa.supabase.co",
      anonKey: "qa-public-key", hasServiceRoleKey: true } });
  });

  let release;
  let checkingProfile = false;
  let styles;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/admin-users?me=1", async route => {
    checkingProfile = true;
    await gate;
    await route.fallback();
  });
  const runtimeVersions = () => assets.filter(url => url.pathname === "/app-runtime.js").map(url => url.searchParams.get("v"));
  try {
    await page.goto(origin + "/?workspace=home", { waitUntil: "commit" });
    await expect.poll(() => checkingProfile && runtimeVersions()).toEqual([buildId]);
    await expect(page.locator(".platform-boot-screen")).toBeVisible();
    await expect(page.locator("#hubShell")).toBeHidden();
    styles = await page.locator('head link[rel="stylesheet"][id]').evaluateAll(
      links => links.map(link => new URL(link.href).pathname));
    expect(await page.evaluate(() => Boolean(window.__footballScienceAppReady || window.footballScienceDataSafety))).toBe(false);
  } finally {
    release();
  }

  await expectHome(page, buildId);
  expect(documents()).toBe(1);
  expect(configReads).toBe(1);
  expect(runtimeVersions()).toEqual([buildId]);
  expect(assets.some(url => url.pathname === "/src/modules/game-simulator/index.mjs")).toBe(false);
  expect(styles).toEqual(expect.arrayContaining(["/styles.css", "/platform-navigation.css"]));
  for (const path of styles) {
    expect(assets.filter(url => url.pathname === path), path).toHaveLength(1);
  }

  // A deployment after the page became ready must still trigger one update.
  buildId = "dpl_NewerStartupVersion";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await page.waitForURL(url => url.searchParams.get("_build") === buildId);
  await expectHome(page, buildId);
  expect(documents()).toBe(2);
  expect(configReads).toBe(3);
});

test("a config outage does not block session restore or turn a cached build into a reload", async ({ page }) => {
  const { documents } = await prepareStartup(page);
  await page.addInitScript(() => {
    localStorage.setItem("footballscience-client-config-v1", JSON.stringify({
      savedAt: Date.now(), url: "https://qa.supabase.co", anonKey: "qa-public-key", buildId: "dpl_CachedOnly",
    }));
  });
  let reads = 0;
  await page.route("**/api/client-config*", route => {
    reads++;
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  await page.goto(origin + "/?workspace=home");
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator(".platform-boot-screen")).toBeHidden();
  expect(await page.evaluate(() => window.__assetVersion)).not.toBe("dpl_CachedOnly");
  expect(documents()).toBe(1);
  expect(reads).toBe(1);
});
