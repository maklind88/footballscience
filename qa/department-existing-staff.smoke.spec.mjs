import { expect, test } from "@playwright/test";
import { departmentKey } from "../src/core/workspace-person-access.mjs";
import { fixture, openPermissions, coach, peer, analyst } from "./helpers/admin-permission-fixture.mjs";

test.use({ serviceWorkers: "block" });

const team = departmentKey({ clubId: "club-ncc", teamId: "team-ncc-first", department: "Football" });
const other = departmentKey({ clubId: "club-ncc", teamId: "team-u21", department: "Football" });
const verified = "41000000-0000-4000-8000-000000000008";
const grant = { [peer]: { role: "coach", level: "edit" } };
const denial = { [coach]: { role: "coach", level: "none" } };
const setting = (form, id) => form.locator(`[data-permission-level="${id}"]`);
const actual = (form, id) => form.locator(`[data-permission-row="${id}"] .permission-effective`);

async function existingStaff(page, baseURL) {
  const setup = await fixture(page, baseURL);
  const { directory, server, form, tab } = setup;
  Object.assign(directory.find(user => user.id === analyst), {
    teamId: "team-u21", teamName: "U21", department: "Football",
  });
  directory.push({ ...directory.find(user => user.id === coach), id: verified, firstName: "Alex", staffDepartment: team });
  const access = server.hub.workspaceAccess;
  access.schedule.people = grant;
  access.schedule.departments = {
    [team]: { level: "none", members: [] },
    [other]: { level: "view", members: [analyst] },
  };
  access.gameplan = {
    rules: { roles: {}, people: denial },
    departments: {
      [team]: { level: "view", members: [coach] },
      [other]: { level: "none", members: [] },
    },
  };
  server.revision++;
  const before = structuredClone(access);
  await openPermissions(page);
  await tab("Departments");
  const select = form.getByLabel("Select department", { exact: true });
  await select.selectOption(other);
  await tab("People");
  await tab("Roles");
  await tab("Departments");
  await select.selectOption(team);
  await expect(form.locator("[data-permission-member]")).toHaveCount(3);
  for (const id of [coach, peer]) {
    await expect(form.locator(`[data-permission-member="${id}"]`)).toContainText("Confirm on save · 1 exception");
  }
  await expect(form.locator(`[data-permission-member="${verified}"]`)).toContainText("Automatic");
  await expect(form.getByRole("button", { name: "Save access" })).toBeDisabled();
  expect(server.writes).toHaveLength(0);
  expect(server.hub.workspaceAccess).toEqual(before);
  return { ...setup, before };
}

function expectReviewedMemberships(server, before) {
  expect(server.writes).toHaveLength(1);
  const saved = server.hub.workspaceAccess;
  expect(saved.schedule.people).toEqual(grant);
  expect(saved.gameplan.rules.people).toEqual(denial);
  for (const id of ["schedule", "gameplan"]) {
    expect(saved[id].departments).toEqual({
      [team]: { level: before[id].departments[team].level, members: [coach, peer] },
      [other]: before[id].departments[other],
    });
  }
}

test("Saving one department level covers existing staff across its rules and keeps personal grants and denials", async ({ page, baseURL }) => {
  const { form, server, before, save, tab, person } = await existingStaff(page, baseURL);
  await setting(form, "periodization").selectOption("view");
  await form.locator("[data-permission-review]").click();
  const review = form.locator(".permission-changes");
  await expect(review.locator("li")).toHaveCount(3);
  for (const title of ["Period", "Schedule", "Gameplan"]) await expect(review).toContainText(title);
  await expect(review).toContainText("Jordan Coach");
  await expect(review).toContainText("Robin Coach");
  await expect(review).not.toContainText("Sam Analyst");
  expect(server.writes).toHaveLength(0);
  await save();
  expectReviewedMemberships(server, before);
  expect(server.hub.workspaceAccess.periodization.departments).toEqual({
    [team]: { level: "view", members: [coach, peer] },
  });
  await openPermissions(page);
  await tab("People");
  for (const [id, schedule, gameplan] of [[coach, "Hidden", "Hidden"], [peer, "Edit", "View"], [verified, "Hidden", "View"]]) {
    await person.selectOption(id);
    await expect(actual(form, "periodization")).toHaveText("View");
    await expect(actual(form, "schedule")).toHaveText(schedule);
    await expect(actual(form, "gameplan")).toHaveText(gameplan);
    await expect(setting(form, "schedule")).toHaveValue(id === peer ? "edit" : "inherit");
    await expect(setting(form, "gameplan")).toHaveValue(id === coach ? "none" : "inherit");
  }
  await person.selectOption(analyst);
  await expect(actual(form, "periodization")).toHaveText("Hidden");
  expect(server.writes).toHaveLength(1);
});

test("One membership confirmation stages every incomplete rule only for the selected department", async ({ page, baseURL }) => {
  const { form, server, before, save, tab } = await existingStaff(page, baseURL);
  const confirm = form.locator("[data-permission-confirm]").first();
  await confirm.click();
  await form.locator("[data-permission-review]").click();
  await expect(form.locator(".permission-changes li")).toHaveCount(2);
  await tab("Discard");
  await expect(confirm).toBeVisible();
  expect(server.writes).toHaveLength(0);
  expect(server.hub.workspaceAccess).toEqual(before);
  await confirm.click();
  await save();
  expectReviewedMemberships(server, before);
  expect(server.hub.workspaceAccess.periodization.departments).toBeUndefined();
});
