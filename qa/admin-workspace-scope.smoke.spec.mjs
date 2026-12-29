import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

const hubKey = "football-workspace-hub-v3";
const owner = "41000000-0000-4000-8000-000000000001";
const coach = "41000000-0000-4000-8000-000000000002";
const peer = "41000000-0000-4000-8000-000000000003";
const analyst = "41000000-0000-4000-8000-000000000004";
const paused = "41000000-0000-4000-8000-000000000005";
const player = "41000000-0000-4000-8000-000000000006";
const unknown = "41000000-0000-4000-8000-000000000007";

async function openPermissions(page) {
  await page.goto("/?workspace=admin", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady &&
    window.footballScienceCentralState?.isHydrated() &&
    window.platformAuthStore?.getCurrentUser?.()?.title === "QA directory ready");
  await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Permissions" }).click();
  await page.locator('[data-admin-permission-panel="workspace"] > summary').click();
  await expect(page.locator("#adminAccessForm")).toBeVisible();
}

async function fixture(page, baseURL) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { actor } = await installSetPiecesCentralFixture(page);
  actor.id = owner;
  const directory = [
    { ...actor, user_metadata: { ...actor.user_metadata, title: "QA directory ready", department: "Football" } },
    { id: coach, firstName: "Jordan", lastName: "Coach", teamId: "team-ncc-first", department: "Football", role: "coach", status: "active" },
    { id: peer, firstName: "Robin", lastName: "Coach", teamId: "team-ncc-first", department: "Football", role: "coach", status: "active" },
    { id: analyst, firstName: "Sam", lastName: "Analyst", department: "Analysis", role: "analyst", status: "active" },
    { id: paused, firstName: "Former", department: "Football", role: "coach", status: "paused" },
    { id: player, firstName: "Player", department: "Football", role: "guest", status: "active", playerOnly: true },
    { id: unknown, firstName: "Unverified", department: "Football", role: "guest", status: "active", staffIdentityUnknown: true },
  ];
  await page.route("**/api/admin-users**", route => route.fulfill({ json: new URL(route.request().url()).searchParams.has("me")
    ? { ok: true, user: actor, canPreviewWorkspaces: true }
    : { ok: true, roles: ["admin", "coach", "analyst", "scout", "guest"], users: directory } }));
  const server = { revision: 10, writes: [], hub: { workspaceAccess: {
    schedule: { view: ["admin", "coach", "analyst"], edit: ["admin", "coach"] },
    periodization: { view: ["admin", "scout"], edit: ["admin"] },
  } } };
  await page.route("**/api/app-state**", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: {
      ok: true, entries: { [hubKey]: JSON.stringify(server.hub) }, metadata: { [hubKey]: { revision: server.revision } },
    } });
    const body = request.postDataJSON();
    if (body.key !== hubKey) return route.abort();
    expect(request.headers().authorization).toBe("Bearer qa-set-pieces-token-" + owner);
    expect(body.baseRevision).toBe(server.revision);
    server.writes.push(body);
    if (server.denied) return route.fulfill({ status: 403, json: { ok: false, reason: "Permission denied" } });
    server.hub = JSON.parse(body.value);
    return route.fulfill({ json: { ok: true, key: hubKey, value: body.value, metadata: { revision: ++server.revision } } });
  });
  await openPermissions(page);
  const form = page.locator("#adminAccessForm");
  const tab = name => form.getByRole("button", { name, exact: true }).click();
  const schedule = form.locator('[data-permission-level="schedule"]');
  const person = form.getByLabel("Select person", { exact: true });
  const save = async () => {
    const prior = server.writes.length;
    await tab("Save access");
    await expect.poll(() => server.writes.length).toBe(prior + 1);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem("football-data-safety-v1"))?.entries?.[key]?.pendingCentralSync === false, hubKey);
    await expect(page.getByText("Access saved centrally.", { exact: true })).toBeVisible();
  };
  return { server, directory, form, tab, schedule, person, save };
}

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

test("Departments apply only to selected active Staff and remain bound to people after a profile change", async ({ page, baseURL }) => {
  const { server, directory, form, tab, schedule, person, save } = await fixture(page, baseURL);
  await tab("Departments");
  await form.getByLabel("Select department", { exact: true }).selectOption({ label: "Football" });
  const member = id => form.locator(`[data-permission-member="${id}"]`);
  await expect(form.locator("[data-permission-member]")).toHaveCount(2);
  await expect(member(coach)).toBeChecked();
  await expect(member(peer)).toBeChecked();
  await member(peer).uncheck();
  await schedule.selectOption("none");
  await tab("People");
  for (const id of [owner, paused, player, unknown]) await expect(person.locator(`option[value="${id}"]:enabled`)).toHaveCount(0);
  await person.selectOption(coach);
  await expect(schedule).toHaveValue("none");
  await person.selectOption(peer);
  await expect(schedule).toHaveValue("inherit");
  expect(server.writes).toEqual([]);
  await save();
  const policy = { [coach]: { role: "coach", level: "none" } };
  expect(server.hub.workspaceAccess.schedule.people).toEqual(policy);
  expect(server.hub.workspaceAccess.schedule.edit).toContain("coach");
  directory.find(user => user.id === coach).department = "Analysis";
  directory.find(user => user.id === analyst).department = "Football";
  await openPermissions(page);
  await tab("People");
  await person.selectOption(coach);
  await expect(schedule).toHaveValue("none");
  await person.selectOption(analyst);
  await expect(schedule).toHaveValue("inherit");
  expect(server.hub.workspaceAccess.schedule.people).toEqual(policy);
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

test("On mobile an individual override can be removed without granting protected workspaces", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { server, form, tab, schedule, person, save } = await fixture(page, baseURL);
  await tab("People");
  await person.selectOption(peer);
  await expect(schedule).toHaveValue("inherit");
  for (const id of ["admin", "staff", "transfer-room", "medical-team", "session-planner", "idp"]) {
    await expect(form.locator(`[data-permission-level="${id}"]:enabled`)).toHaveCount(0);
  }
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
