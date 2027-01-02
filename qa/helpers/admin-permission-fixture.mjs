import { expect } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./set-pieces-central-fixture.mjs";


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
    { id: coach, firstName: "Jordan", lastName: "Coach", teamId: "team-ncc-first", department: "Football", role: "coach", status: "active", lastSignInAt: "2026-11-09T09:32:00Z" },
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

export { fixture, openPermissions, owner, coach, peer, analyst, paused, player, unknown, hubKey };
