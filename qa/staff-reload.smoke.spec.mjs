import { expect, test } from "@playwright/test";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";
import { installSetPiecesCentralFixture, qaCoach } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block", viewport: { width: 1384, height: 825 } });
const day = "2026-12-01";
const next = "2026-12-02";
const hub = "football-workspace-hub-v3";
const schedule = "football-schedule-v1";
const ready = page => page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
const active = (page, id) => expect(page.locator("body")).toHaveAttribute("data-active-workspace", id);
const workspace = (page, id) => page.locator('#workspaceList [data-open-workspace="' + id + '"]').first().click();
const view = page => page.getByRole("combobox", { name: "Schedule view" });

async function isolate(page, baseURL) {
  const origin = new URL(baseURL).origin;
  await page.routeWebSocket("**/*", socket => socket.close());
  await page.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    return req.method() === "GET" && url.origin === origin && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  await page.clock.setFixedTime(new Date(day + "T16:00:00Z"));
}
test.beforeEach(async ({ page, baseURL }) => isolate(page, baseURL));

test("Week survives a reload in its own Staff tab while a second tab opens another module", async ({ page, context, baseURL }) => {
  const data = { [schedule]: JSON.stringify({ selectedDate: day, events: [] }) };
  const server = await useSessionsCentralFixture(page, {}, data);
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await ready(page);
  await workspace(page, "schedule");
  await view(page).selectOption("week");
  await expect(page.locator("#scheduleWeek")).toBeVisible();
  const other = await context.newPage();
  await isolate(other, baseURL);
  await useSessionsCentralFixture(other, {}, data);
  await other.goto("/?workspace=schedule", { waitUntil: "domcontentloaded" });
  await ready(other);
  await expect(view(other)).toHaveValue("month");
  await workspace(other, "periodization");
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page);
  await active(page, "schedule");
  await active(other, "periodization");
  await expect(view(page)).toHaveValue("week");
  await expect(page.locator("#scheduleWeek")).toBeVisible();
  await page.goBack();
  await active(page, "home");
  await page.goForward();
  await active(page, "schedule");
  expect(server.writes).toEqual([]);
});

test("Sessions reload restores only the chosen date and existing block without making an edit", async ({ page }) => {
  const blocks = ["one", "two"].map(id => ({ id, title: "Exercise " + id, label: "Block " + id, minutes: 10 }));
  const server = await useSessionsCentralFixture(page, {
    [day]: { date: day, id: "first", blocks: [] },
    [next]: { date: next, id: "second", blocks, selectedBlockId: "one" },
  });
  await page.goto("/?workspace=session-planner", { waitUntil: "domcontentloaded" });
  await ready(page);
  await page.locator('[data-session-date="' + next + '"]').click();
  const target = page.locator('[data-session-block-id="two"]');
  await target.click();
  await expect(target).toHaveClass(/is-active/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page);
  await expect(page.locator("[data-session-selected-date]")).toHaveAttribute("data-session-selected-date", next);
  await expect(target).toHaveClass(/is-active/);
  expect(server.writes).toEqual([]);
  expect(server.state.sessions[next].selectedBlockId).toBe("one");
  const goalkeeper = page.locator('[data-session-training-mode="gk"]');
  await goalkeeper.click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page);
  await expect(goalkeeper).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-session-selected-date]")).toHaveAttribute("data-session-selected-date", next);
  expect(server.writes).toEqual([]);
});

test("an automatic build refresh keeps Week but changing the Staff account does not", async ({ page }) => {
  const server = await installSetPiecesCentralFixture(page);
  await page.goto("/?workspace=schedule", { waitUntil: "domcontentloaded" });
  await ready(page);
  await view(page).selectOption("week");
  const build = "a".repeat(40);
  await Promise.all([
    page.waitForURL(url => url.searchParams.get("_build") === build, { waitUntil: "domcontentloaded" }),
    page.evaluate(build => {
      const url = new URL(location.href);
      url.searchParams.set("_build", build);
      dispatchEvent(new CustomEvent("footballscience:before-build-update", { detail: { build } }));
      location.replace(url);
    }, build),
  ]);
  await ready(page);
  await expect(view(page)).toHaveValue("week");
  server.actor.id = "another-staff-member";
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page);
  await active(page, "schedule");
  await expect(view(page)).toHaveValue("month");
  expect(server.writes).toEqual([]);
});

test("a blocked tab bookmark preserves the URL and a new direct link wins", async ({ page }) => {
  await installSetPiecesCentralFixture(page);
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key === "football-staff-reload-position-v1") throw new DOMException("Full", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  await page.goto("/?workspace=schedule", { waitUntil: "domcontentloaded" });
  await ready(page);
  await workspace(page, "periodization");
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page);
  await active(page, "periodization");
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await ready(page);
  await active(page, "home");
});

test("a refused history write cannot send a reload back to the old workspace", async ({ page }) => {
  await installSetPiecesCentralFixture(page);
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await ready(page);
  await page.evaluate(() => {
    history.pushState = history.replaceState = () => { throw new DOMException("QA limit", "SecurityError"); };
  });
  await workspace(page, "schedule");
  await active(page, "schedule");
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page);
  await active(page, "schedule");
  await expect(page).toHaveURL(/workspace=schedule/);
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await ready(page);
  await active(page, "home");
});

for (const destination of ["academy", "schedule"]) {
  test("late Academy grant respects latest selection of " + destination, async ({ page }) => {
    const gate = Promise.withResolvers();
    const server = await installSetPiecesCentralFixture(page);
    server.actor.app_metadata.teamId = "423faaf2-9a7a-4892-a851-b37516d24387";
    const access = { academy: { version: 1, users: { [qaCoach.id]: "view" } } };
    await page.route("**/api/app-state**", async route => {
      const keys = new URL(route.request().url()).searchParams.get("keys")?.split(",") || [];
      if (!keys.includes(hub)) return route.fallback();
      await gate.promise;
      return route.fulfill({ json: { ok: true, entries: { [hub]: JSON.stringify({ workspaceAccess: access }) },
        metadata: { [hub]: { revision: 7 } }, absentKeys: keys.filter(key => key !== hub) } });
    });
    try {
      await page.goto("/?workspace=academy", { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__footballScienceAppReady);
      await expect(page).toHaveURL(/workspace=academy/);
      await expect(page.locator('[data-workspace-view="academy"]')).not.toHaveClass(/is-active/);
      if (destination === "schedule") await workspace(page, "schedule");
    } finally { gate.resolve(); }
    await ready(page);
    await expect(page.locator('#workspaceList [data-open-workspace="academy"]')).toBeVisible();
    await active(page, destination);
    expect(new URL(page.url()).searchParams.get("workspace")).toBe(destination);
  });
}
