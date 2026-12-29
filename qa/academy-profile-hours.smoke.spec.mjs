import { test, expect } from "@playwright/test";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";
import { qaCoach } from "./helpers/set-pieces-central-fixture.mjs";
import { formatHours } from "../src/modules/academy/academy-hours.mjs";

const squad = "football-player-profiles-v1";
const hub = "football-workspace-hub-v3";
const booked = { status: "scheduled", reason: "" };
const days = {
  "2027-01-05": { ...booked, hours: { start: "09:00", end: "11:30" } },
  "2027-02-02": booked,
  "2027-02-03": booked,
  "2027-02-08": booked,
};
const guest = { id: "pbr-guest", name: "First Guest", rosterType: "guest", countsInSquad: false };
const profiles = {
  schemaVersion: 3, rosterVersion: "qa-pbr", selectedPlayerId: guest.id,
  players: [guest, { ...guest, id: "other", name: "Second Guest" }],
  academy: { members: [{ playerId: guest.id, from: "2027-01-05", days }] },
  academyMeals: { rule: "technical-staff-meeting", timeZone: "America/New_York", windows: {
    "2027-02-02": { start: "08:00", end: "13:00" },
    "2027-02-08": { start: "08:30", end: "13:00" },
  } },
};
const access = level => JSON.stringify({ workspaceAccess: {
  academy: { version: 1, view: ["coach"], edit: [], users: { [qaCoach.id]: level } },
} });

async function openGuest(page, level = "view") {
  const store = {
    [squad]: JSON.stringify(profiles), [hub]: access(level),
    "football-schedule-v1": JSON.stringify({
      selectedDate: "2027-02-02", importVersion: "ncc-2026-numbers-v1",
      events: Object.keys(days).map(date => ({ date, id: date, type: "training", time: "10:30", title: "Training" })),
    }),
  };
  const server = await useSessionsCentralFixture(page, {}, store);
  await page.clock.setFixedTime(new Date("2027-02-04T20:00:00Z"));
  await page.goto("/?workspace=player-profiles", { waitUntil: "domcontentloaded" });
  const toggle = page.locator("[data-squad-temporary-toggle]");
  await expect(toggle).toBeVisible({ timeout: 25_000 });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await page.locator('[data-player-profile-select="pbr-guest"]').click();
  await expect(page.locator("#playerProfileEditForm")).toBeVisible();
  return {
    summary: page.getByRole("region", { name: "PBR hours" }),
    refresh: async (key, raw) => {
      server.updateSupportingEntry(key, raw);
      expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), key)).toBe(true);
    },
  };
}

test("Academy profile shows separate completed and scheduled hours and refreshes safely inside the editor", async ({ page }, testInfo) => {
  const { summary, refresh } = await openGuest(page);
  const value = label => summary.locator("dl > div").filter({ hasText: label }).locator("dd");
  await expect(value("February 2027")).toHaveText(formatHours(300));
  await expect(value("Year to date")).toHaveText(formatHours(450));
  await expect(value("Planned this month")).toHaveText(formatHours(270));
  await expect(summary).toContainText("Review 1 day with missing times");
  for (const width of [1200, 390]) {
    await page.setViewportSize({ width, height: 860 });
    await expect.poll(() => summary.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await summary.screenshot({ path: testInfo.outputPath(`pbr-profile-${width}.png`) });
  }
  await page.setViewportSize({ width: 1200, height: 860 });
  const input = page.locator('#playerProfileEditForm [name="name"]');
  await input.focus();
  const changed = structuredClone(profiles);
  changed.academyMeals.windows["2027-02-02"].end = "12:45";
  await refresh(squad, JSON.stringify(changed));
  await expect(value("February 2027")).toHaveText(formatHours(285));
  await refresh(hub, access("none"));
  await expect(summary).toHaveCount(0);
  await expect(input).toBeFocused();
});

test("a hidden role cannot see PBR hours even with an unfiltered copy of the roster", async ({ page }) => {
  const { summary } = await openGuest(page, "none");
  await expect(summary).toHaveCount(0);
  await expect(page.locator("[data-squad-academy-hours]")).toBeEmpty();
});

test("other training guests and restricted Academy records never expose profile hours", async ({ page }) => {
  const { summary, refresh } = await openGuest(page);
  await expect(summary).toBeVisible();
  await page.locator("[data-player-profile-modal-close]").click();
  await page.locator('[data-player-profile-select="other"]').click();
  await expect(page.locator("#playerProfileEditForm")).toBeVisible();
  await expect(summary).toHaveCount(0);
  await page.locator("[data-player-profile-modal-close]").click();
  await page.locator('[data-player-profile-select="pbr-guest"]').click();
  await expect(summary).toBeVisible();
  await refresh(squad, JSON.stringify({ ...profiles, academyRestricted: true }));
  await expect(summary).toHaveCount(0);
});
