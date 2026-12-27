import { expect, test } from "@playwright/test";
import { openScoutingDatabaseTab, startScoutingDatabaseLoad, waitForScoutingRows } from "./helpers/scouting-database-readiness.mjs";

const id = "scouting-excel::a-russo--arsenal--wsl-england--2025-2026--2207";
const season = "2025/2026";
const league = "WSL - England";
const row = [id, "A. Russo", "Arsenal", "Arsenal", league, season, "CF", 27, 18, 1400,
  "England", "England", "", "", {}, "scouting-excel", "", id];
const snapshot = { recordId: id, name: row[1], club: row[2], position: "CF", season, league,
  age: "27", birthCountry: "England", passportCountry: "England" };

for (const width of [1470, 390]) {
  test("Scouting distinguishes the two Ramos players at Tenerife at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 763 });
    await page.addInitScript(() => {
      localStorage.setItem("football-workspace-hub-v3", JSON.stringify({
        workspaceAccess: { scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] } },
      }));
      localStorage.setItem("football-scouting-v1", JSON.stringify({
        activeTab: "database", databaseFilters: { query: "Ramos", season: "2025/2026" },
      }));
    });
    await page.goto("/?workspace=scouting");
    await startScoutingDatabaseLoad(page);
    await waitForScoutingRows(page);
    const grid = page.locator("[data-scouting-record-grid] .scouting-record-card");
    // Same initial, surname, club, age, country and season, but different league IDs.
    for (const [name, file] of [["Natalia Ramos", "3719aa75519206d73d31"], ["Noelia Ramos", "7b747492b58371b31131"]]) {
      const player = grid.filter({ hasText: name });
      await player.scrollIntoViewIfNeeded();
      await expect(player.locator("fs-scouting-portrait img.is-loaded")).toHaveAttribute("src",
        "/assets/scouting/portraits/teams/" + file + ".webp");
    }
    await grid.filter({ hasText: "Noelia Ramos" }).locator(".scouting-record-name-button").click();
    const profile = page.locator(".scouting-profile-identity");
    await expect(profile.getByRole("link", { name: "Source: Liga F" })).toHaveAttribute("href",
      "https://ligaf.es/jugadora/n-ramos/327078");
    await expect(profile.locator("img.is-loaded")).toHaveAttribute("src", /teams\/7b747492b58371b31131\.webp$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

  test("Official Scouting portraits resolve locally on demand at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 763 });
    const assets = [];
    page.on("request", request => {
      if (request.url().includes("/portraits/teams/")) assets.push(new URL(request.url()).pathname);
    });
    await page.addInitScript(() => {
      localStorage.setItem("football-workspace-hub-v3", JSON.stringify({
        workspaceAccess: { scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] } },
      }));
      localStorage.setItem("football-scouting-v1", JSON.stringify({
        activeTab: "database", databaseFilters: { query: "Angel City", season: "2026" },
      }));
    });
    await page.goto("/?workspace=scouting");
    await startScoutingDatabaseLoad(page);
    await waitForScoutingRows(page);
    const grid = page.locator("[data-scouting-record-grid]");
    const photos = grid.locator("fs-scouting-portrait[data-lookup]");
    await expect(photos.locator("img.is-loaded").first()).toBeVisible();
    const seen = assets.filter(path => path.endsWith(".webp"));
    expect(seen.length).toBeLessThan(await photos.count());
    expect(assets.filter(path => path.endsWith(".json")).length).toBeLessThanOrEqual(3);
    await page.screenshot({ path: testInfo.outputPath("official-" + width + ".png") });
    const player = grid.locator(".scouting-record-card").filter({ hasText: "S. Gorden" });
    await player.locator(".scouting-record-name-button").click();
    const profile = page.locator(".scouting-profile-identity");
    await expect(profile.locator("img.is-loaded")).toHaveAttribute("src", /teams\/4432bb0b1ce9f3fad6bb\.webp$/);
    await expect(profile.getByRole("link", { name: "Source: NWSL" })).toHaveAttribute("href", "https://www.nwslsoccer.com/players/sarah-gorden");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

  test("Scouting finds portraits in the local season database at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 763 });
    await page.addInitScript(() => {
      localStorage.setItem("football-workspace-hub-v3", JSON.stringify({
        workspaceAccess: { scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] } },
      }));
      localStorage.setItem("football-scouting-v1", JSON.stringify({
        activeTab: "database", databaseFilters: { query: "Arsenal", season: "2025/2026" },
      }));
    });
    await page.goto("/?workspace=scouting");
    await startScoutingDatabaseLoad(page);
    await waitForScoutingRows(page);
    const grid = page.locator("[data-scouting-record-grid]");
    await expect(grid.locator("fs-scouting-portrait").first()).toBeAttached();
    const input = page.locator("[data-scouting-database-search-input]");
    await input.fill("Manchester City");
    const started = Date.now();
    await input.press("Enter");
    const portrait = grid.locator('fs-scouting-portrait[data-file^="Q48688219-"],fs-scouting-portrait[data-file^="Q17615791-"]').first();
    await expect(portrait).toBeAttached();
    const searchMs = Date.now() - started;
    await portrait.scrollIntoViewIfNeeded();
    await expect(portrait.locator("img.is-loaded")).toBeVisible();
    console.log("Scouting local search, " + width + "px: " + searchMs + "ms; with first visible portrait: " + (Date.now() - started) + "ms");
    expect(await grid.locator("fs-scouting-portrait").count()).toBeGreaterThan(1);
    await page.screenshot({ path: testInfo.outputPath("search-" + width + ".png") });
  });

  test("Scouting uses the same reviewed photo across saved, API and profile views at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 763 });
    const errors = [];
    const requests = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {
      if (/portraits\/|wikimedia\.org|scouting-import-data\.js/.test(r.url())) requests.push(r.url());
    });
    await page.addInitScript(({ id, snapshot }) => {
      localStorage.setItem("football-workspace-hub-v3", JSON.stringify({ activeWorkspaceId: "home",
        workspaceAccess: { scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] } } }));
      localStorage.setItem("football-scouting-v1", JSON.stringify({ activeTab: "shadow-xi", favoriteRecordIds: [id],
        comparisonLab: { playerIds: [id] }, playerSnapshots: { [id]: snapshot }, shadowXi: { slots: { cf: [id] } } }));
    }, { id, snapshot });
    await page.route("**/api/scouting**", route => {
      const action = new URL(route.request().url()).searchParams.get("action");
      const common = { ok: true, enabled: true, source: "api" };
      const options = { leagues: [league], seasons: [season], teams: ["Arsenal"], positions: ["CF"] };
      if (action === "status") return route.fulfill({ json: { ...common, dataset: { available: true, ready: true, readMode: "versioned" } } });
      if (action === "options") return route.fulfill({ json: { ...common, options } });
      if (action === "profile") return route.fulfill({ json: { ...common, record: row, seasons: [row] } });
      return route.fulfill({ json: { ...common, options, metrics: [], records: [row],
        page: { offset: 0, limit: 20, returned: 1, total: 1, hasMore: false } } });
    });
    await page.goto("/?workspace=scouting");
    await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
    const photo = async (selector, name) => {
      const avatar = page.locator(selector + " fs-scouting-portrait").first();
      await expect(avatar).toBeInViewport();
      await expect(avatar.locator("img.is-loaded")).toBeVisible();
      await expect(avatar.locator("img")).toHaveAttribute("src", /\/assets\/scouting\/portraits\/Q27450000-/);
      expect(await avatar.locator("img").evaluate(img => img.naturalWidth)).toBe(120);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: testInfo.outputPath(name + "-" + width + ".png") });
    };
    await photo(".scouting-shadow-tile-label", "shadow");
    await page.locator('.scouting-tab[data-scouting-tab="lists"]').click();
    await photo(".scouting-list-identity", "lists");
    await page.locator('.scouting-tab[data-scouting-tab="comparison"]').click();
    await photo(".scouting-comparison-selected-player", "compare");
    await openScoutingDatabaseTab(page);
    await startScoutingDatabaseLoad(page);
    await waitForScoutingRows(page);
    await photo(".scouting-record-card", "database");
    const started = Date.now();
    await page.locator(".scouting-record-name-button").first().click();
    await expect(page.locator(".scouting-portrait-credit")).toContainText("James Boyes");
    await expect(page.locator("[data-scouting-profile-modal]:not([aria-busy=true])")).toBeVisible();
    console.log("Scouting local profile and credit, " + width + "px: " + (Date.now() - started) + "ms");
    await photo(".scouting-profile-identity", "profile");
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every(url => url.includes("/assets/scouting/portraits/Q27450000-"))).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("Scouting leaves off-screen images idle and keeps initials after a missing file", async ({ page }) => {
  let requests = 0;
  await page.route("**/assets/scouting/portraits/**", route => {
    requests++;
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("/?workspace=scouting");
  await page.waitForSelector(".scouting-tab");
  await page.evaluate(async record => {
    const { scoutingPortrait, renderScoutingPortrait } = await import("/src/modules/scouting/scouting-portraits.mjs");
    const root = document.createElement("div");
    root.id = "portrait-test";
    root.style.cssText = "position:fixed;top:200vh;left:0;width:50px;height:50px";
    root.innerHTML = renderScoutingPortrait(scoutingPortrait(record), "AR", String);
    document.body.append(root);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, row);
  const target = page.locator("#portrait-test");
  await expect(target.locator("img")).toHaveCount(0);
  expect(requests).toBe(0);
  await target.evaluate(node => { node.style.top = "10px"; });
  await expect.poll(() => requests).toBe(1);
  await expect(target.locator("img")).toHaveCount(0);
  await expect(target.getByText("AR")).toBeVisible();
});
