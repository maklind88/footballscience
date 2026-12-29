import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";
import { qaCoach } from "./helpers/set-pieces-central-fixture.mjs";

const squad = "football-player-profiles-v1";
const start = "2027-01-04", missing = "2027-01-05", future = "2027-01-08";
const booked = { status: "scheduled", reason: "" };
const people = ["Alex Nelson", "Casey Cole", "Taylor West", "Morgan Rich", "Lou Rivera", "Blair Williams"];
async function setup(page, access = "edit") {
  const players = people.map((name, i) => ({ id: "guest-" + i, name, countsInSquad: false, rosterType: "academy", position: "Midfielder" }));
  const members = players.map(({ id }, i) => ({ playerId: id, from: start, days: {
    [start]: booked, [missing]: i < 2 ? booked : { status: "available", reason: "" }, [future]: booked,
  } }));
  const windows = { [start]: { start: "08:00", end: "13:00" }, [future]: { start: "08:30", end: "12:45" } };
  const state = { players, schemaVersion: 3, rosterVersion: "qa-hours", academy: { members }, academyMeals: { rule: "training-offsets", windows } };
  const store = {
    [squad]: JSON.stringify(state),
    "football-workspace-hub-v3": JSON.stringify({ workspaceAccess: {
      academy: { version: 1, view: ["coach"], edit: ["coach"], users: { [qaCoach.id]: access } },
    } }),
    "football-schedule-v1": JSON.stringify({ selectedDate: start, events: [start, missing, future].map(date =>
      ({ id: date, date, time: "10:15", title: "Training", type: "training" })) }),
  };
  const server = await useSessionsCentralFixture(page, {}, store);
  const requests = [];
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON();
    if (body.key !== squad) return route.fallback();
    requests.push(body);
    server.updateSupportingEntry(squad, body.value);
    return route.fulfill({ json: { ok: true, key: squad, value: body.value, metadata: {
      revision: requests.length + 10, organizationId: "set-pieces-org",
    } } });
  });
  await page.clock.setFixedTime(new Date("2027-01-06T21:00Z"));
  await page.goto("/?workspace=academy", { waitUntil: "domcontentloaded" });
  const root = page.locator("#academyWorkspace");
  const action = name => root.locator('[data-academy="' + name + '"]');
  await expect(action("week")).toHaveAttribute("aria-pressed", "true", { timeout: 25000 });
  await action("hours").click();
  await expect(action("hours")).toHaveAccessibleName("Hours");
  await expect(root.getByRole("heading", { name: "Hours", exact: true })).toBeVisible();
  await expect(root.getByText(/2h 30m before training starts to 1h after it ends/)).toBeVisible();
  const table = root.getByRole("table", { name: "Monthly hours" });
  const total = table.locator("tfoot");
  await expect(total).toContainText("30h");
  const changeTrainingEnd = async (departure = "13:15") => {
    // A new projection at the same revision must preserve the latest saved Squad edits.
    const current = JSON.parse(store[squad]);
    current.academyMeals.windows[start].end = departure;
    store[squad] = JSON.stringify(current);
    expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ fresh: true, keys: [key] }), squad)).toBe(true);
  };
  return { root, table, total, requests, action, changeTrainingEnd };
}

test("the Hours report drills into an exception, saves one team correction, and exports verified minutes", async ({ page }, info) => {
  const { root, table, total, requests, action } = await setup(page);
  await expect(total).toContainText("25h 30m");
  await expect(root.getByText(/2 entries need times/)).toBeVisible();
  await action("breakdown").first().click();
  await expect(root.locator(".ac-hours-days")).toContainText("08:00–13:00");
  for (const width of [1360, 804, 390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    await expect.poll(() => root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if ([1360, 390].includes(width)) await root.screenshot({ path: info.outputPath("hours-" + width + ".png") });
  }
  await page.setViewportSize({ width: 1280, height: 930 });
  await action("time").nth(1).click();
  const modal = root.getByRole("dialog");
  await modal.getByLabel("Arrival").fill("08:15");
  await modal.getByLabel("Departure").fill("07:00");
  await action("save-time").click();
  await expect(modal.getByRole("alert")).toContainText("Departure must be later");
  await modal.getByLabel("Departure").fill("12:45");
  await expect(modal.locator("output")).toHaveText("4h 30m");
  await modal.getByRole("checkbox").check();
  await action("save-time").click();
  await expect(total).toContainText("39h");
  await expect.poll(() => requests.length).toBe(1);
  const members = JSON.parse(requests[0].value).academy.members;
  for (const m of members.slice(0, 2)) expect(m.days[missing].hours).toEqual({ start: "08:15", end: "12:45" });
  expect(members[2].days[missing].hours).toBeUndefined();
  await expect(root.locator(".ac-hours-alert")).toHaveCount(0);
  const downloaded = page.waitForEvent("download");
  await action("csv").click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe("Academy-Hours-2027-01.csv");
  const csv = await readFile(await file.path(), "utf8");
  expect(csv.trim().split("\r\n")).toHaveLength(7);
  expect(csv).toContain('"Alex Nelson","2","570","9.50","570","9.50","0","0","0","4.25"');
  await action("next").click();
  await expect(table.locator("thead")).toContainText("February");
  await expect(total.locator(".ac-hours-count strong")).toHaveText("0h");
  await expect(total.locator("td").last()).toHaveText("39h");
  await action("previous").click();
  await action("time").first().click();
  await action("absent").click();
  await expect(total).toContainText("34h");
  await expect.poll(() => requests.length).toBe(2);
  await action("time").first().click();
  await action("auto-time").click();
  await expect(total).toContainText("39h");
});

test("a player can keep a manual correction and return to the updated Schedule hours", async ({ page }) => {
  const { root, action, changeTrainingEnd, total, requests } = await setup(page);
  await action("breakdown").first().click();
  await action("time").first().click();
  const modal = root.getByRole("dialog");
  await expect(modal.getByLabel("Arrival")).toHaveValue("08:00");
  await expect(modal.getByLabel("Departure")).toHaveValue("13:00");
  await modal.getByLabel("Arrival").fill("08:45");
  await action("save-time").click();
  const first = root.locator(".ac-hours-days li").first();
  await expect(first).toContainText("08:45–13:00");
  await expect(first).toContainText("Adjusted");
  await expect.poll(() => requests.length).toBe(1);
  await changeTrainingEnd();
  await expect(total).toContainText("30h 30m");
  await expect(first).toContainText("08:45–13:00");
  await action("time").first().click();
  await expect(modal).toContainText("Schedule · 08:00–13:15");
  await action("auto-time").click();
  await expect(first).toContainText("08:00–13:15");
  await expect.poll(() => requests.length).toBe(2);
  expect(JSON.parse(requests[1].value).academy.members[0].days[start].hours).toBeUndefined();
  await changeTrainingEnd("13:30");
  await expect(first).toContainText("08:00–13:30");
});

test("a Schedule change at the same Squad revision updates a read-only report", async ({ page }) => {
  const { total, action, requests, changeTrainingEnd } = await setup(page, "view");
  await action("breakdown").first().click();
  await expect(action("time")).toHaveCount(0);
  await changeTrainingEnd();
  await expect(total).toContainText("31h 30m");
  await expect(action("time")).toHaveCount(0);
  expect(requests).toHaveLength(0);
});
