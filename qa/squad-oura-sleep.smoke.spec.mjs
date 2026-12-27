import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/qa-squad-oura", route => route.fulfill({
    contentType: "text/html",
    body: '<main data-workspace-view="player-profiles" class="is-active"><section hidden><div data-squad-wellness-body></div></section></main>',
  }));
  await page.goto("/qa-squad-oura");
  await page.evaluate(async () => {
    const { createSquadPlayerWellnessMount } = await import("/src/modules/squad/squad-player-wellness.mjs");
    const teamId = "12345678-1111-4111-8111-123456781234";
    const organizationId = "qa-org";
    const actor = { id: "12345678-2222-4222-8222-123456781234", status: "active", role: "performance" };
    const section = document.querySelector("section");
    const state = window.qa = {
      actor, calls: [], done: 0, now: "2026-12-27T01:00:00Z",
      sleep: { playerId: "qa-pilot", date: "2026-12-26", minutes: 457 },
    };
    const mount = createSquadPlayerWellnessMount({
      getCurrentUser: () => actor, getTeamId: () => "team-north-carolina-courage",
      getAccessToken: () => "mock", now: () => new Date(state.now),
      async fetchImpl(url, options) {
        if (url === "/api/platform-identity") return Response.json({
          ok: true, schema: "footballscience-platform-identity-scope-v1", actor,
          scope: {
            teams: [{ id: teamId, slug: "north-carolina-courage", status: "active", organizationId }],
            memberships: [{ role: "medical", status: "active", scope: "team", teamId, organizationId }],
            organizations: [{ id: organizationId, status: "active" }],
          },
        });
        if (url.startsWith("/api/performance-load-plan?")) return Response.json({
          ok: true, week: new URL(url, location.href).searchParams.get("week"),
          players: [], activities: [], wellness: [], rpe: [], linkedPlayerIds: [], reports: [],
        });
        const { headers, cache, method } = options;
        state.calls.push({ url, cache, method, player: headers["X-FS-Player-Id"], auth: headers.Authorization });
        const data = { ok: true, sleep: state.sleep };
        if (state.hold) await new Promise(resolve => { state.release = resolve; });
        state.done++;
        if (state.fail) throw new Error("Network unavailable");
        return { ok: !state.status, headers: new Headers({ "Content-Type": "application/json" }), json: async () => data };
      },
    });
    state.open = (id = "qa-pilot") => mount(section, id);
    state.hide = hidden => {
      Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    };
  });
});

test("Squad Medical displays a separate current sleep duration for each permitted role only", async ({ page }) => {
  const host = page.locator("[data-squad-wellness-body]");
  for (const role of ["medical", "performance", "admin"]) {
    await page.evaluate(role => { window.qa.actor.role = role; window.qa.open(); }, role);
    await expect(host).toContainText("Oura sleep · 7h 37m · 26 Dec 2026");
    await expect(host).toContainText(role === "medical" ? "No body reports" : "No Player App check-in");
  }
  for (const role of ["club-admin", "team-admin", "coach"]) {
    await page.evaluate(role => { window.qa.actor.role = role; window.qa.open(); }, role);
    if (role !== "coach") await expect(host).toContainText("No Player App check-in");
    await expect(host).not.toContainText("Oura");
  }
  expect(await page.evaluate(() => window.qa.calls)).toEqual(Array(3).fill({
    url: "/api/player-app?operation=oura-staff", cache: "no-store", method: "GET", player: "qa-pilot", auth: "Bearer mock",
  }));
});

test("Absent, denied, malformed or nonmatching results leave existing check-ins alone", async ({ page }) => {
  const changes = [null, { status: 403 }, { date: "2026-12-25" }, { playerId: "other" }, { minutes: 0 }, { minutes: 1441 }];
  for (const [i, change] of changes.entries()) {
    await page.evaluate(change => {
      const { qa } = window;
      qa.status = change?.status;
      qa.sleep = change && { minutes: 457, playerId: "qa-pilot", date: "2026-12-26", ...change };
      qa.open();
    }, change);
    await page.waitForFunction(i => window.qa.done === i + 1, i);
    await expect(page.locator("[data-squad-wellness-body]")).toHaveText("No Player App check-in this week.");
  }
});

test("A late response cannot follow the user to another profile and sign-out clears the reading", async ({ page }) => {
  const host = page.locator("[data-squad-wellness-body]");
  await page.evaluate(() => { window.qa.hold = true; window.qa.open(); });
  await page.waitForFunction(() => !!window.qa.release);
  await page.evaluate(() => { window.qa.hold = false; window.qa.open("other"); window.qa.release(); });
  await page.waitForFunction(() => window.qa.done === 2);
  await expect(host).toHaveText("No Player App check-in this week.");
  await page.evaluate(() => window.qa.open());
  await expect(host).toContainText("Oura sleep");
  await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
  await expect(host).toBeEmpty();
  await expect(host).toBeHidden();
});

