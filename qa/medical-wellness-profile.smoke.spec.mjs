import { test, expect } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const actor = "00000000-0000-4000-8000-000000000003";
const teamId = "00000000-0000-4000-8000-000000000301";
const organizationId = "00000000-0000-4000-8000-000000000101";
const playerId = "qa-wellness-player";
const day = "2026-12-16";
const knee = { id: "00000000-0000-4000-8000-000000000021", region: "left-knee", view: "front",
  type: "soreness", intensity: 5, status: "ongoing", development: "worse", impact: "noticeable",
  point: { view: "front", x: .64, y: .68 }, note: "More noticeable after the last sprint." };
const calf = { id: "00000000-0000-4000-8000-000000000022", region: "right-calf", view: "back",
  type: "tightness", intensity: 2, status: "new", triggers: ["sprinting"] };
function entry(date, sensations) {
  return { date, bodyReport: { version: 1, mapVersion: "athlete-v1", mode: sensations.length ? "reported" : "none", sensations } };
}
const reports = [entry(day, [knee, calf]), entry("2026-12-15", []), entry("2026-12-13", [calf]),
  entry("2026-12-10", [{ ...knee, intensity: 0, note: "", status: "resolved", development: "better" }])];

async function openProfile(page, entries = reports, startInRoster = false, role = "medical") {
  const writes = [];
  await enableSelectablePlatformTheme(page);
  await page.route("**/api/medical?*wellness-body-inbox*", route => {
    const queue = [{ date: "2026-12-13", playerId, playerName: "Alex Morganfield", state: writes.length ? "follow-up" : "new",
      ...(writes.length ? { due: "2026-12-19" } : {}) }];
    return route.fulfill({ json: { ok: true, today: "2026-12-17", entries: [],
      queue: new URL(route.request().url()).searchParams.get("queue") === "1" ? queue : undefined } });
  });
  await page.route("**/api/platform-identity", route => route.fulfill({ json: {
    ok: true, schema: "footballscience-platform-identity-scope-v1",
    actor: { id: actor, role, status: "active", profile: { primaryTeamId: teamId } },
    scope: {
      organizations: [{ id: organizationId, status: "active" }],
      teams: [{ id: teamId, slug: "north-carolina-courage", organizationId, status: "active" }],
      memberships: [{ role, status: "active", scope: "team", organizationId, teamId }],
    },
  } }));
  await page.route("**/api/performance-load-plan?*wellness-body-reports*", route => route.fulfill({ json: {
    ok: true, reports: entries, reviewAlerts: [{ id: knee.id, date: day, reasons: ["increasing"] }],
    activityContext: [{ date: day, title: "Team training", type: "training", source: "recorded-rpe" }],
  } }));
  await page.route("**/api/medical?*wellness-body-review*", route => {
    const request = route.request();
    if (request.method() === "POST") writes.push({
      query: Object.fromEntries(new URL(request.url()).searchParams), body: request.postDataJSON(),
    });
    return route.fulfill({ json: { ok: true, planOptions: [], caseOptions: [],
      review: request.method() === "GET" ? null : { status: "follow-up", revision: 1, updatedAt: "2026-12-17T14:00:00Z", followUpOn: "2026-12-19" },
    } });
  });
  await page.addInitScript(id => {
    const players = [{ id, name: "Alex Morganfield", position: "Midfielder", number: 8, status: "available", countsInSquad: true }];
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "qa-wellness", selectedPlayerId: id, players, removedPlayerIds: [],
    }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      rosterVersion: "qa-wellness", selectedPlayerId: id, players, records: [], injuryPlans: [],
    }));
  }, playerId);
  await page.goto("/?workspace=medical-team");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector("#loginScreen")?.hidden);
  await page.evaluate(({ id, role }) => {
    document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click();
    const store = window.platformAuthStore;
    const staff = { ...store.getCurrentUser(), id, role, status: "active" };
    window.platformAuthStore = { ...store, getAccessToken: async () => "wellness.fixture" };
    store.writeUsers([staff, ...store.getUsers().filter(user => user.id !== id)]);
    store.setCurrentUser(id);
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "medical-team" } }));
  }, { id: actor, role });
  if (startInRoster) return { writes };
  await page.locator(`[data-medical-select-player="${playerId}"] .medical-roster-player-cell`).first().click();
  await page.locator('[data-medical-modal-tab="profile"]').click();
  const host = page.locator(".medical-wellness-profile");
  await expect(host).toHaveAccessibleName("Body reports");
  await expect(host.locator(".medical-wellness-body")).toBeVisible();
  await expect(host.getByRole("heading", { name: "Body reports" })).toHaveCount(0);
  return { host, writes };
}

