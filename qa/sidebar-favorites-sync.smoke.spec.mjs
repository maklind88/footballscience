import { expect, test } from "@playwright/test";
import { platformDefaultTeamId } from "../src/core/app-runtime-constants.mjs";
import { installSetPiecesCentralFixture, qaCoach } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

const pinKey = `fs_sidebar_v1_${platformDefaultTeamId}`;
const pin = '[data-sidebar-pin="scouting"]';
const rail = '#workspaceList > button[data-open-workspace]';
const syncStatus = '.sidebar-group-heading [role="status"]';

async function installDevice(page, account, token) {
  await page.route("https://**/*", route => route.abort());
  await page.route("**/api/**", route => route.fulfill({ json: { ok: true } }));
  const fixture = await installSetPiecesCentralFixture(page, { viewport: { width: 1418, height: 754 } });
  fixture.actor.user_metadata.teamId = platformDefaultTeamId;
  await page.route("**/api/admin-users?me=1", route => route.fulfill({
    json: { ok: true, user: fixture.actor, canPreviewWorkspaces: true },
  }));
  // Each session is independent and remains stale. Only the account read can see another device's edits.
  await page.exposeFunction("readSidebarAccount", jwt => {
    if (jwt !== token) return { data: { user: null }, error: { message: "Invalid token" } };
    account.reads.add(token);
    return { data: { user: account.user }, error: null };
  });
  await page.route("**/npm/@supabase/supabase-js@2/**", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      const session = ${JSON.stringify({ access_token: token, user: fixture.actor })};
      window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({ data: { session }, error: null }),
        refreshSession: async () => ({ data: { session }, error: null }),
        getUser: window.readSidebarAccount,
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      } }) };`,
  }));
  await page.route("https://qa.supabase.co/auth/v1/user", route => {
    const request = route.request();
    if (request.method() !== "PUT" || request.headers().authorization !== `Bearer ${token}`) {
      return route.fulfill({ status: 403, json: {} });
    }
    if (account.unavailable) return route.fulfill({ status: 503, json: {} });
    const body = request.postDataJSON();
    account.writes.push({ token, body });
    Object.assign(account.user.user_metadata, body.data);
    return route.fulfill({ json: account.user });
  });
  return fixture;
}

async function openSidebar(page) {
  await page.goto("/?workspace=schedule", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated()
    && document.body.dataset.activeWorkspace === "schedule");
  await expect(page.locator(rail).first()).toBeVisible();
  await expect(page.locator(".platform-nav-more-trigger")).toBeVisible();
}

async function expectPinnedScouting(page) {
  await expect.poll(() => page.locator(rail).evaluateAll(items =>
    items.slice(0, 3).map(item => item.dataset.openWorkspace)
  )).toEqual(["home", "player-profiles", "scouting"]);
}

test("Sidebar pins follow the same account across devices, including clearing the last favorite", async ({ page, browser, baseURL }) => {
  test.slow(); // Three complete application starts in two isolated storage contexts.
  const user = structuredClone(qaCoach);
  user.user_metadata.teamId = platformDefaultTeamId;
  const account = { user, reads: new Set(), writes: [] };
  const second = await browser.newContext({ baseURL, serviceWorkers: "block" });
  try {
    const firstServer = await installDevice(page, account, "qa-device-one");
    await openSidebar(page);
    await expect.poll(() => account.reads.has("qa-device-one")).toBe(true);
    expect(account.writes).toEqual([]);
    await page.locator(".platform-nav-more-trigger").click();
    await page.locator(pin).click();
    await expectPinnedScouting(page);
    await expect.poll(() => account.writes).toEqual([
      { token: "qa-device-one", body: { data: { [pinKey]: ["scouting"] } } },
    ]);
    await expect(page.locator(syncStatus)).toHaveText("1 / 3 pinned");
    await expect(page.locator(pin)).toBeFocused();

    const other = await second.newPage();
    const secondServer = await installDevice(other, account, "qa-device-two");
    await openSidebar(other);
    await expectPinnedScouting(other);
    expect(account.reads.has("qa-device-two")).toBe(true);
    await other.locator(".platform-nav-more-trigger").click();
    await expect(other.locator(pin)).toHaveAttribute("aria-pressed", "true");
    await other.locator(pin).click();
    await expect.poll(() => account.writes[1]).toEqual({ token: "qa-device-two", body: { data: { [pinKey]: [] } } });
    await expect(other.locator(syncStatus)).toHaveText("0 / 3 pinned");

    account.reads.delete("qa-device-one");
    // Return to the first device with the star focused before refreshing it.
    if (!await page.locator(pin).isVisible()) await page.locator(".platform-nav-more-trigger").click();
    await page.locator(pin).focus();
    await expect(page.locator(pin)).toBeFocused();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.locator(pin)).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(pin)).toBeFocused();
    await expect(page.locator(syncStatus)).toHaveText("0 / 3 pinned");
    await openSidebar(page);
    await expect.poll(() => account.reads.has("qa-device-one")).toBe(true);
    await expect(page.locator(pin)).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator('#workspaceList > [data-open-workspace="scouting"]')).toHaveCount(0);
    expect(account.writes).toHaveLength(2);
    expect([...firstServer.writes, ...secondServer.writes].filter(write => write.key === "football-workspace-hub-v3")).toEqual([]);
  } finally {
    await second.close();
  }
});

test("A legacy favorite survives an unavailable account save and syncs on reconnect", async ({ page }) => {
  const user = structuredClone(qaCoach);
  const account = { user, reads: new Set(), writes: [], unavailable: true };
  await installDevice(page, account, "qa-migrating");
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify(["scouting"])),
    "football-sidebar-pins-v1:" + JSON.stringify([user.id, platformDefaultTeamId]));
  await openSidebar(page);
  await page.locator(".platform-nav-more-trigger").click();
  await expect(page.locator(syncStatus)).toHaveText("Sync pending · 1 / 3 pinned");
  await expect(page.locator(pin)).toHaveAttribute("aria-pressed", "true");
  expect(account.writes).toEqual([]);
  account.unavailable = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(syncStatus)).toHaveText("1 / 3 pinned");
  expect(account.writes).toEqual([{ token: "qa-migrating", body: { data: { [pinKey]: ["scouting"] } } }]);
});
