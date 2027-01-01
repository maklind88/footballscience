import { test, expect } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import { bodyMarkerPoint, regionNames } from "../src/modules/wellness/body-map-regions.mjs";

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

async function openProfile(page, entries = reports, startInRoster = false, role = "medical", injuryPlans = []) {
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
  await page.addInitScript(({ id, injuryPlans }) => {
    const players = [{ id, name: "Alex Morganfield", position: "Midfielder", number: 8, status: "available", countsInSquad: true }];
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "qa-wellness", selectedPlayerId: id, players, removedPlayerIds: [],
    }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      rosterVersion: "qa-wellness", selectedPlayerId: id, players, records: [], injuryPlans,
    }));
  }, { id: playerId, injuryPlans });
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

for (const [role, width] of [["admin", 1470], ["medical", 820], ["medical", 560], ["admin", 390], ["medical", 320]]) {
  test("Medical squad check-ins in Reports " + role + " at " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 810 });
    const host = page.locator('[data-medical-wellness-team="checkins"]');
    let allowed = true;
    let otherDays = [];
    const calls = [];
    const track = request => {
      if (/wellness-body-(checkins|reports|reader|receipt|review)/.test(request.url())) calls.push(request.method());
    };
    page.on("request", track);
    await page.route("**/api/medical?view=wellness-body-checkins*", route => {
      expect(new URL(route.request().url()).searchParams.get("teamId")).toBe(teamId);
      if (!allowed) return route.fulfill({ status: 403, json: { ok: false } });
      const days = reports.map(({date, bodyReport}) => ({date, mode: bodyReport.mode,
        symptoms: bodyReport.sensations.map(({region, intensity}) => ({region, intensity}))}));
      return route.fulfill({ json: { ok: true, teamId, today: day, from: "2026-11-17", queue: [
        { playerId, playerName: "Alex Morganfield", since: "2026-11-17", days },
        { playerId: "other", playerName: "Demo Two", since: "2026-11-17", days: otherDays },
        { playerId: "third", playerName: "Demo Three", since: "2026-11-17", days: [{ date: day, mode: "none", symptoms: [] }] },
      ] } });
    });
    await page.route("**/api/medical?view=wellness-body-reader*", route => {
      const query = new URL(route.request().url()).searchParams;
      expect([role, query.get("player"), query.get("teamId")]).toEqual(["admin", playerId, teamId]);
      return route.fulfill({ json: { ok: true, playerId, reports: reports.filter(item => item.date === query.get("date")) } });
    });
    const { writes } = await openProfile(page, reports, true, role);
    await page.locator('[data-medical-ops-tab="season"]').click();
    const row = host.locator(".ci-player").filter({ hasText: "Alex Morganfield" });
    await expect(row).toContainText("Left knee +1");
    await expect(host.locator(".ci-filters strong")).toHaveText(["2/3", "1", "1", "1"]);
    await expect(host.locator(".ci-player")).toHaveCount(3);
    await page.screenshot({ path: info.outputPath("checkins.png") });
    const button = name => host.getByRole("button", { name, exact: true });
    const period = host.getByRole("combobox", { name: "Check-in period" });
    await expect(period).toHaveValue("Day");
    await expect(period.locator("option")).toHaveText(["Day", "Week", "Month"]);
    await period.selectOption("Week");
    await expect(host.locator(".ci-filters strong")).toHaveText(["3/9", "1", "2", "6"]);
    await period.selectOption("Month");
    await expect(host.getByLabel("Check-in date", { exact: true })).toHaveValue(day);
    await expect(host.locator(".ci-filters strong")).toHaveText(["5/48", "3", "2", "43"]);
    await button("Previous period").click();
    await expect(host.locator(".ci-title")).toContainText("Nov");
    await expect(button("Previous period")).toBeDisabled();
    await button("Today").click();
    await host.locator(".ci-filters .ci-reported").click();
    await expect(host.locator(".ci-player")).toHaveCount(1);
    await host.getByRole("searchbox").fill("Alex");
    await row.click();
    await expect(host.locator(".medical-wellness-note")).toContainText(knee.note);
    await expect(host.locator(".medical-day-map")).toBeVisible();
    await page.screenshot({ path: info.outputPath("checkin-detail.png") });
    expect(await host.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (width === 1470) {
      otherDays = [{date: day, mode: "none", symptoms: []}];
      const side = button("Right side");
      await side.click();
      const updated = page.waitForResponse(response => response.url().includes("view=wellness-body-checkins"));
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", {
        detail: { readKeys: ["football-medical-team-v1"] },
      })));
      await updated;
      await expect(host.locator(".ci-submitted strong")).toHaveText("6/48");
      await expect(side).toHaveAttribute("aria-pressed", "true");
      await expect(side).toBeFocused();
    }
    const reportDate = host.getByRole("combobox", { name: "Player check-in date" });
    await reportDate.selectOption("2026-12-15");
    await expect(host.locator(".ci-reader")).toHaveText("No symptoms reported");
    await reportDate.selectOption("2026-12-14");
    await expect(host.locator(".ci-reader")).toHaveText("No medical report for this date.");
    await button("Back to check-ins").click();
    await expect(host.getByRole("searchbox")).toHaveValue("Alex");
    await expect(period).toHaveValue("Month");
    await button("Clear filters").click();
    expect(await host.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    allowed = false;
    await button("Refresh check-ins").click();
    await expect(host).toBeHidden();
    await expect(host).toBeEmpty();
    expect(new Set(calls)).toEqual(new Set(["GET"]));
    expect(writes).toEqual([]);
  });
}

for (const width of [1470, 390]) {
  test("Medical Reports scrolls the whole squad with the page at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 763 });
    const queue = Array.from({ length: 29 }, (_, i) => ({
      playerId: "demo-" + i, playerName: "Demo " + (i + 1), since: "2026-11-17",
      days: [{ date: day, mode: "none", symptoms: [] }],
    }));
    await page.route("**/api/medical?view=wellness-body-checkins*", route => route.fulfill({
      json: { ok: true, teamId, today: day, from: "2026-11-17", queue },
    }));
    await openProfile(page, reports, true, "admin");
    await page.locator('[data-medical-ops-tab="season"]').click();
    const host = page.locator('[data-medical-wellness-team="checkins"]');
    const rows = host.locator(".ci-player");
    for (const mode of ["Day", "Week", "Month"]) {
      await host.getByRole("combobox", { name: "Check-in period" }).selectOption(mode);
      await expect(rows).toHaveCount(queue.length);
      const table = host.locator(".ci-table");
      expect(await table.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
      await rows.last().scrollIntoViewIfNeeded();
      await expect(rows.last()).toBeInViewport({ ratio: 0.99 });
      await expect(rows.first()).not.toBeInViewport();
    }
    await rows.last().click();
    await expect(host.locator(".ci-reader")).toHaveText("No symptoms reported");
    await host.getByRole("button", { name: "Back to check-ins" }).click();
    await expect(rows.last()).toBeFocused();
    await expect(rows.last()).toBeInViewport();
  });
}