test("Changing role while the grant is being checked never discloses the reading", async ({ page }) => {
  await page.evaluate(() => { window.qa.hold = true; window.qa.open(); });
  await page.waitForFunction(() => !!window.qa.release);
  await page.evaluate(() => { window.qa.actor.role = "coach"; window.qa.release(); });
  await page.waitForFunction(() => window.qa.done === 1);
  await expect(page.locator("[data-squad-wellness-body]")).not.toContainText("Oura");
});

test("A previously granted reading disappears on club-day rollover", async ({ page }) => {
  const host = page.locator("[data-squad-wellness-body]");
  await page.evaluate(() => window.qa.open());
  await expect(host).toContainText("Oura sleep");
  await page.evaluate(() => {
    window.qa.now = "2026-12-27T05:00:00Z";
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(host).toHaveText("No Player App check-in this week.");
});

async function openTimedReading(page) {
  await page.clock.install({ time: new Date("2026-12-27T00:59:00Z") });
  await page.clock.pauseAt(new Date("2026-12-27T01:00:00Z"));
  await page.evaluate(() => window.qa.open());
  const host = page.locator("[data-squad-wellness-body]");
  await expect(host).toContainText("Oura sleep · 7h 37m");
  return host;
}

test("Visible readings revalidate once per minute and stop after consent is withdrawn", async ({ page }) => {
  const host = await openTimedReading(page);
  await page.evaluate(() => { window.qa.sleep.minutes = 481; });
  await page.clock.fastForward(59999);
  expect(await page.evaluate(() => window.qa.calls.length)).toBe(1);
  await page.clock.fastForward(1);
  await expect(host).toContainText("Oura sleep · 8h 1m");
  await page.evaluate(() => { window.qa.sleep = null; });
  await page.clock.fastForward(60000);
  await expect(host).toHaveText("No Player App check-in this week.");
  await page.clock.fastForward(180000);
  expect(await page.evaluate(() => window.qa.calls.length)).toBe(3);
});

test("A reading shown just before club midnight expires without an extra request", async ({ page }) => {
  await page.evaluate(() => { window.qa.now = "2026-12-27T04:59:40Z"; });
  const host = await openTimedReading(page);
  await page.clock.fastForward(19999);
  await expect(host).toContainText("Oura sleep");
  await page.evaluate(() => { window.qa.now = "2026-12-27T05:00:00Z"; });
  await page.clock.fastForward(1);
  await expect(host).toHaveText("No Player App check-in this week.");
  await page.clock.fastForward(60000);
  expect(await page.evaluate(() => window.qa.calls.length)).toBe(1);
});

test("A hidden tab discards sleep, makes no requests and checks consent before redisplay", async ({ page }) => {
  const host = await openTimedReading(page);
  await page.evaluate(() => window.qa.hide(true));
  await expect(host).toHaveText("No Player App check-in this week.");
  await page.clock.fastForward(180000);
  expect(await page.evaluate(() => window.qa.calls.length)).toBe(1);
  await page.evaluate(() => { window.qa.hold = true; window.qa.hide(false); });
  expect(await page.evaluate(() => window.qa.calls.length)).toBe(2);
  await expect(host).toHaveText("No Player App check-in this week.");
  await page.evaluate(() => {
    const { qa } = window;
    qa.hide(true);
    qa.sleep = null;
    qa.hold = false;
    qa.hide(false);
  });
  await page.evaluate(() => window.qa.release());
  await expect(host).toHaveText("No Player App check-in this week.");
  expect(await page.evaluate(() => window.qa.done)).toBe(3);
});

test("Failed revalidation clears only the device reading and unmount cancels polling", async ({ page }) => {
  const host = await openTimedReading(page);
  await page.evaluate(() => { window.qa.fail = true; });
  await page.clock.fastForward(60000);
  await expect(host).toHaveText("No Player App check-in this week.");
  await page.evaluate(() => { window.qa.fail = false; window.qa.open(); });
  await expect(host).toContainText("Oura sleep");
  await page.evaluate(() => document.querySelector("main").hidden = true);
  await expect(host).toBeEmpty();
  await page.clock.fastForward(180000);
  expect(await page.evaluate(() => window.qa.calls.length)).toBe(3);
});
