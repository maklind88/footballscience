import { expect, test } from "@playwright/test";
import { fixture, openPermissions, coach, peer, analyst } from "./helpers/admin-permission-fixture.mjs";
import { adjustableWorkspaces } from "../src/core/workspace-person-access.mjs";
import { applyPermissionChanges, matchesAccessReceipt, createPermissionModel } from "../src/modules/admin/admin-permission-model.mjs";

test.use({ serviceWorkers: "block" });

const choose = (form, id) => form.locator(`[data-permission-level="${id}"]`);
const row = (form, id) => form.locator(`[data-permission-row="${id}"]`);
const effective = (form, id) => row(form, id).locator(".permission-effective");

test("All managed Staff modules have a row, including More and independent tools", async ({ page, baseURL }) => {
  const { form, server } = await fixture(page, baseURL);
  for (const id of [...adjustableWorkspaces, "admin", "season-review"]) {
    await expect(row(form, id)).toHaveCount(1);
  }
  for (const id of ["admin", "season-review", "staff", "lift"]) {
    await expect(choose(form, id)).toHaveCount(0);
    await expect(row(form, id).locator(".permission-locked")).toBeVisible();
  }
  await expect(row(form, "transfer-room")).toContainText("requires selection in Transfer Room");
  await expect(choose(form, "transfer-room")).toHaveValue("default");
  await expect(effective(form, "scouting")).toHaveText("Hidden");
  await expect(effective(form, "session-planner")).toHaveText("Edit");
  await expect(choose(form, "medical-team").locator("option[value=edit]")).toHaveCount(0);
  await choose(form, "session-planner").selectOption("view");
  const filter = form.getByRole("searchbox", { name: "Find a module" });
  await filter.fill("scout");
  await expect(form.locator("[data-permission-row]")).toHaveCount(1);
  await expect(row(form, "scouting")).toBeVisible();
  await filter.press("Enter");
  await filter.clear();
  await expect(choose(form, "session-planner")).toHaveValue("view");
  await expect(form.locator("[data-permission-review]")).toContainText("1 change");
  await form.locator("[data-permission-discard]").click();
  expect(server.writes).toHaveLength(0);
});

test("Role denials and personal exceptions survive reload and reset without altering other modules", async ({ page, baseURL }) => {
  const { server, form, tab, person, save } = await fixture(page, baseURL);
  await choose(form, "session-planner").selectOption("none");
  await choose(form, "scouting").selectOption("view");
  await choose(form, "home").selectOption("view");
  await choose(form, "exercise-library").selectOption("none");
  await tab("People");
  await person.selectOption(coach);
  await expect(effective(form, "session-planner")).toHaveText("Hidden");
  await choose(form, "session-planner").selectOption("edit");
  await choose(form, "scouting").selectOption("none");
  await tab("Roles");
  await expect(row(form, "scouting")).toContainText("1 exception");
  await form.locator("[data-permission-review]").click();
  await expect(form.locator(".permission-changes li")).toHaveCount(6);
  await save();
  const saved = server.hub.workspaceAccess;
  expect(saved["session-planner"].rules).toEqual({ roles: { coach: "none" }, people: { [coach]: { role: "coach", level: "edit" } } });
  expect(saved.scouting.rules).toEqual({ roles: { coach: "view" }, people: { [coach]: { role: "coach", level: "none" } } });
  expect(saved.home.rules.roles.coach).toBe("view");
  expect(saved["exercise-library"].rules.roles.coach).toBe("none");
  await openPermissions(page);
  await tab("People");
  await person.selectOption(coach);
  await expect(choose(form, "scouting")).toHaveValue("none");
  await expect(effective(form, "session-planner")).toHaveText("Edit");
  await choose(form, "scouting").selectOption("inherit");
  await person.selectOption(peer);
  await expect(effective(form, "session-planner")).toHaveText("Hidden");
  await expect(effective(form, "scouting")).toHaveText("View");
  await tab("Roles");
  await choose(form, "scouting").selectOption("default");
  await save();
  expect(server.hub.workspaceAccess.scouting.rules).toEqual({ roles: {}, people: {} });
  expect(server.hub.workspaceAccess["session-planner"]).toEqual(saved["session-planner"]);
  expect(server.writes).toHaveLength(2);
});