for (const [role, width] of [["admin", 1470], ["medical", 1024], ["medical", 820], ["admin", 390], ["medical", 320]]) {
  test("Availability check-in for the selected player and day " + role + " at " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 810 });
    let allowed = true;
    const methods = [];
    page.on("request", request => {
      if (request.url().includes("wellness-body-")) methods.push(request.method());
    });
    await page.route("**/api/medical?view=wellness-body-checkins*", route => {
      expect(new URL(route.request().url()).searchParams.get("teamId")).toBe(teamId);
      if (!allowed) return route.fulfill({ status: 403, json: { ok: false } });
      const days = reports.map(({ date, bodyReport }) => ({ date, mode: bodyReport.mode,
        symptoms: bodyReport.sensations.map(({ region, intensity }) => ({ region, intensity })).reverse() }));
      return route.fulfill({ json: { ok: true, teamId, today: day, from: "2026-11-17", queue: [
        { playerId: "other", playerName: "Demo Two", since: "2026-11-17", days: [] },
        { playerId, playerName: "Alex Morganfield", since: "2026-11-17", days },
      ] } });
    });
    await page.route("**/api/medical?view=wellness-body-reader*", route => {
      const query = new URL(route.request().url()).searchParams;
      expect([role, query.get("player"), query.get("teamId")]).toEqual(["admin", playerId, teamId]);
      return route.fulfill({ json: { ok: true, playerId, reports: reports.filter(item => item.date === query.get("date")) } });
    });
    const { writes } = await openProfile(page, reports, true, role);
    const date = page.locator("[data-medical-date-picker]");
    const row = page.locator('[data-medical-roster-row="' + playerId + '"]');
    const cell = row.locator(".medical-availability-checkin");
    const panel = page.locator(".medical-availability-detail");
    const pressed = () => row.locator("[data-medical-quick-recommend]").evaluateAll(els =>
      els.map(el => [el.disabled, el.getAttribute("aria-pressed")]));
    await date.fill(day);
    const firstButton = row.locator("[data-medical-quick-recommend]").first();
    const checkHeadingAlignment = async () => {
      if (width <= 820) return;
      const list = page.locator(".medical-roster-list").filter({ has: row });
      const heading = list.getByText("Quick Recommendation", { exact: true });
      const zero = row.locator('[data-medical-quick-participation="0"]');
      await expect(heading).toBeVisible();
      expect((await heading.boundingBox()).x).toBeCloseTo((await zero.boundingBox()).x, 0);
    };
    const originalX = (await firstButton.boundingBox()).x;
    await expect(cell).toContainText("Left knee · 5/10");
    await checkHeadingAlignment();
    expect((await firstButton.boundingBox()).x).toBeCloseTo(originalX, 0);
    await expect(cell).toContainText("+1 symptom");
    const before = await pressed();
    expect(before.length).toBe(6);
    await cell.click();
    await expect(panel).toContainText(knee.note);
    await expect(panel).toContainText("Soreness · Ongoing · Worse");
    await expect(panel).toContainText("Right calf · 2/10");
    await expect(panel).not.toContainText("Team training");
    await expect(cell).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".medical-player-dialog")).toHaveCount(0);
    expect(await pressed()).toEqual(before);
    expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath("availability.png") });
    if (width === 1470) {
      const updated = page.waitForResponse(r => r.url().includes("wellness-body-checkins"));
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", {
        detail: { readKeys: ["football-medical-team-v1"] },
      })));
      await updated;
      await expect(cell).toBeFocused();
      await expect(panel).toContainText(knee.note);
    }
    await cell.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect(page.locator(".medical-player-dialog")).toHaveCount(0);
    await date.fill("2026-12-15");
    await expect(cell).toHaveText("No symptoms reported");
    await date.fill("2026-12-14");
    await expect(cell).toHaveText("No medical report");
    await date.fill("2026-12-10");
    await expect(cell).toHaveText("Left knee · 0/10");
    await cell.click();
    await expect(panel).toContainText("Resolved · Better");
    await expect(panel).not.toContainText(knee.note);
    if (width === 1024) {
      const future = page.waitForResponse(r => r.url().includes("wellness-body-checkins"));
      await date.fill("2026-12-17");
      await future;
      await expect(cell).toHaveCount(0);
      await expect(panel).toHaveCount(0);
      await date.fill(day);
      await cell.click();
      await expect(panel).toContainText(knee.note);
    }
    allowed = false;
    const denied = page.waitForResponse(r => r.url().includes("wellness-body-checkins") && r.status() === 403);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", {
      detail: { readKeys: ["football-medical-team-v1"] },
    })));
    await denied;
    await expect(panel).toHaveCount(0);
    await expect(cell).toHaveCount(0);
    await checkHeadingAlignment();
    expect(new Set(methods)).toEqual(new Set(["GET"]));
    expect(writes).toEqual([]);
  });
}

test("Availability check-ins are not requested for a coach", async ({ page }) => {
  const calls = [];
  page.on("request", request => {
    if (request.url().includes("wellness-body-checkins")) calls.push(request.url());
  });
  await openProfile(page, reports, true, "coach");
  await expect(page.locator('[data-medical-roster-row="' + playerId + '"]')).toBeVisible();
  await expect(page.locator('[data-medical-wellness-team="compact"], .medical-availability-checkin')).toHaveCount(0);
  expect(calls).toEqual([]);
});

async function canvasCoverage(figure) {
  return figure.evaluate(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
    let count = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 100) count++;
    return count / (width * height);
  });
}

async function expectLandmarksOnFigure(canvas, view) {
  await expect(canvas).toHaveAttribute("data-view", view);
  const points = Object.keys(regionNames).map(region => [region, bodyMarkerPoint(view, region)]).filter(([, point]) => point);
  const missed = await canvas.evaluate((el, points) => {
    const { width, height } = el;
    const atlas = el.parentElement.getBoundingClientRect();
    const picture = el.getBoundingClientRect();
    const pixels = el.getContext("2d").getImageData(0, 0, width, height).data;
    return points.filter(([, { x, y }]) => {
      const px = (atlas.x + atlas.width * x - picture.x) / picture.width;
      const py = (atlas.y + atlas.height * y - picture.y) / picture.height;
      const offset = Math.floor(py * height) * width + Math.floor(px * width);
      return pixels[offset * 4 + 3] < 100;
    }).map(([name]) => name);
  }, points);
  expect(missed, "Body landmarks outside the " + view + " silhouette").toEqual([]);
}

