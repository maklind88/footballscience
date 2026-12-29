import { expect, test } from "@playwright/test";
import { fixture, openPermissions, owner, coach, peer, analyst, paused, player, unknown, hubKey } from "./helpers/admin-permission-fixture.mjs";
test.use({ serviceWorkers: "block" });

test("Workspace roles retain unsaved selections and preserve other roles and modules on save", async ({ page, baseURL }) => {
  const { server, form, tab, schedule, save } = await fixture(page, baseURL);
  const role = form.getByLabel("Select role", { exact: true });
  await expect(role).toHaveValue("coach");
  await expect(schedule).toHaveValue("edit");
  await schedule.selectOption("none");
  await role.selectOption("analyst");
  await expect(schedule).toHaveValue("view");
  await expect(schedule.locator('option[value="edit"]:enabled')).toHaveCount(0);
  await tab("People");
  await tab("Roles");
  await role.selectOption("coach");
  await expect(schedule).toHaveValue("none");
  expect(server.writes).toEqual([]);
  await save();
  const { workspaceAccess } = server.hub;
  expect(workspaceAccess.schedule).toMatchObject({ view: ["admin", "analyst"], edit: ["admin"] });
  expect(workspaceAccess.periodization).toMatchObject({ view: ["admin", "scout"], edit: ["admin"] });
});

test("A verified department includes future staff while profile text alone never grants access", async ({ page, baseURL }) => {
  const { server, directory, form, tab, person, save } = await fixture(page, baseURL);
  await tab("Departments");
  await form.getByLabel("Select department", { exact: true }).selectOption({ label: "Football" });
  const key = await form.locator("[data-permission-audience]").inputValue();
  await expect(form.locator("[data-permission-member]")).toHaveCount(2);
  await expect(form.locator("[data-permission-member]")).toContainText(["Confirm on save", "Confirm on save"]);
  await expect(form.getByRole("checkbox")).toHaveCount(0);
  const period = form.locator('[data-permission-level="periodization"]');
  const actual = form.locator('[data-permission-row="periodization"] .permission-effective');
  await period.selectOption("view");
  await form.locator(`[data-permission-member="${peer}"]`).click();
  await expect(person).toHaveValue(peer);
  await expect(period).toHaveValue("inherit");
  await expect(actual).toHaveText("View");
  await period.selectOption("none");
  await tab("People");
  for (const id of [owner, paused, player, unknown]) await expect(person.locator(`option[value="${id}"]:enabled`)).toHaveCount(0);
  await person.selectOption(coach);
  await expect(period).toHaveValue("inherit");
  await expect(period.locator("option:checked")).toHaveText("Inherit");
  await expect(actual).toHaveText("View");
  await person.selectOption(peer);
  await expect(period).toHaveValue("none");
  expect(server.writes).toEqual([]);
  await save();
  const policy = { [peer]: { role: "coach", level: "none" } };
  expect(server.hub.workspaceAccess.periodization.people).toEqual(policy);
  expect(server.hub.workspaceAccess.periodization.departments).toEqual({ [key]: { level: "view", members: [coach, peer] } });
  expect(server.hub.workspaceAccess.schedule.edit).toContain("coach");
  directory.find(user => user.id === coach).department = "Analysis";
  directory.find(user => user.id === analyst).department = "Football";
  const joiner = "41000000-0000-4000-8000-000000000008";
  directory.push({ ...directory.find(user => user.id === coach), id: joiner, firstName: "New", staffDepartment: key });
  await openPermissions(page);
  await tab("People");
  await person.selectOption(coach);
  await expect(period).toHaveValue("inherit");
  await expect(actual).toHaveText("View");
  await expect(form.locator('[data-permission-row="periodization"]')).toContainText("Department · Football");
  await person.selectOption(analyst);
  await expect(actual).toHaveText("Hidden");
  await person.selectOption(joiner);
  await expect(actual).toHaveText("View");
  await person.selectOption(peer);
  await expect(actual).toHaveText("Hidden");
  expect(server.hub.workspaceAccess.periodization.people).toEqual(policy);
  await tab("Departments");
  await form.locator("[data-permission-audience]").selectOption(key);
  await expect(form.locator(`[data-permission-member="${coach}"]`)).toContainText("Profile differs");
  await expect(form.locator(`[data-permission-member="${joiner}"]`)).toContainText("Automatic");
  await form.locator('[data-permission-confirm="periodization"]').click();
  await form.locator("[data-permission-review]").click();
  await expect(form.locator(".permission-changes")).toContainText("Jordan Coach, Robin Coach, Sam Analyst");
  await expect(form.locator(".permission-changes")).not.toContainText("New Coach");
  await tab("Discard");
  await expect(form.locator('[data-permission-confirm="periodization"]')).toBeVisible();
  expect(server.writes).toHaveLength(1);
});