for (const width of [1418, 820, 390]) {
  test("Inbox reader can view a reviewed report without clinical controls at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    let permitted = true;
    const methods = [];
    await page.route("**/api/medical?view=wellness-body-reader*", route => {
      methods.push(route.request().method());
      const query = new URL(route.request().url()).searchParams;
      expect(query.get("teamId")).toBe(teamId);
      if (!permitted) return route.fulfill({ status: 403, json: { ok: false } });
      if (!query.has("player")) return route.fulfill({ json: {
        ok: true, today: day, queue: [{ date: day, playerId, playerName: "Alex Morganfield", state: "reviewed" }],
      } });
      expect([query.get("player"), query.get("date")]).toEqual([playerId, day]);
      return route.fulfill({ json: { ok: true, playerId, reports: [reports[0]] } });
    });
    const { writes } = await openProfile(page, reports, true, "admin");
    await page.locator('[data-medical-ops-tab="signals"]').click();
    const host = page.locator('[data-medical-wellness-team="inbox"]');
    const row = host.locator(".medical-inbox-entry");
    await expect(row).toContainText("Reviewed");
    await row.click();
    await expect(host.locator(".medical-wellness-note")).toContainText(knee.note);
    await expect.poll(() => host.locator(".medical-day-athlete").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(host.locator(".medical-wellness-review, .medical-wellness-policy, form, textarea")).toHaveCount(0);
    await expect(page.locator(".medical-modal-card")).toHaveCount(0);
    expect(await host.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await host.getByRole("button", { name: "Back to reports" }).click();
    await expect(row).toBeVisible();
    permitted = false;
    await row.click();
    await expect(host).toBeHidden();
    await expect(host).toBeEmpty();
    expect(methods).toEqual(["GET", "GET", "GET", "GET"]);
    expect(writes).toEqual([]);
  });
}

async function fits(page) {
  const panel = page.locator("#medicalModalPanel");
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await panel.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(page.viewportSize().width + 1);
}

for (const width of [1418, 820, 390, 320]) {
  test(`Medical body reports keep dates, map and history together at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 763 });
    const { host, writes } = await openProfile(page);
    const image = host.locator(".medical-day-athlete");
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    const map = await image.boundingBox();
    const info = await host.locator(".medical-wellness-record").boundingBox();
    expect(map.width).toBeGreaterThanOrEqual(width < 700 ? 200 : 220);
    if (width >= 800) expect(map.x + map.width).toBeLessThan(info.x);
    else expect(map.y + map.height).toBeLessThan(info.y);
    await fits(page);
    await page.screenshot({ path: testInfo.outputPath(`reports-${width}.png`) });
    await expect(host.locator(".medical-day-markers button")).toHaveAttribute("style", /left: 64%/);
    await expect(host.locator(".medical-day-markers button")).toBeVisible();
    await expect(host.locator(".medical-day-caption")).toBeInViewport({ ratio: 1 });
    if (width < 700) await expect(host.locator(".medical-wellness-mobile-date")).toHaveText("16 Dec 2026");
    await host.getByRole("button", { name: /Right calf.*Tightness/ }).click();
    await expect(image).toHaveAttribute("src", /athlete-back.png/);
    await host.getByRole("button", { name: "Open report for 15 Dec 2026" }).click();
    await expect(host.locator(".medical-day-markers button")).toHaveCount(0);
    await expect(host.locator(".medical-wellness-selected")).toContainText("No symptoms reported");
    await host.getByRole("button", { name: "All areas" }).click();
    await expect(host.getByRole("button", { name: "Left knee, 2 reports" })).toBeVisible();
    await fits(page);
    await host.getByRole("button", { name: "Open report for 13 Dec 2026" }).click();
    await expect(image).toHaveAttribute("src", /athlete-back.png/);
    await host.getByRole("button", { name: "Filters", exact: true }).click();
    await host.getByLabel("Body region").selectOption("left-knee");
    await expect(host.locator(".medical-wellness-history-row")).toHaveCount(2);
    await expect(host.locator(".medical-wellness-history-row").last()).toContainText("0 / 10");
    await fits(page);
    await host.getByRole("button", { name: /Showing 1 of 2 symptoms/ }).click();
    await expect(host.locator(".medical-wellness-sensation")).toHaveCount(2);
    await expect(host.locator(".medical-wellness-history-row")).toHaveCount(4);
    await host.getByRole("button", { name: "Filters", exact: true }).click();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");
    await fits(page);
    await page.screenshot({ path: testInfo.outputPath(`reports-${width}-dark.png`) });
    expect(writes).toEqual([]);
  });
}

test("Medical follow-up keeps a draft tied to its report across filters and history", async ({ page }) => {
  const { host, writes } = await openProfile(page);
  const review = host.locator(".medical-wellness-review");
  await review.locator("summary").click();
  await review.getByLabel("Staff note").fill("Private test note");
  await review.getByLabel("Medical action").selectOption("follow-up");
  await review.getByLabel("Follow-up date").fill("2026-12-19");
  await host.getByRole("button", { name: "Open report for 13 Dec 2026" }).click();
  await review.locator("summary").click();
  await expect(review.getByLabel("Staff note")).toHaveValue("");
  await host.getByRole("button", { name: "Filters", exact: true }).click();
  await host.getByLabel("Body region").selectOption("left-knee");
  await expect(review.getByLabel("Staff note")).toHaveValue("Private test note");
  await review.getByRole("button", { name: "Save Medical review" }).click();
  await expect(review).toContainText("Medical review saved.");
  expect(writes).toEqual([{ query: { view: "wellness-body-review", teamId, player: playerId, date: day },
    body: { action: "follow-up", note: "Private test note", expectedRevision: 0, followUpOn: "2026-12-19" } }]);
});

test("A player with no body reports keeps the Medical summary and log", async ({ page }) => {
  const { host } = await openProfile(page, []);
  await expect(host.locator(".medical-wellness-heading")).toHaveCount(0);
  await expect(host).toContainText("hasn’t submitted");
  await expect(host.locator("img")).toHaveCount(0);
  await expect(page.locator(".medical-profile-summary-card")).toBeVisible();
  await expect(page.locator(".medical-modal-side")).toBeVisible();
});

for (const width of [1418, 390]) {
  test(`Inbox opens the original report without changing the recommendation date at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 830 });
    const { writes } = await openProfile(page, reports, true);
    const date = page.locator("[data-medical-date-picker]");
    const selected = await date.inputValue();
    const tab = page.locator('[data-medical-ops-tab="signals"]');
    await expect(tab.locator(".medical-inbox-count")).toHaveText("1");
    await expect(page.locator(".medical-report-link")).toHaveText("New report");
    await tab.click();
    const button = page.locator(".medical-inbox-entry");
    await expect(button).toContainText("Alex Morganfield");
    await expect(button).toHaveAttribute("data-medical-report-date", "2026-12-13");
    await page.screenshot({ path: testInfo.outputPath(`inbox-${width}.png`) });
    await button.click();
    const host = page.locator(".medical-wellness-profile");
    await expect(host.locator(".medical-day-athlete")).toHaveAttribute("src", /athlete-back.png/);
    const review = host.locator(".medical-wellness-review");
    await expect(review.getByLabel("Staff note")).toBeVisible();
    await review.getByLabel("Medical action").selectOption("follow-up");
    await review.getByLabel("Follow-up date").fill("2026-12-19");
    await review.getByRole("button", { name: "Save Medical review" }).click();
    await expect(review).toContainText("Medical review saved.");
    expect(writes.map(item => [item.query.player, item.query.date])).toEqual([[playerId, "2026-12-13"]]);
    await expect(tab.locator(".medical-inbox-count")).toHaveCount(0);
    await page.locator(".medical-modal-close").click();
    await expect(page.locator(".medical-wellness-inbox")).toContainText("Upcoming");
    await page.locator('[data-medical-ops-tab="availability"]').click();
    await expect(date).toHaveValue(selected);
  });
}