async function rotateFigure(page, canvas, touch) {
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height * .32;
  if (touch) {
    const session = await page.context().newCDPSession(page);
    try {
      const send = (type, offset) => session.send("Input.dispatchTouchEvent", {
        type, touchPoints: type === "touchEnd" ? [] : [{ x: x + box.width * offset, y }],
      });
      await send("touchStart", 0);
      for (const offset of [.10, .25, .46]) await send("touchMove", offset);
      await send("touchEnd");
    } finally { await session.detach(); }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * .45, y, { steps: 6 });
    await page.mouse.up();
  }
  await expect(canvas).toHaveAttribute("data-view", "right");
}

for (const width of [1418, 820, 390, 320]) {
  test("Inbox reader can view a reviewed report without clinical controls at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 820 });
    if (width === 320) await page.route("**/three.module.min.js*", route => route.abort());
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
      const extra = ["head", "right-groin", "abdomen"].map((region, i) => ({
        id: "00000000-0000-4000-8000-00000000003" + i, region, view: "front",
        type: "other", status: "new", intensity: i * 4 + 2,
      }));
      return route.fulfill({ json: { ok: true, playerId, reports: [entry(day, [knee, calf, ...extra])] } });
    });
    const { writes } = await openProfile(page, reports, true, "admin");
    await page.locator('[data-medical-ops-tab="signals"]').click();
    const host = page.locator('[data-medical-wellness-team="inbox"]');
    const row = host.locator(".medical-inbox-entry");
    await expect(row).toContainText("Reviewed");
    await row.click();
    await expect(host.locator(".medical-wellness-note")).toContainText(knee.note);
    const back = host.getByRole("button", { name: "Back to reports" });
    const title = host.getByRole("heading", { name: "Alex Morganfield" });
    await expect(host.locator("header time")).toHaveText("16 Dec 2026");
    await expect(host.getByRole("combobox", { name: "Report date" })).toHaveCount(0);
    const buttonBox = await back.boundingBox(), titleBox = await title.boundingBox();
    expect(buttonBox.x + buttonBox.width).toBeLessThan(titleBox.x);
    expect(titleBox.y).toBeLessThan(buttonBox.y + buttonBox.height);
    const canvas = host.locator("canvas.medical-day-athlete");
    const marks = host.locator(".medical-day-markers button");
    await expect(host.locator(".medical-wellness-sensation-head")).toHaveCount(5);
    await expect(marks).toHaveText(["1", "3", "4", "5"]);
    await expect(canvas).toHaveAttribute("data-variant", "female");
    await expect(canvas).toHaveAttribute("data-renderer", width === 320 ? "software" : "three");
    await expectLandmarksOnFigure(canvas, "front");
    const front = await canvasCoverage(canvas);
    expect(front).toBeGreaterThan(.15);
    await page.screenshot({ path: testInfo.outputPath(`reader-${width}.png`) });
    await rotateFigure(page, canvas, width <= 820);
    await expect(host.getByRole("button", { name: "Right side" })).toHaveAttribute("aria-pressed", "true");
    await expectLandmarksOnFigure(canvas, "right");
    expect(await canvasCoverage(canvas)).toBeLessThan(front * .85);
    await page.screenshot({ path: testInfo.outputPath(`side-${width}.png`) });
    await host.getByRole("button", { name: "Rotate right" }).click();
    await expectLandmarksOnFigure(canvas, "back");
    await canvas.screenshot({ path: testInfo.outputPath(`back-${width}.png`) });
    await host.getByRole("button", { name: /2\. Right calf,/ }).click();
    await expect(host.getByRole("button", { name: /Right calf.*Tightness/ })).toHaveAttribute("aria-pressed", "true");
    await host.getByRole("button", { name: "Left side" }).click();
    await expectLandmarksOnFigure(canvas, "left");
    await host.getByRole("button", { name: /Left knee.*Soreness/ }).click();
    await expect(canvas).toHaveAttribute("data-view", "front");
    await expect(marks.first()).toHaveAttribute("style", /left: 64%; top: 68%/);
    await expect(host.locator(".medical-day-caption")).toContainText("Player mark");
    await marks.nth(1).click();
    await expect(host.locator(".medical-day-caption")).toContainText("3. Head");
    await expect(host.locator(".medical-day-caption")).toContainText("Approximate area");
    await expect(host.locator(".medical-wellness-sensation-head").nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect(host.locator(".medical-wellness-review, .medical-wellness-policy, form, textarea")).toHaveCount(0);
    await expect(page.locator(".medical-modal-card")).toHaveCount(0);
    expect(await host.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await host.getByRole("button", { name: "Back to reports" }).click();
    await expect(row).toBeVisible();
    permitted = false;
    await row.click();
    await expect(host).toBeHidden();
    await expect(host).toBeEmpty();
    await expect(page.getByText("Player reports unavailable.", { exact: true })).toBeVisible();
    expect(methods).toEqual(["GET", "GET", "GET", "GET"]);
    expect(writes).toEqual([]);
  });
}

for (const width of [1406, 820, 390]) {
  test("Personal report receipt stays with the selected player and day at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const queue = [{ playerId, playerName: "Alex Morganfield", date: day, state: "new" },
      { playerId: "second", playerName: "Alex Morganfield", date: day, state: "new" }];
    const posts = [];
    await page.route("**/api/medical?view=wellness-body-reader*", route => {
      const query = new URL(route.request().url()).searchParams;
      const player = query.get("player");
      const details = queue.find(row => row.playerId === player);
      return route.fulfill({ json: player ? { ok: true, playerId: player, reports: [entry(day, [calf])],
        canAcknowledge: true, acknowledgedByMe: details.acknowledgedByMe } : { ok: true, queue } });
    });
    await page.route("**/api/medical?view=wellness-body-receipt", route => {
      posts.push(route.request().postDataJSON());
      queue[1].acknowledgedByMe = true;
      return route.fulfill({ json: { ok: true, acknowledgedByMe: true, date: day, playerId: "second" } });
    });
    const { writes } = await openProfile(page, reports, true, "admin");
    await page.locator('[data-medical-ops-tab="signals"]').click();
    const host = page.locator('[data-medical-wellness-team="inbox"]');
    const rows = host.locator(".medical-inbox-entry");
    await rows.nth(1).click();
    const acknowledge = host.getByRole("button", { name: "Acknowledge report" });
    await expect(acknowledge).toBeVisible();
    await acknowledge.click();
    await expect(host.locator(".medical-reader-receipt")).toHaveText("Acknowledged by you");
    expect(posts).toEqual([{ teamId, player: "second", date: day }]);
    await host.getByRole("button", { name: "Back to reports" }).click();
    await expect(rows.first()).toContainText("New report");
    await expect(rows.nth(1)).toContainText("Acknowledged by you");
    expect(await host.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
    await rows.nth(1).click();
    await expect(host.locator(".medical-reader-receipt")).toHaveText("Acknowledged by you");
    await expect(acknowledge).toHaveCount(0);
    expect(writes).toHaveLength(0);
  });
}