test("Department edits constrain mixed roles and save selected personal rules with Academy on mobile", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { directory, form, server, tab, save } = await fixture(page, baseURL);
  Object.assign(directory.find(user => user.id === analyst), { department: "Football", teamId: "team-ncc-first" });
  await openPermissions(page);
  await tab("Departments");
  await form.getByLabel("Select department", { exact: true }).selectOption({ label: "Football" });
  await expect(form.locator("[data-permission-member]:checked")).toHaveCount(3);
  await expect(row(form, "session-planner")).toContainText("1 limited to View");
  await expect(choose(form, "session-planner").locator("option[value=edit]:enabled")).toHaveCount(0);
  await expect(row(form, "medical-team")).toContainText("2 of 3 eligible");
  await form.locator(`[data-permission-member="${peer}"]`).uncheck();
  await choose(form, "medical-team").selectOption("none");
  await choose(form, "gameplan").selectOption("view");
  await choose(form, "academy").selectOption("view");
  await expect.poll(() => form.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await save();
  const access = server.hub.workspaceAccess;
  expect(access["medical-team"].rules.people).toEqual({ [coach]: { role: "coach", level: "none" } });
  expect(access.gameplan.rules.people).toEqual({
    [coach]: { role: "coach", level: "view" }, [analyst]: { role: "analyst", level: "view" },
  });
  expect(access.academy.users).toEqual({ [coach]: "view" });
  expect(access.academy.version).toBe(1);
});

test("A changed module invalidates the draft and stale receipts cannot confirm a role or a reset", async () => {
  const original = { roles: { coach: "view" }, people: {} };
  const config = { idp: { rules: original } };
  const model = createPermissionModel({ roles: ["coach"], users: [], config, workspaces: [{ id: "idp" }], label: role => role });
  model.record("idp", "none");
  const newer = { idp: { rules: { roles: { coach: "edit" }, people: {} } } };
  expect(model.validate(newer)).toContain("Permissions changed");
  for (const setting of ["none", "default"]) {
    model.record("idp", setting);
    const changes = Array.from(model.draft.changes.values());
    expect(changes).toHaveLength(1);
    expect(matchesAccessReceipt(JSON.stringify({ workspaceAccess: config }), changes)).toBe(false);
    const updated = applyPermissionChanges(config, changes);
    expect(matchesAccessReceipt(JSON.stringify({ workspaceAccess: updated }), changes)).toBe(true);
    expect(original.roles.coach).toBe("view");
  }
});

test("Sessions caps Library access, and the narrow search and expanded list keep edits local", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const { form, tab, server } = await fixture(page, baseURL);
  const sessions = choose(form, "session-planner");
  const library = choose(form, "exercise-library");
  await sessions.selectOption("view");
  await expect(effective(form, "exercise-library")).toHaveText("View");
  await expect(library.locator("option[value=edit]:enabled")).toHaveCount(0);
  await sessions.selectOption("none");
  await expect(effective(form, "exercise-library")).toHaveText("Hidden");
  await expect(library.locator("option[value=view]:enabled")).toHaveCount(0);
  await sessions.selectOption("default");
  await library.selectOption("edit");
  await sessions.selectOption("view");
  await expect(form.getByRole("alert")).toContainText("Check Sessions access");
  await expect(form.getByRole("button", { name: "Save access" })).toBeDisabled();
  await library.selectOption("default");
  const filter = form.getByRole("searchbox", { name: "Find a module" });
  await filter.pressSequentially("exercise");
  await filter.press("Enter");
  await expect(filter).toBeFocused();
  await expect(form.locator("[data-permission-row]")).toHaveCount(1);
  await row(form, "exercise-library").getByRole("button", { name: /Show staff/ }).click();
  await expect(form.locator(".permission-breakdown li")).toHaveCount(2);
  await expect.poll(() => form.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await form.locator("[data-permission-review]").click();
  await expect(form.locator(".permission-changes")).toContainText("Default (Edit) → View");
  await tab("Discard");
  expect(server.writes).toHaveLength(0);
});
