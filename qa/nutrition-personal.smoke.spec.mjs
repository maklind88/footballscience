import { test, expect } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import contract from "../api/_lib/nutrition-contract.js";
import { newWeek, dayDraft, publicDay, planKey } from "../src/modules/nutrition/nutrition-state.mjs";
import { weekDays } from "../src/modules/nutrition/nutrition-dates.mjs";

const date = "2027-01-13";
const id = "player-test";
const key = planKey(id, date);
const roster = [{ id, name:"Test Athlete", number:"17" }, { id:"other", name:"Team Athlete", number:"8" }];

async function fixture(page, linked = false) {
  const { server } = await installSdpAppFixture(page, { role:"admin" });
  const live = newWeek();
  const menu = { d:{}, p:{}, plans:{ [key]:{ live, ack:true } }, t:{}, b:null, saved:[], foods:[],
    profiles:{ [id]:{ diet:"Private preference", notes:"Never share", allergy:"", source:"", focus:"", alternative:"", review:"" } } };
  for (const [i, iso] of weekDays(date).entries()) {
    menu.d[iso] = dayDraft(menu, iso, () => ({}));
    menu.d[iso].m = { 0:["07:30", "Club", "Team breakfast", "", 1], 1:["12:00", "Club", "Team lunch", "", 1] };
    menu.p[iso] = publicDay(menu, iso, () => ({}));
    live[i][1] = ["12:15", "Reception", "Personal lunch", "Pickup", "One bowl", ""];
  }
  expect(contract.validDocument(menu)).toBe(true);
  const state = { ok:true, data:menu, version:1, today:date, roster: structuredClone(roster),
    actorId:server.actor.id, teamId:"22222222-3333-4444-8555-666666666666" };
  state.roster[0].linked = linked;
  const writes = [];
  await page.route("**/api/nutrition**", async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      writes.push(body);
      const { data, archive } = body;
      if (archive) {
        if (archive.action === "archive") {
          delete state.data.plans[key];
          state.roster[0].archives = [{ id: "44444444-3333-4444-8555-666666666666", weeks: [weekDays(date)[0]], archivedOn: date }];
        } else {
          delete state.roster[0].archives;
        }
        state.version++;
        return route.fulfill({ json:state });
      }
      expect(contract.validDocument(data)).toBe(true);
      expect(contract.validChanges(state.data, data, roster)).toBe(true);
      state.data = data;
      state.version++;
    }
    return route.fulfill({ json:state });
  });
  await page.goto("/?workspace=nutrition");
  await waitForStorageHealthApp(page);
  const pane = page.locator("#fs-nutrition-suite");
  const click = async name => {
    await pane.getByRole("button", { name, exact:typeof name === "string" }).click();
    await expect(pane).not.toHaveAttribute("aria-busy", "true");
  };
  await click("Player Plans");
  return { click, pane, state, writes };
}