test("Body map retains the player mark when the 3D asset is unavailable", async ({ page }) => {
  await page.route("**/wellness/player-v1.mesh", route => route.abort());
  const { host, writes } = await openProfile(page);
  const picture = host.locator(".medical-day-athlete");
  await expect(picture).toHaveAttribute("data-renderer", "reference");
  await expectLandmarksOnFigure(picture, "front");
  await expect(host.locator('.medical-day-map [data-source="player"]')).toHaveAttribute("style", /left: 64%; top: 68%/);
  const front = await canvasCoverage(picture);
  await host.getByRole("button", { name: "Right side" }).click();
  await expect.poll(() => canvasCoverage(picture)).toBeLessThan(front * .85);
  await expectLandmarksOnFigure(picture, "right");
  expect(writes).toEqual([]);
});

test("Staff has no body model setting and ignores the old staff preference", async ({ page }, testInfo) => {
  const meshes = [];
  page.on("request", request => {
    if (request.url().endsWith(".mesh")) meshes.push(new URL(request.url()).pathname);
  });
  const { writes } = await openProfile(page, reports, true, "medical");
  const open = workspaceId => page.evaluate(workspaceId => {
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId } }));
  }, workspaceId);
  await open("my-profile");
  await expect(page.locator("#profileWorkspace").getByRole("textbox", { name: "First name" })).toBeVisible();
  await expect(page.locator("#profileWorkspace .profile-body-map, #profileWorkspace [data-body-model]")).toHaveCount(0);
  await page.evaluate(id => localStorage.setItem("fs:body-map:v1:" + id, "neutral"), actor);
  expect(meshes).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await open("medical-team");
  await page.locator(`[data-medical-select-player="${playerId}"] .medical-roster-player-cell`).first().click();
  await page.locator('[data-medical-modal-tab="profile"]').click();
  const map = page.locator(".medical-day-map");
  const canvas = map.locator("canvas");
  await expect(canvas).toHaveAttribute("data-variant", "female");
  await expect(canvas).toHaveAttribute("data-renderer", /^(three|software)$/);
  await expect(map.locator('[data-source="player"]')).toHaveAttribute("style", /left: 64%; top: 68%/);
  await map.screenshot({ path: testInfo.outputPath("staff-default.png") });
  for (const [view, name] of [["front", "Front"], ["back", "Back"], ["left", "Left side"], ["right", "Right side"]]) {
    await map.getByRole("button", { name, exact: true }).click();
    await expectLandmarksOnFigure(canvas, view);
  }
  await page.locator(".medical-modal-close").click();
  expect(meshes).toEqual(["/assets/wellness/player-v1.mesh"]);
  expect(writes).toEqual([]);
});

