import { test, expect } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

async function setup(page, firstStatus = 200) {
  const server = await installSetPiecesCentralFixture(page);
  const calls = { profile: 0, team: 0, roster: 0 };
  const batches = [];
  await page.route("**/api/admin-users**", async route => {
    if (new URL(route.request().url()).searchParams.has("me")) {
      calls.profile++;
      if (calls.profile === 1 && firstStatus !== 200) return route.fulfill({ status: firstStatus, json: { ok: false } });
    } else calls.roster++;
    return route.fallback();
  });
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() === "GET") {
      const keys = new URL(route.request().url()).searchParams.get("keys")?.split(",") || [];
      batches.push(keys);
      if (keys.includes("football-session-planner-v3")) calls.team++;
    }
    return route.fallback();
  });
  const settled = async (roster = 1) => {
    await expect.poll(() => calls.roster, { timeout: 30000 }).toBe(roster);
    await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated() &&
      !window.footballScienceCentralState.getStatus().hydrating && window.__footballScienceAppReady);
  };
  return { calls, batches, server, settled };
}

async function initialDuringTeamRead(page, server, teamId = "") {
  await page.route("**/api/app-state**", async route => {
    await page.waitForFunction(() => Boolean(window.__qaSetPiecesAuth));
    if (teamId) server.actor.user_metadata.teamId = teamId;
    await page.evaluate(async teamId => {
      const session = structuredClone(window.__qaSetPiecesSession);
      if (teamId) session.user.user_metadata.teamId = teamId;
      await window.__qaSetPiecesAuth("INITIAL_SESSION", session);
      await new Promise(resolve => setTimeout(resolve, 0));
    }, teamId);
    await route.fallback();
  }, { times: 1 });
}

for (const phase of ["restore", "initial-during-team-read"]) {
  test("verified startup uses one profile and one team hydration · " + phase, async ({ page }) => {
    const { calls, batches, server, settled } = await setup(page);
    if (phase === "initial-during-team-read") await initialDuringTeamRead(page, server);
    await page.goto("/?workspace=home");
    await settled();
    expect(calls).toEqual({ profile: 1, team: 1, roster: 1 });
    expect(new Set(batches.flat()).size).toBe(batches.flat().length);
    // New Home sessions may record a read receipt in the fixture.
    expect(server.writes.filter(write => write.key !== "football-dashboard-news-seen-v1")).toEqual([]);
  });
}

test("an INITIAL_SESSION with changed team metadata requires a fresh profile", async ({ page }) => {
  const { calls, settled, server } = await setup(page);
  await initialDuringTeamRead(page, server, "qa-other-team");
  await page.goto("/?workspace=home");
  await settled();
  expect(calls.profile).toBe(2);
  expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser().teamId)).toBe("qa-other-team");
});

test("a failed first profile read is retried before team hydration", async ({ page }) => {
  const { calls, settled } = await setup(page, 503);
  await page.goto("/?workspace=home");
  await settled();
  expect(calls).toEqual({ profile: 2, team: 1, roster: 1 });
});

test("a later sign-in and a changed token each reverify and refresh team data", async ({ page }) => {
  const { calls, settled } = await setup(page);
  await page.goto("/?workspace=home");
  await settled();
  for (const [index, event] of ["SIGNED_IN", "TOKEN_REFRESHED"].entries()) {
    await page.evaluate(event => {
      const session = structuredClone(window.__qaSetPiecesSession);
      if (event === "TOKEN_REFRESHED") session.access_token += "-new";
      window.__qaSetPiecesSession = session;
      return window.__qaSetPiecesAuth(event, session);
    }, event);
    const expected = index + 2;
    await settled(expected);
    expect(calls).toEqual({ profile: expected, team: expected, roster: expected });
  }
});