for (const width of [1440, 390]) {
  test("Private week, draft preview, repeat and team-only player at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height:900 });
    const { pane, click, state } = await fixture(page);
    const fits = () => expect.poll(() => pane.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    const table = pane.locator(".plan-table");
    const view = pane.locator(".meal-projection");
    await expect(table).toContainText("Personal lunch");
    await expect(table).toContainText("Team breakfast");
    await expect(table.locator(".flag.for-you")).toHaveCount(7);
    await expect(pane.locator("[data-act=planMeals]")).toHaveAttribute("aria-pressed", "false");
    await expect(table).not.toContainText("Team lunch");
    await fits();
    await click("Personal only");
    await expect(table).not.toContainText("Team breakfast");
    await click(/Edit personal Lunch for Wednesday/);
    await click("Cancel");
    await expect(table).toBeVisible();
    await expect(table).not.toContainText("Team breakfast");
    await click("Personal only");
    await expect(table).toContainText("Team breakfast");
    await click(/Edit personal Lunch for Wednesday/);
    await pane.locator('[name="ptitle"]').fill("New lunch <private>");
    await pane.locator('[name="pplace"]').fill("Hotel");
    await expect(view).toContainText("New lunch <private>");
    await expect(view).toContainText("Hotel");
    await expect(view).not.toContainText("Private preference");
    await expect(view).not.toContainText("Never share");
    await click("In app now");
    await expect(view).toContainText("Personal lunch");
    await expect(view).not.toContainText("Hotel");
    await click("Draft");
    await expect(view).toContainText("New lunch <private>");
    await pane.locator(".repeat-days summary").click();
    await pane.locator('[name="also:2027-01-15"]').check();
    await fits();
    expect(state.version).toBe(1);
    await click("Save to draft");
    const week = state.data.plans[key];
    expect(week.draft[2][1][2]).toBe("New lunch <private>");
    expect(week.draft[4][1][2]).toBe("New lunch <private>");
    expect(week.draft[3][1][2]).toBe("Personal lunch");
    expect(week.live[2][1][2]).toBe("Personal lunch");
    await expect(table).toBeVisible();
    await click("Review & share");
    const changed = pane.locator(".review-day");
    await expect(changed).toHaveCount(2);
    await expect(changed.first()).toContainText("New lunch <private>");
    await expect(changed.first()).toContainText("Hotel");
    await expect(changed.first().locator("del")).toHaveText(["Reception", "Personal lunch"]);
    await expect(changed.first()).not.toContainText("Never share");
    await expect(changed.first().locator("private")).toHaveCount(0);
    await fits();
    await click("Cancel");
    await click(/Choose player, Test Athlete/);
    await click(/Team Athlete/);
    await expect(pane.locator(".pbody")).toContainText("Team breakfast");
    await expect(pane.locator(".pbody")).not.toContainText("New lunch");
    await expect(pane.locator("[data-act=planMeals]")).toHaveCount(0);
    await expect(pane.getByRole("button", { name:"Create plan" })).toBeVisible();
    expect(Object.keys(state.data.plans)).toEqual([key]);
    expect(state.version).toBe(2);
    await fits();
  });
}


test("Editing a day returns there on cancel and save, and reuse is opt-in", async ({ page }) => {
  const { pane, click, state } = await fixture(page);
  await click("Day");
  await click("Edit");
  await click("Cancel");
  await expect(pane.getByRole("button", { name: "Day", exact:true })).toHaveAttribute("aria-pressed", "true");
  await click("Edit");
  await pane.locator('[name="ptime"]').fill("13:15");
  await click("Save to draft");
  await expect(pane.getByRole("button", { name: "Day", exact:true })).toHaveAttribute("aria-pressed", "true");
  await click("Next week");
  await expect(pane.getByRole("button", { name:"Use previous week" })).toBeVisible();
  expect(state.data.plans[planKey(id, "2027-01-20")]).toBeUndefined();
  await click("Use previous week");
  const next = state.data.plans[planKey(id, "2027-01-20")];
  expect(next.draft[2][1]).toEqual(["13:15", "Reception", "Personal lunch", "", "One bowl", ""]);
  expect(next.live).toBeUndefined();
  await click("Edit plan dates");
  await expect(pane.locator('[name=repeat]')).not.toBeChecked();
});

test("A linked player’s plan can be archived and then removed from Archive separately", async ({ page }) => {
  const { click, pane, state, writes } = await fixture(page, true);
  const { actorId, teamId } = state;
  const scope = { playerId: id, week: weekDays(date)[0] };
  const table = pane.locator(".plan-table");
  const revoke = "Remove from player archive";
  await expect(table).toContainText("Personal lunch");
  await expect(pane.getByRole("button", { name: "End plan" })).toBeVisible();
  await click("Archive plan");
  await expect(pane.locator("form")).toContainText("shared meal names and times in Archive");
  expect(writes).toHaveLength(0);
  await click("Archive plan");
  await expect(table).toContainText("Team lunch");
  await expect(table).not.toContainText("Personal lunch");
  await expect(pane.locator(".pbody")).toContainText("Archived · " + date);
  expect(writes).toEqual([{ actorId, teamId, version: 1, archive: { ...scope, action: "archive" } }]);
  const batch = state.roster[0].archives[0].id;
  await click(revoke);
  await expect(pane.locator("form")).toContainText("Hide all weeks");
  expect(writes).toHaveLength(1);
  await click(revoke);
  await expect(pane.getByRole("button", { name: revoke })).toHaveCount(0);
  await expect(table).toContainText("Team lunch");
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual({ actorId, teamId, version: 2, archive: { ...scope, action: "revoke", id: batch } });
});