for (const role of ["admin", "medical"]) {
  test("Inbox combines body and rehab reports without mixing actions for " + role, async ({ page }, testInfo) => {
    let reads = 0, denied = false;
    const reviews = [];
    await page.route("**/api/medical?view=wellness-body-reader*", route => route.fulfill({ json: {
      ok: true, queue: [{ playerName: "Alex Morganfield", playerId, date: "2026-12-13", state: "new" },
        { playerName: "Jamie Shaw", playerId: "other", date: day, state: "acknowledged" }],
    } }));
    await page.route("**/api/medical?view=rehab-schedule*", route => {
      if (denied) return route.fulfill({ status: 403, json: { ok: false } });
      if (route.request().method() === "POST") reviews.push(route.request().postDataJSON());
      else reads++;
      return route.fulfill({ json: { ok: true, canReview: role === "medical", days: [
        { day: "2026-12-13", playerId, planId: "test-plan", revision: 3, exercises: [
          { id: "first", name: "Single leg bridge", response: { state: "done" } },
          { id: "second", name: "Adductor squeeze isometric", response: { state: "issue", reason: "Other",
            note: "Player note <test>", reviewedAt: reviews.length ? day : null } },
          { id: "third", name: "Step up", response: { state: "issue", reviewedAt: day } },
        ] },
      ] } });
    });
    const { writes } = await openProfile(page, reports, true, role);
    await page.locator('[data-medical-ops-tab="signals"]').click();
    const inbox = page.locator(".medical-wellness-inbox");
    const rows = inbox.locator(".medical-inbox-entry");
    const rehab = inbox.locator(".medical-inbox-rehab").filter({ hasText: "Adductor" });
    const type = inbox.getByRole("combobox", { name: "Report type" });
    await expect(inbox).toHaveCount(1);
    await expect(rows).toHaveCount(role === "admin" ? 4 : 3);
    await expect(inbox).not.toContainText("Single leg bridge");
    await expect(inbox.locator(".medical-inbox-columns span")).toHaveText(["Player", "Type", "Report date", "Status"]);
    await expect(inbox.getByRole("button", { name: "New 2", exact: true })).toBeVisible();
    await rehab.locator(".medical-inbox-entry").click();
    await expect(rehab.getByText("Player note <test>")).toBeVisible();
    await expect(rehab.getByRole("button", { name: "Mark reviewed" })).toHaveCount(role === "medical" ? 1 : 0);
    await expect(page.locator(".medical-reader-detail, .medical-modal-card")).toHaveCount(0);
    if (role === "admin") {
      const toggle = rehab.locator(".medical-inbox-entry");
      await toggle.focus();
      const before = reads;
      await refreshMedical(page);
      await expect.poll(() => reads).toBeGreaterThan(before);
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(toggle).toBeFocused();
    }
    for (const width of [1470, 820, 390, 320]) {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ colorScheme: width === 820 ? "dark" : "light" });
      expect(await inbox.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await inbox.screenshot({ path: testInfo.outputPath("combined-" + width + ".png") });
    }
    await type.selectOption("body");
    await expect(rehab).toHaveCount(0);
    await expect(inbox.getByRole("button", { name: "New 1", exact: true })).toBeVisible();
    await type.selectOption("rehab");
    await expect(rows).toHaveCount(2);
    await inbox.getByRole("button", { name: "New 1", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await inbox.getByRole("searchbox").fill("Jamie");
    await expect(rows).toHaveCount(0);
    await inbox.getByRole("searchbox").fill("Alex");
    await expect(rehab.getByText("Player note <test>")).toBeVisible();
    expect(reviews).toHaveLength(0);
    expect(writes).toHaveLength(0);
    const before = reads;
    await inbox.getByRole("button", { name: "Refresh reports" }).click();
    await expect.poll(() => reads).toBeGreaterThan(before);
    await expect(type).toHaveValue("rehab");
    if (role === "medical") {
      await rehab.getByRole("button", { name: "Mark reviewed" }).click();
      await expect(rehab.locator(".medical-inbox-label")).toHaveText("Reviewed");
      expect(reviews).toEqual([expect.objectContaining({ action: "review", playerId, day: "2026-12-13",
        planId: "test-plan", revision: 3, exerciseId: "second" })]);
    }
    denied = true;
    await inbox.getByRole("button", { name: "Refresh reports" }).click();
    await expect(type).toBeHidden();
    await expect(rows.first()).toContainText("Body report");
    await expect(inbox).not.toContainText("Player note");
  });
}

test("Inbox can read authorized rehab reports during a body report outage", async ({ page }) => {
  await page.route("**/api/medical?view=wellness-body-reader*", route => route.fulfill({ status: 503, json: { ok: false } }));
  await page.route("**/api/medical?view=rehab-schedule*", route => route.fulfill({ json: {
    ok: true, days: [{ playerId, planId: "test", day, revision: 1, exercises: [
      { id: "test", name: "Step up", response: { state: "issue", note: "Test note" } },
    ] }],
  } }));
  await openProfile(page, reports, true, "admin");
  await page.locator('[data-medical-ops-tab="signals"]').click();
  const inbox = page.locator(".medical-wellness-inbox");
  await expect(inbox.getByText("Could not load player reports.")).toBeVisible();
  await inbox.locator(".medical-inbox-entry").click();
  await expect(inbox.getByText("Test note")).toBeVisible();
  await expect(inbox.getByRole("button", { name: "Mark reviewed" })).toHaveCount(0);
});

test("Inbox opens the matching rehab plan on the reported day in a previous week", async ({ page }) => {
  await page.clock.setFixedTime(new Date(day + "T16:00:00Z"));
  const planId = "qa-rehab-plan", reported = "2026-12-08";
  const calls = [];
  await page.route("**/api/medical?view=rehab-schedule*", route => {
    const query = new URL(route.request().url()).searchParams;
    calls.push({ method: route.request().method(), ...Object.fromEntries(query) });
    return route.fulfill({ json: { ok: true, today: day, connected: true, days: [
      { playerId, planId, revision: 1, day: reported, exercises: [
        { id: "exercise", name: "Bridge", dose: "Test", response: { state: "issue", reason: "Other" } },
      ] },
    ] } });
  });
  await openProfile(page, reports, true, "medical", [{
    id: planId, playerId, injuryType: "Test", startDate: "2026-12-01", endDate: "2027-01-31",
    duration: 2, durationUnit: "months", status: "unavailable", participation: 0,
    rtpPhase: "medical-restriction", createdAt: "2026-12-01T08:00:00.000Z",
  }]);
  await page.locator('[data-medical-ops-tab="signals"]').click();
  const report = page.locator(".medical-inbox-rehab");
  await report.locator(".medical-inbox-entry").click();
  await report.getByRole("button", { name: "Open rehab" }).click();
  const panel = page.locator('[data-medical-rehab-program-panel="qa-rehab-plan"]:visible');
  await expect(panel.locator('[data-rx="day:2026-12-08"]')).toHaveAttribute("aria-pressed", "true");
  await expect(panel.locator(".rx-date")).toContainText("Bridge");
  expect(calls).toContainEqual(expect.objectContaining({ playerId, planId, first: "2026-12-07", last: "2026-12-13" }));
  expect(calls.every(call => call.method === "GET")).toBe(true);
});

test("Rehab participation belongs below programs and retains the week across player visits", async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date(day + "T16:00:00Z"));
  const planId = "qa-rehab-plan", prior = "2026-12-08";
  const days = [prior, day].map(date => ({
    playerId, planId, revision: 1, day: date, exercises: [{
      id: "exercise", name: "Bridge", dose: "Test", response: { state: date === day ? "done" : "issue" },
    }],
  }));
  const calls = [];
  await page.route("**/api/medical?view=rehab-schedule*", route => {
    const query = new URL(route.request().url()).searchParams;
    calls.push(route.request().method());
    return route.fulfill({ json: { ok: true, today: day, connected: true,
      days: days.filter(item => item.day >= query.get("first") && item.day <= query.get("last")),
    } });
  });
  const { writes } = await openProfile(page, reports, true, "medical", [{
    id: planId, playerId, injuryType: "Test", startDate: "2026-12-01", endDate: "2027-01-31",
    duration: 2, durationUnit: "months", status: "unavailable", participation: 0,
    rtpPhase: "medical-restriction", createdAt: "2026-12-01T08:00:00.000Z",
  }]);
  await page.locator('[data-medical-ops-tab="season"]').click();
  await expect(page.locator(".rx-reports")).toHaveCount(0);
  await page.locator('[data-medical-ops-tab="programs"]').click();
  const weekly = page.locator("[data-medical-program-list-panel] > .rx-reports");
  await expect(weekly.getByText("Rehab participation")).toBeVisible();
  await expect(weekly).toContainText("1 completed");
  const next = weekly.getByRole("button", { name: "Next rehab week" });
  await expect(next).toBeDisabled();
  for (const width of [1470, 820, 390]) {
    await page.setViewportSize({ width, height: 810 });
    const list = await page.locator(".medical-program-active-list").boundingBox();
    const box = await weekly.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(list.y + list.height);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    expect(await weekly.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("rehab-participation-" + width + ".png"), fullPage: true });
  }
  await weekly.getByRole("button", { name: "Previous rehab week" }).click();
  await next.focus();
  const beforeRefresh = calls.length;
  await page.locator("[data-medical-programs-layout]").dispatchEvent("medical:refresh-schedule");
  await expect.poll(() => calls.length).toBeGreaterThan(beforeRefresh);
  await expect(next).toBeFocused();
  for (const date of [prior, day]) {
    const progress = date === prior ? "1 problems" : "1 completed";
    await expect(weekly).toContainText(progress);
    await weekly.getByRole("button", { name: "Open rehab" }).click();
    await expect(weekly).toBeHidden();
    const panel = page.locator('[data-medical-rehab-program-panel="qa-rehab-plan"]:visible');
    await expect(panel.locator('[data-rx="day:' + date + '"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator("[data-medical-programs-back]").click();
    await expect(weekly).toBeVisible();
    await expect(weekly).toContainText(progress);
    if (date === prior) await next.click();
  }
  await page.locator('[data-medical-ops-tab="history"]').click();
  await expect(page.locator(".rx-reports")).toContainText("Last 30 days");
  await expect(page.getByText("Rehab participation")).toHaveCount(0);
  await page.locator('[data-medical-ops-tab="season"]').click();
  await expect(page.locator(".rx-reports")).toHaveCount(0);
  expect(calls.every(method => method === "GET")).toBe(true);
  expect(writes).toEqual([]);
});