test("A role shows account exceptions, direct navigation, review and undo without a write", async ({ page, baseURL }) => {
  const { form, schedule, tab, person, server } = await fixture(page, baseURL);
  await form.locator('[data-permission-inspect="schedule"]').click();
  await form.locator(`[data-permission-person="${coach}"]`).click();
  await expect(person).toHaveValue(coach);
  await schedule.selectOption("none");
  await tab("Roles");
  const row = form.locator(".permission-row").filter({ has: page.locator('[data-permission-level="schedule"]') });
  await expect(row).toContainText("1 exception");
  await form.locator('[data-permission-inspect="schedule"]').click();
  const roster = form.locator(".permission-breakdown");
  await expect(roster.locator("li").filter({ hasText: "Jordan" })).toContainText("Hidden");
  await expect(roster.locator("li").filter({ hasText: "Robin" })).toContainText("Edit");
  await form.locator("[data-permission-review]").click();
  await expect(form.locator(".permission-changes")).toContainText("Jordan");
  await form.locator("[data-permission-undo]").click();
  await expect(form.getByRole("button", { name: "Save access" })).toBeDisabled();
  await expect(row).not.toContainText("exception");
  expect(server.writes).toEqual([]);
});

test("Schedule restrictions apply to the individual Academy editor, without changing Academy rules", async ({ page, baseURL }) => {
  const { server, form, tab, schedule, person, save } = await fixture(page, baseURL);
  const panel = page.locator("#adminAcademyAccessForm");
  await tab("People");
  await person.selectOption(coach);
  await schedule.selectOption("none");
  const academy = form.locator(".permission-row").filter({ has: page.locator("[data-permission-academy]") });
  await expect(academy).toContainText("Requires Schedule access");
  await expect(academy.locator(".permission-effective")).toHaveText("Hidden");
  await save();
  await form.locator("[data-permission-academy]").click();
  await expect(panel).toBeVisible();
  await expect(panel.locator("[data-academy-access-row]").filter({ hasText: "Jordan" })).toContainText("Requires Schedule");
  await expect(panel.locator(`[data-academy-access-user="${peer}"]`)).toBeEnabled();
  expect(server.hub.workspaceAccess.academy.users).toEqual({});
  expect(server.writes).toHaveLength(1);
});

test("A denied central write never shows a central receipt", async ({ page, baseURL }) => {
  const { server, tab, schedule } = await fixture(page, baseURL);
  server.denied = true;
  await schedule.selectOption("none");
  await tab("Save access");
  await expect(page.getByText(/Server confirmation pending/)).toBeVisible();
  await expect(page.getByText("Access saved centrally.", { exact: true })).toHaveCount(0);
  expect(server.hub.workspaceAccess.schedule.edit).toContain("coach");
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem("football-data-safety-v1")).entries[key].pendingCentralSync, hubKey)).toBe(true);
});

test("On mobile staff rules can be managed and an override removed without granting owner access", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { server, form, tab, schedule, person, save } = await fixture(page, baseURL);
  await tab("People");
  await person.selectOption(peer);
  await expect(schedule).toHaveValue("inherit");
  for (const id of ["admin", "staff", "season-review"]) {
    await expect(form.locator(`[data-permission-level="${id}"]:enabled`)).toHaveCount(0);
  }
  for (const id of ["medical-team", "session-planner", "idp", "transfer-room"]) {
    await expect(form.locator(`[data-permission-level="${id}"]`)).toHaveValue("inherit");
  }
  await expect(form.locator('[data-permission-level="medical-team"] option[value="edit"]')).toHaveCount(0);
  await schedule.selectOption("view");
  await expect.poll(() => form.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(server.writes).toEqual([]);
  await save();
  expect(server.hub.workspaceAccess.schedule.people).toEqual({ [peer]: { role: "coach", level: "view" } });
  await openPermissions(page);
  await tab("People");
  await person.selectOption(peer);
  await expect(schedule).toHaveValue("view");
  await schedule.selectOption("inherit");
  await save();
  // The server preserves omitted fields for compatibility with older clients.
  expect(server.hub.workspaceAccess.schedule.people).toEqual({});
  expect(server.hub.workspaceAccess.schedule.edit).toContain("coach");
});
