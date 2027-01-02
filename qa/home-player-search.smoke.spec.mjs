import { test, expect } from "@playwright/test";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";
import { qaCoach } from "./helpers/set-pieces-central-fixture.mjs";
import { defaultMedicalPlayers } from "../src/modules/medical/medical-default-roster.mjs";

const profilesKey = "football-player-profiles-v1";
const hubKey = "football-workspace-hub-v3";
const access = level => JSON.stringify({ workspaceAccess: {
  academy: { version: 1, view: ["coach"], edit: [], users: { [qaCoach.id]: level } },
} });
const player = { name: "Samira Ellis", position: "Defender", primaryRole: "LB", number: "71" };
const other = { id: "guest", name: "Zoë Miller", rosterType: "guest", countsInSquad: false, temporaryTo: "2025-12-31" };
const profiles = {
  schemaVersion: 3, rosterVersion: "qa-home", removedPlayerIds: defaultMedicalPlayers.map(p => p.id),
  players: [
    { ...player, id: "first", rosterType: "squad", countsInSquad: true },
    { ...player, id: "academy", rosterType: "academy", countsInSquad: false },
    other,
    { ...other, id: "visitor", name: "Visiting Guest" },
    ...Array.from({ length: 32 }, (_, i) => ({ id: "qa-" + i, name: "Test " + i, rosterType: "squad" })),
  ],
  academy: { members: ["academy", "guest"].map(playerId => ({ playerId, from: "2027-01-05", days: {} })) },
};

async function openSearch(page) {
  const server = await useSessionsCentralFixture(page, {}, {
    [profilesKey]: JSON.stringify(profiles), [hubKey]: access("view"),
  });
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  const input = page.getByRole("combobox", { name: "Search Football Science" });
  await expect(input).toBeVisible({ timeout: 25_000 });
  const dismiss = page.locator("#dashboardModalRoot:not([hidden]) [data-dashboard-news-dismiss]").first();
  if (await dismiss.isVisible()) await dismiss.click();
  await input.click();
  const groups = page.getByRole("group", { name: "Player group" });
  const list = page.getByRole("listbox", { name: "Search results" });
  const players = page.getByRole("group", { name: "Search in" }).getByRole("button", { name: "Players" });
  return { input, list, players, groups, server };
}

test("Home browses the whole roster and opens the correct Academy profile with Enter", async ({ page }, info) => {
  await page.setViewportSize({ width: 1180, height: 763 });
  const { input, list, players, groups } = await openSearch(page);
  await expect(list).not.toContainText(player.name);
  await input.fill("Samira");
  await expect(list.getByRole("option")).toHaveText([/Samira Ellis.*#71.*Squad/, /Samira Ellis.*#71.*Academy/]);
  await input.fill("");
  await players.click();
  await expect(list.getByRole("option")).toHaveCount(35);
  await expect(list).not.toContainText("Visiting Guest");
  await groups.getByRole("button", { name: "Academy 2" }).click();
  await expect(list.getByRole("option")).toHaveText([/Samira Ellis.*Academy/, /Zoë Miller.*Academy/]);
  await page.screenshot({ path: info.outputPath("desktop.png") });
  await input.fill("zoe");
  await expect(list.getByRole("option")).toHaveCount(1);
  await input.fill("#71");
  await expect(input).toBeFocused();
  await input.press("Enter");
  await expect(page.locator("#playerProfileEditForm [name=name]")).toHaveValue(player.name);
  await expect(page.locator("#playerProfileEditForm [name=rosterType]")).toHaveValue("academy");
});

test("Mobile Home can switch groups without losing the query and open the squad profile", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { input, list, players, groups } = await openSearch(page);
  await players.click();
  await input.fill("ellis lb");
  await expect(groups.getByRole("button", { name: "All players 2" })).toHaveAttribute("aria-pressed", "true");
  await expect(list).toBeInViewport({ ratio: .99 });
  expect(await groups.evaluate(group => group.scrollWidth - group.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath("mobile.png") });
  await groups.getByRole("button", { name: "Squad 1" }).click();
  await expect(input).toHaveValue("ellis lb");
  await list.getByRole("option", { name: /Samira Ellis.*Squad/ }).click();
  await expect(page.locator("#playerProfileEditForm [name=rosterType]")).toHaveValue("squad");
});

test("Home cannot use an old Academy result after access is revoked", async ({ page }) => {
  const { input, list, players, groups, server } = await openSearch(page);
  await players.click();
  await groups.getByRole("button", { name: "Academy 2" }).click();
  await input.fill("zoe");
  await expect(list.getByRole("option")).toHaveCount(1);
  server.updateSupportingEntry(hubKey, access("none"));
  expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), hubKey)).toBe(true);
  await expect(list).toBeHidden();
  await expect(page.locator("#workspaceList").getByRole("button", { name: "Academy" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await input.fill("zoe");
  await expect(groups).toBeHidden();
  await expect(list.getByRole("option")).toHaveCount(0);
});

test("A refreshed roster leaves a valid selection intact and drops a restricted Academy list", async ({ page }) => {
  const { input, list, players, server } = await openSearch(page);
  await players.click();
  await input.fill("zoe");
  const refresh = async roster => {
    server.updateSupportingEntry(profilesKey, JSON.stringify(roster));
    expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ keys: [key], fresh: true }), profilesKey)).toBe(true);
  };
  await refresh(profiles);
  await expect(input).toHaveValue("zoe");
  await expect(list.getByRole("option", { name: /Zoë Miller/ })).toBeVisible();
  await refresh({ ...profiles, academyRestricted: true, academy: undefined });
  await expect(list).toBeHidden();
  await expect(input).not.toBeFocused();
});