test("Inbox list filters authorized reports locally and keeps the selection on return", async ({ page }, testInfo) => {
  const rows = [
    { playerName: "Alex Morganfield", playerId, date: day, state: "new" },
    { playerName: "Alex Morganfield", playerId, date: "2026-12-15", state: "reviewed" },
    { playerName: "Jamie Shaw", playerId: "other", date: "2026-12-14", state: "reviewed" },
    { playerName: "Jamie Shaw", playerId: "other", date: "2026-12-13", state: "new" },
    { playerName: "Alex Morganfield", playerId, date: "2026-12-12", state: "reviewed" },
  ];
  const reads = [];
  await page.route("**/api/medical?view=wellness-body-reader*", route => {
    const query = new URL(route.request().url()).searchParams;
    reads.push([route.request().method(), query.get("player"), query.get("date")]);
    const detail = new Map([[day, knee], ["2026-12-15", calf], ["2026-12-12", { ...knee, intensity: 8 }]]);
    const date = query.get("date");
    const payload = query.has("player") ? { playerId, reports: [entry(date, [detail.get(date)])] } : { queue: rows };
    return route.fulfill({ json: { ok: true, today: day, ...payload } });
  });
  const { writes } = await openProfile(page, reports, true, "admin");
  await page.locator('[data-medical-ops-tab="signals"]').click();
  const inbox = page.locator(".medical-wellness-inbox");
  const buttons = inbox.locator(".medical-inbox-entry");
  const queryBar = inbox.getByRole("search", { name: "Player reports" });
  const search = queryBar.getByRole("searchbox", { name: "Search player" });
  const filters = queryBar.getByRole("group", { name: "Report status" });
  await expect(buttons).toHaveCount(5);
  await expect(page.locator(".medical-inbox-placeholder")).toBeHidden();
  await expect(page.locator(".medical-ops-signals-table")).toHaveCount(0);
  await expect(inbox.locator("[data-medical-report-player]")).toHaveCount(0);
  for (const width of [1418, 1180, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    expect(await inbox.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(search).toBeVisible();
    await expect(filters).toBeVisible();
    const field = await search.boundingBox();
    const status = await filters.boundingBox();
    if (width >= 820) {
      expect(field.x + field.width).toBeLessThanOrEqual(status.x + 1);
      expect(Math.abs(field.y + field.height / 2 - status.y - status.height / 2)).toBeLessThan(2);
    } else {
      expect(field.y + field.height).toBeLessThanOrEqual(status.y + 1);
      // The current Inbox groups the player name and report state in the middle column.
      for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("body")).toHaveAttribute("data-theme-mode", colorScheme);
        const row = buttons.first();
        const name = row.locator(".medical-inbox-player strong");
        await expect(name).toBeVisible();
        await expect(row.locator(".medical-inbox-state")).toHaveCSS("grid-column-start", "2");
        const player = await name.boundingBox();
        const date = await row.locator("time").boundingBox();
        expect(player.x + player.width).toBeLessThanOrEqual(date.x + 1);
        expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      await page.emulateMedia({ colorScheme: "light" });
    }
    await inbox.screenshot({ path: testInfo.outputPath(`inbox-list-${width}.png`) });
  }
  await page.setViewportSize({ width: 1180, height: 763 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");
  await inbox.screenshot({ path: testInfo.outputPath("inbox-list-dark.png") });
  await filters.getByRole("button", { name: "New 2", exact: true }).click();
  await expect(buttons).toHaveCount(2);
  await search.fill("  mORgAn  ");
  await expect(buttons).toHaveAccessibleName("Alex Morganfield 16 Dec New report View");
  expect(reads).toEqual([["GET", null, null]]);
  await buttons.click();
  await expect(inbox.getByRole("heading", { name: "Alex Morganfield" })).toBeVisible();
  const picker = inbox.getByRole("combobox", { name: "Report date" });
  const older = inbox.getByRole("button", { name: "Older report" });
  const newer = inbox.getByRole("button", { name: "Newer report" });
  const symptom = inbox.locator(".medical-wellness-sensation-head");
  await expect(picker.locator("option")).toHaveText(["16 Dec 2026", "15 Dec 2026", "12 Dec 2026"]);
  await expect(newer).toBeDisabled();
  await expect(symptom).toContainText("Left knee");
  for (const width of [1180, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    const header = inbox.locator(":scope > header");
    expect(await header.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await header.screenshot({ path: testInfo.outputPath(`report-picker-${width}.png`) });
  }
  await older.click();
  await expect(picker).toHaveValue("2026-12-15");
  await expect(symptom).toContainText("Right calf");
  await expect(inbox.locator(".medical-day-athlete")).toHaveAttribute("data-view", "back");
  await expect(inbox.locator(".medical-wellness-note")).toHaveCount(0);
  await older.click();
  await expect(picker).toHaveValue("2026-12-12");
  await expect(older).toBeDisabled();
  await expect(symptom).toContainText("8 / 10");
  await newer.click();
  await expect(symptom).toContainText("Right calf");
  await page.setViewportSize({ width: 1180, height: 763 });
  await picker.selectOption(day);
  await expect(inbox.locator(".medical-wellness-note")).toContainText(knee.note);
  await expect(newer).toBeDisabled();
  await picker.selectOption("2026-12-12");
  await expect(symptom).toContainText("8 / 10");
  await inbox.getByRole("button", { name: "Back to reports" }).click();
  await expect(buttons).toHaveCount(1);
  await expect(buttons).toBeFocused();
  await expect(search).toHaveValue("  mORgAn  ");
  await expect(inbox.getByRole("button", { name: "New 1", exact: true })).toHaveAttribute("aria-pressed", "true");
  await search.fill("Missing player");
  await expect(buttons).toHaveCount(0);
  await inbox.getByRole("button", { name: "Clear filters" }).click();
  await expect(search).toBeFocused();
  await expect(buttons).toHaveCount(5);
  rows[0].state = "follow-up";
  rows[3].state = "acknowledged";
  rows[3].playerName = "A player with a long double-barrelled surname";
  rows.push({ playerName: "Jamie Shaw", playerId: "other", date: "2026-12-11", state: "new" });
  await page.setViewportSize({ width: 320, height: 763 });
  await inbox.getByRole("button", { name: "Refresh reports" }).click();
  await expect(filters.getByRole("button")).toHaveCount(5);
  await filters.getByRole("button", { name: "Follow-up 1", exact: true }).click();
  await expect(buttons).toHaveCount(1);
  await inbox.getByRole("button", { name: "Acknowledged 1", exact: true }).click();
  await expect(buttons).toContainText(rows[3].playerName);
  expect(await inbox.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(reads).toEqual([["GET", null, null],
    ...[day, "2026-12-15", "2026-12-12", "2026-12-15", day, "2026-12-12"].map(date => ["GET", playerId, date]),
    ["GET", null, null], ["GET", null, null]]);
  expect(writes).toEqual([]);
});

async function refreshMedical(page) {
  await page.evaluate(() => {
    document.querySelector("#medicalTeamWorkspace .medical-navigation-row").dataset.beforeSync = "1";
    window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", {
      detail: { readKeys: ["football-medical-team-v1"] },
    }));
  });
  await expect(page.locator("#medicalTeamWorkspace [data-before-sync]")).toHaveCount(0);
}

test("Inbox keeps the open report and map through central refresh, but closes on revoked access", async ({ page }) => {
  const person = { playerName: "Alex Morganfield", playerId, state: "reviewed" };
  const older = "2026-12-15";
  const queue = [{ ...person, date: day }, { ...person, date: older }];
  let revoke = false, queueReads = 0;
  await page.route("**/api/medical?view=wellness-body-reader*", route => {
    expect(route.request().method()).toBe("GET");
    if (revoke) return route.fulfill({ status: 403, json: { ok: false } });
    const query = new URL(route.request().url()).searchParams;
    if (!query.has("player")) {
      queueReads++;
      return route.fulfill({ json: { ok: true, queue } });
    }
    expect(query.get("player")).toBe(playerId);
    const date = query.get("date");
    const saved = entry(date, date === day ? [knee] : [calf]);
    saved.bodyReport.modelVariant = date === day ? "female" : "neutral";
    return route.fulfill({ json: { ok: true, playerId, reports: [saved] } });
  });
  const { writes } = await openProfile(page, reports, true, "admin");
  await page.locator('[data-medical-ops-tab="signals"]').click();
  const inbox = page.locator('[data-medical-wellness-team="inbox"]');
  const search = inbox.getByRole("searchbox");
  await search.fill("Morgan");
  const original = inbox.getByRole("button", { name: "Alex Morganfield 16 Dec Reviewed View" });
  await original.focus();
  await refreshMedical(page);
  await expect.poll(() => queueReads).toBeGreaterThan(1);
  await expect(search).toHaveValue("Morgan");
  await expect(original).toBeFocused();
  await original.click();
  const canvas = inbox.locator(".medical-day-figure canvas");
  await expect(canvas).toHaveAttribute("data-variant", "female");
  await inbox.getByRole("button", { name: "Older report" }).click();
  await expect(canvas).toHaveAttribute("data-variant", "neutral");
  const side = inbox.getByRole("button", { name: "Right side" });
  await expect(inbox.locator(".medical-wellness-sensation-head")).toContainText("Right calf");
  await side.click();
  queue.push({ ...person, date: "2026-12-12" });
  await refreshMedical(page);
  await expect.poll(() => queueReads).toBeGreaterThan(2);
  await expect(inbox.getByRole("combobox", { name: "Report date" }).locator("option")).toHaveCount(3);
  await expect(inbox.getByRole("combobox", { name: "Report date" })).toHaveValue(older);
  await expect(canvas).toHaveAttribute("data-variant", "neutral");
  await expect(side).toHaveAttribute("aria-pressed", "true");
  await expect(side).toBeFocused();
  await expect(search).toHaveCount(0);
  await inbox.getByRole("button", { name: "Back to reports" }).click();
  await expect(original).toBeFocused();
  await expect(search).toHaveValue("Morgan");
  await original.click();
  await expect(inbox.locator(".medical-wellness-note")).toContainText(knee.note);
  await expect(canvas).toHaveAttribute("data-variant", "female");
  revoke = true;
  await refreshMedical(page);
  await expect(inbox).toBeEmpty();
  await expect(inbox).toBeHidden();
  await expect(page.getByText("Player reports unavailable.", { exact: true })).toBeVisible();
  expect(writes).toEqual([]);
});

test("Inbox keeps an opening report through same-account hydration but not an account change", async ({ page }) => {
  const person = { playerName: "Alex Morganfield", playerId, state: "reviewed", date: day };
  let queueReads = 0, release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route("**/api/medical?view=wellness-body-reader*", async route => {
    if (!new URL(route.request().url()).searchParams.has("player")) {
      queueReads++;
      return route.fulfill({ json: { ok: true, queue: [person] } });
    }
    await hold;
    return route.fulfill({ json: { ok: true, playerId, reports: [entry(day, [knee])] } });
  });
  const { writes } = await openProfile(page, reports, true, "admin");
  await page.locator('[data-medical-ops-tab="signals"]').click();
  const inbox = page.locator('[data-medical-wellness-team="inbox"]');
  const row = inbox.getByRole("button", { name: "Alex Morganfield 16 Dec Reviewed View" });
  await row.click();
  await expect(inbox.getByRole("heading", { name: person.playerName })).toBeVisible();
  const before = queueReads;
  try {
    await page.evaluate(() => {
      const user = { ...window.platformAuthStore.getCurrentUser() };
      window.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user } }));
    });
    await refreshMedical(page);
  } finally {
    release();
  }
  await expect(inbox.locator(".medical-wellness-note")).toContainText(knee.note);
  await expect.poll(() => queueReads).toBeGreaterThan(before);
  await expect(row).toHaveCount(0);
  await page.evaluate(() => window.platformAuthStore.clearCurrentUser());
  await expect(page.locator(".medical-wellness-note")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Inbox forgets a report on tab exit and drops it when only a namesake remains", async ({ page }) => {
  const person = { playerName: "Alex Morganfield", playerId, state: "reviewed", date: day };
  await page.route("**/api/medical?view=wellness-body-reader*", route => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: query.has("player")
      ? { ok: true, playerId, reports: [entry(day, [knee])] }
      : { ok: true, queue: [person] } });
  });
  const { writes } = await openProfile(page, reports, true, "admin");
  const tab = page.locator('[data-medical-ops-tab="signals"]');
  const inbox = page.locator('[data-medical-wellness-team="inbox"]');
  const row = inbox.getByRole("button", { name: "Alex Morganfield 16 Dec Reviewed View" });
  await tab.click();
  await row.click();
  await expect(inbox.locator(".medical-wellness-note")).toContainText(knee.note);
  await page.locator('[data-medical-ops-tab="availability"]').click();
  await tab.click();
  await expect(row).toBeVisible();
  await row.click();
  await expect(inbox.locator(".medical-wellness-note")).toContainText(knee.note);
  person.playerId = "namesake";
  await refreshMedical(page);
  await expect(inbox).toBeEmpty();
  await expect(inbox).toBeHidden();
  expect(writes).toEqual([]);
});

