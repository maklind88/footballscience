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
  const state = { players, schemaVersion: 3, rosterVersion: "qa-pbr", academy: { members }, academyMeals: { rule: "technical-staff-meeting", windows } };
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
  await expect(root.getByText(/Technical Staff Meeting start to lunch end/)).toBeVisible();
  const table = root.getByRole("table", { name: "Monthly PBR hours" });
  const total = table.locator("tfoot");
  await expect(total).toContainText("30h");
  const changeLunch = async () => {
    windows[start].end = "13:15";
    store[squad] = JSON.stringify(state);
    expect(await page.evaluate(key => window.footballScienceCentralState.hydrate({ fresh: true, keys: [key] }), squad)).toBe(true);
  };
  return { root, table, total, requests, action, changeLunch };
}

test("the PBR report drills into an exception, saves one team correction, and exports verified minutes", async ({ page }, info) => {
  const { root, table, total, requests, action } = await setup(page);
  await expect(total).toContainText("25h 30m");
  await expect(root.getByText(/2 entries need times/)).toBeVisible();
  await action("breakdown").first().click();
  await expect(root.locator(".ac-hours-days")).toContainText("08:00–13:00");
  for (const width of [1360, 804, 390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    await expect.poll(() => root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if ([1360, 390].includes(width)) await root.screenshot({ path: info.outputPath("pbr-" + width + ".png") });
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
  expect(file.suggestedFilename()).toBe("Academy-PBR-2027-01.csv");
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

test("a Schedule change at the same Squad revision updates a read-only report", async ({ page }) => {
  const { total, action, requests, changeLunch } = await setup(page, "view");
  await action("breakdown").first().click();
  await expect(action("time")).toHaveCount(0);
  await changeLunch();
  await expect(total).toContainText("31h 30m");
  await expect(action("time")).toHaveCount(0);
  expect(requests).toHaveLength(0);
});
