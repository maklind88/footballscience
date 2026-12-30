import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 1384, height: 825 }, deviceScaleFactor: 2 });

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
});

// scrollWidth alone misses the case where WebKit wraps just the final letter.
function textLines(element) {
  const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const tops = new Set();
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    if (!node.data.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.width > 0) tops.add(Math.round(rect.top));
    }
  }
  return tops.size;
}

test("Schedule keeps short activity names intact while long titles still wrap", async ({ page }) => {
  const names = ["Training", "IDP", "Lift", "Benchmarking", "Staff Conference",
    "A deliberately long activity title that needs more than one line even on a large screen"];
  await page.clock.setFixedTime(new Date("2026-12-04T16:00:00Z"));
  await page.addInitScript(titles => {
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      viewMode: "planner", selectedDate: "2026-12-04", selectedYear: 2026, selectedMonthIndex: 11,
      importVersion: "ncc-2026-numbers-v1",
      events: titles.map((title, i) => ({
        id: "label-" + i, title, type: ["training", "idp", "lift"][i] || "other",
        date: i < 3 ? "2026-12-01" : "2026-12-0" + i,
      })),
    }));
  }, names);
  await page.goto("/?workspace=schedule");
  await page.waitForFunction(() => window.__footballScienceAppReady);
  for (const width of [1384, 390]) {
    await page.setViewportSize({ width, height: 825 });
    const labels = page.locator('.schedule-planner-event-chip[data-planner-event-id^="label-"] strong');
    await expect(labels).toHaveCount(names.length);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (const [index, name] of names.entries()) {
      const label = page.locator('[data-planner-event-id="label-' + index + '"] strong');
      await expect(label).toHaveText(name);
      await expect(label).toBeVisible();
      const lines = expect.poll(() => label.evaluate(textLines), { message: name + " at " + width });
      if (index === names.length - 1) await lines.toBeGreaterThan(1);
      else if (width >= 1000 || index < 3) await lines.toBe(1);
      expect(await label.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    }
  }
});

test("Staff indicators reserve their own width before the label is laid out", async ({ page }) => {
  // Exercise the actual styles even when a fixture has no check-in or pending clip.
  await page.route("**/label-fixture", route => route.fulfill({ contentType: "text/html", body: `<!doctype html>
    <link rel="stylesheet" href="/styles.css">
    <link rel="stylesheet" href="/platform-theme-foundation.css">
    <link rel="stylesheet" href="/squad-roster-table.css">
    <link rel="stylesheet" href="/src/modules/medical/medical-clinical-roster.css">
    <link rel="stylesheet" href="/src/modules/idp/idp.css">
    <link rel="stylesheet" href="/src/modules/schedule/schedule.css">
    <div class="platform-player-profiles-view"><div class="squad-table"><div class="squad-idp-cell">
      <span class="squad-idp-work-status">On track</span></div></div></div>
    <div id="medicalTeamWorkspace"><div class="medical-position-overview has-checkins">
      <button class="medical-availability-checkin"><span>Check in</span></button></div></div>
    <div class="idp-shell"><div class="idp-overview-status">
      <button class="idp-status-pill" data-idp-clip-status>New clips to review</button></div></div>
    <div class="platform-schedule-view"><span class="schedule-week-activity">Training</span></div>` }));
  await page.goto("/label-fixture");
  for (const [selector, pseudo] of [
    [".squad-idp-work-status", "::before"], [".medical-availability-checkin", "::after"],
    [".idp-status-pill", "::after"], [".schedule-week-activity", "::before"],
  ]) {
    const item = page.locator(selector);
    await expect(item).toBeVisible();
    const marker = await item.evaluate((el, side) => {
      const style = getComputedStyle(el, side);
      return { width: parseFloat(style.width), height: parseFloat(style.height), ratio: style.aspectRatio };
    }, pseudo);
    expect(marker.width).toBeGreaterThan(0);
    expect(marker.width).toBeCloseTo(marker.height, 1);
    expect.soft(marker.ratio, selector).toBe("1 / 1");
    expect.soft(await item.evaluate(textLines), selector).toBe(1);
  }
});