test("Inbox report navigation isolates namesakes and rejects mismatched or revoked reports", async ({ page }) => {
  const person = { playerName: "Alex Morganfield", playerId, state: "reviewed" };
  const queue = [{ ...person, date: "2026-12-12" }, { ...person, date: "2026-12-14", playerId: "other" },
    { ...person, date: day }];
  let revoke = false;
  await page.route("**/api/medical?view=wellness-body-reader*", route => {
    const query = new URL(route.request().url()).searchParams;
    if (!query.has("player")) return route.fulfill({ json: { ok: true, queue } });
    expect(query.get("player")).toBe(playerId);
    if (revoke) return route.fulfill({ status: 403, json: { ok: false } });
    // The older request deliberately returns the wrong day.
    return route.fulfill({ json: { ok: true, playerId, reports: [reports[0]] } });
  });
  const { writes } = await openProfile(page, reports, true, "admin");
  await page.locator('[data-medical-ops-tab="signals"]').click();
  const inbox = page.locator(".medical-wellness-inbox");
  await inbox.getByRole("button", { name: "Alex Morganfield 16 Dec Reviewed View" }).click();
  await expect(inbox.locator(".medical-wellness-note")).toContainText(knee.note);
  await expect(inbox.getByRole("combobox", { name: "Report date" }).locator("option")).toHaveText(["16 Dec 2026", "12 Dec 2026"]);
  await inbox.getByRole("button", { name: "Older report" }).click();
  await expect(inbox.getByText("Could not load player reports.")).toBeVisible();
  await expect(inbox.locator(".medical-wellness-body")).toHaveCount(0);
  revoke = true;
  await inbox.getByRole("button", { name: "Newer report" }).click();
  await expect(page.locator('[data-medical-wellness-team="inbox"]')).toBeEmpty();
  expect(writes).toEqual([]);
});

