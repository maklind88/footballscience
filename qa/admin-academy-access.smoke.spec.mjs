import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

test.use({ serviceWorkers: "block" });

const hubKey = "football-workspace-hub-v3";
const staff = [
  { id: "coach", role: "coach", firstName: "Agnes", lastName: "Field", teamId: "team-north-carolina-courage" },
  { id: "scout", role: "scout", firstName: "Frédéric", lastName: "Lane" },
  { id: "med", role: "medical", firstName: "Andy", lastName: "Doc" },
  { id: "perf", role: "performance", firstName: "Alma", lastName: "Runner" },
  { id: "player", role: "coach", firstName: "Player", playerOnly: true },
  { id: "away", role: "coach", firstName: "Away", teamId: "team-two" },
  { id: "paused", role: "coach", firstName: "Paused", status: "paused" },
  { id: "analyst", role: "analyst", firstName: "Other" },
].map(person => ({ teamId: "team-ncc-first", status: "active", ...person }));

async function open(page, serverData) {
  const { server } = await installSdpAppFixture(page);
  const admin = { ...server.actor, user_metadata: { ...server.actor.user_metadata, title: "Storage health fixture ready" } };
  await page.route("**/api/admin-users", route => route.fulfill({ json: { ok: true, users: [admin, ...staff] } }));
  await page.route("**/api/audit-log?limit=80", route => route.fulfill({ json: { ok: true, entries: [] } }));
  await page.route("**/api/app-state**", route => {
    const req = route.request();
    const keys = new URL(req.url()).searchParams.get("keys")?.split(",");
    const metadata = () => ({ revision: serverData.revision, organizationId: "set-pieces-org", moduleId: "platform-shell" });
    if (req.method() === "GET") {
      if (keys && !keys.includes(hubKey)) return route.fallback();
      return route.fulfill({ json: {
        ok: true, entries: { [hubKey]: JSON.stringify(serverData.hub) },
        metadata: { [hubKey]: metadata() }, absentKeys: (keys || []).filter(key => key !== hubKey),
      } });
    }
    const body = req.postDataJSON();
    if (body.key !== hubKey) return route.fallback();
    serverData.posts.push(body);
    if (serverData.denied) return route.fulfill({ status: 403, json: { ok: false, reason: "Access denied" } });
    serverData.revision++;
    if (serverData.mismatchedReceipt) {
      return route.fulfill({ json: { ok: true, key: hubKey, value: JSON.stringify(serverData.hub), metadata: metadata() } });
    }
    serverData.hub = JSON.parse(body.value);
    return route.fulfill({ json: { ok: true, key: hubKey, value: body.value, metadata: metadata() } });
  });
  await page.goto("/?workspace=admin", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  const adminArea = page.locator("#adminWorkspace");
  await adminArea.getByRole("button", { name: "Permissions", exact: true }).click();
  const disclosure = adminArea.locator('[data-admin-permission-panel="academy"]');
  await expect(disclosure).toHaveJSProperty("open", false);
  await disclosure.locator("summary").click();
  return adminArea.getByRole("form", { name: "Academy access" });
}

test("Platform admins manage role defaults and individual permissions independently of general workspace settings", async ({ page, browser }) => {
  const db = { hub: { workspaceAccess: { academy: { view: ["admin", "medical"], edit: ["admin"] } } }, revision: 8, posts: [] };
  const panel = await open(page, db);
  const choice = (who, root = panel) => root.locator(`[data-academy-access-user="${who}"]`);
  const role = name => panel.getByRole("combobox", { name: name + " default", exact: true });
  const link = page.locator('#workspaceList [data-open-workspace="academy"]');
  await expect(link).toHaveCount(0);
  await expect(panel.locator("[data-academy-access-user]")).toHaveCount(5);
  await expect(page.locator('[data-admin-access-workspace="academy"]')).toHaveValue("edit");
  await expect(role("Coach")).toHaveValue("edit");
  await expect(role("Scout")).toHaveValue("edit");
  await expect(role("Platform Admin")).toHaveValue("none");
  await expect(role("Medical")).toHaveValue("none");
  await expect(choice("med").locator('[value="edit"]')).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Save Academy access" })).toBeDisabled();
  await role("Coach").selectOption("view");
  await expect(choice("coach").locator("option:checked")).toHaveText("Use role · View");
  await choice("set-pieces-coach").selectOption("edit");
  await choice("med").selectOption("view");
  const search = panel.getByRole("searchbox");
  await search.fill("frederic");
  await expect(choice("scout")).toBeVisible();
  await expect(choice("med")).toBeHidden();
  await choice("scout").selectOption("none");
  await search.clear();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1280, height: 960 });
  await panel.getByRole("button", { name: "Save Academy access" }).click();
  await expect.poll(() => db.posts.length).toBe(1);
  await expect(page.getByText("Academy access saved.", { exact: true })).toBeVisible();
  expect(db.posts[0].baseRevision).toBe(8);
  const approved = {
    version: 1, edit: ["scout"], view: ["coach", "scout"],
    users: { "set-pieces-coach": "edit", med: "view", scout: "none" },
  };
  expect(db.hub.workspaceAccess.academy).toEqual(approved);
  await expect(link).toHaveCount(1);
  await page.locator('[data-admin-permission-panel="workspace"] summary').click();
  await expect(page.locator('[data-admin-access-workspace="academy"]')).toHaveValue("view");
  await expect(page.locator("#adminAccessForm").getByRole("button", { name: "Save access" })).toBeDisabled();
  await page.locator('#adminAccessForm [data-permission-level="periodization"]').selectOption("view");
  await expect(page.getByText("Academy access saved.", { exact: true })).toHaveCount(0);
  await page.locator("#adminAccessForm").getByRole("button", { name: "Save access" }).click();
  await expect.poll(() => db.posts.length).toBe(2);
  expect(db.hub.workspaceAccess.academy).toEqual(approved);
  const fresh = await browser.newPage();
  try {
    const restored = await open(fresh, db);
    await expect(choice("med", restored)).toHaveValue("view");
    await expect(choice("scout", restored)).toHaveValue("none");
    await expect(choice("coach", restored).locator("option:checked")).toHaveText("Use role · View");
    await choice("scout", restored).selectOption("inherit");
    await restored.getByRole("button", { name: "Save Academy access" }).click();
    await expect.poll(() => db.hub.workspaceAccess.academy.users).toEqual({ "set-pieces-coach": "edit", med: "view" });
  } finally { await fresh.close(); }
});

test("an unrelated newer revision cannot confirm an Academy permission change", async ({ page }) => {
  const db = { hub: { workspaceAccess: {} }, revision: 4, posts: [], mismatchedReceipt: true };
  const panel = await open(page, db);
  await panel.locator('[data-academy-access-user="med"]').selectOption("view");
  await panel.getByRole("button", { name: "Save Academy access" }).click();
  await expect.poll(() => db.posts.length).toBe(1);
  await expect(panel.getByText(/Save not confirmed/)).toBeVisible();
  await expect(page.getByText("Academy access saved.", { exact: true })).toHaveCount(0);
});

test("a denied Academy save never announces success or shows a new menu entry", async ({ page }) => {
  const db = { hub: { workspaceAccess: {} }, revision: 4, posts: [], denied: true };
  const panel = await open(page, db);
  await panel.locator('[data-academy-access-user="set-pieces-coach"]').selectOption("edit");
  await panel.getByRole("button", { name: "Save Academy access" }).click();
  await expect(panel.getByText(/Save not confirmed/)).toBeVisible();
  await expect(page.locator('#workspaceList [data-open-workspace="academy"]')).toHaveCount(0);
  expect(db.hub.workspaceAccess).toEqual({});
});