test("Coincident symptoms retain separate controls and the same player mark", async ({ page }, testInfo) => {
  const symptoms = Array.from({ length: 16 }, (_, i) => ({
    ...knee, id: "00000000-0000-4000-8000-0000000001" + String(i).padStart(2, "0"), intensity: i % 11,
  }));
  const { host, writes } = await openProfile(page, [entry(day, symptoms)]);
  const pins = host.locator(".medical-day-markers button");
  await expect(pins).toHaveCount(symptoms.length);
  for (const width of [1180, 820, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await fits(page);
    const map = host.locator(".medical-day-map");
    await map.scrollIntoViewIfNeeded();
    const errors = await map.evaluate(root => {
      const atlas = root.querySelector(".medical-day-figure").getBoundingClientRect();
      const controls = [...root.querySelectorAll(".medical-day-markers button")];
      const boxes = controls.map(pin => pin.getBoundingClientRect());
      return controls.flatMap((pin, i) => {
        const box = boxes[i];
        const line = pin.querySelector(".medical-day-leader").getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        // The connector midpoint bisects the segment from the number to the mark.
        const targetX = line.left + line.right - x;
        const targetY = line.top + line.bottom - y;
        const overlap = boxes.some((b, j) => i !== j && b.left < box.right && b.right > box.left
          && b.top < box.bottom && b.bottom > box.top);
        return overlap || !pin.contains(document.elementFromPoint(x, y))
          || Math.abs(targetX - (atlas.x + .64 * atlas.width)) > 1
          || Math.abs(targetY - (atlas.y + .68 * atlas.height)) > 1 ? [i + 1] : [];
      });
    });
    expect(errors, "Unreachable or misplaced marks at " + width).toEqual([]);
  }
  await page.screenshot({ path: testInfo.outputPath("coincident.png") });
  await pins.last().click();
  await expect(host.locator(".medical-wellness-sensation-head").last()).toHaveAttribute("aria-pressed", "true");
  await pins.first().press("Enter");
  await expect(host.locator(".medical-wellness-sensation-head").first()).toHaveAttribute("aria-pressed", "true");
  expect(writes).toEqual([]);
});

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
    await expect.poll(() => canvasCoverage(image)).toBeGreaterThan(.15);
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
    await expect(image).toHaveAttribute("data-view", "back");
    await host.getByRole("button", { name: "Open report for 15 Dec 2026" }).click();
    await expect(host.locator(".medical-day-markers button")).toHaveCount(0);
    await expect(host.locator(".medical-wellness-selected")).toContainText("No symptoms reported");
    await host.getByRole("button", { name: "All areas" }).click();
    await expect(host.getByRole("button", { name: "Left knee, 2 reports" })).toBeVisible();
    const heatmap = host.locator("canvas.medical-wellness-heatmap-athlete");
    await expect(heatmap).toHaveAttribute("data-view", "front");
    await rotateFigure(page, heatmap, width <= 820);
    await fits(page);
    await host.getByRole("button", { name: "Open report for 13 Dec 2026" }).click();
    await expect(image).toHaveAttribute("data-view", "back");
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
    const search = page.locator(".medical-inbox-search input");
    await search.fill("Other");
    await expect(button).toHaveCount(0);
    await expect(tab.locator(".medical-inbox-count")).toHaveText("1");
    await search.fill("");
    await page.getByRole("button", { name: "New 1", exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath(`inbox-${width}.png`) });
    await button.click();
    const host = page.locator(".medical-wellness-profile");
    await expect(host.locator(".medical-day-athlete")).toHaveAttribute("data-view", "back");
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
    await expect(button).toContainText("Follow-up · 19 Dec");
    await expect(page.locator(".medical-inbox-filters [aria-pressed=true]")).toHaveText("All 1");
    await page.locator('[data-medical-ops-tab="availability"]').click();
    await expect(date).toHaveValue(selected);
  });
}
