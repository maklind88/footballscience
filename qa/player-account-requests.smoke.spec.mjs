import { expect, test } from "@playwright/test";

async function mockSession(page, user, token) {
  await page.addInitScript(() => { window.__footballScienceQaForceCentralState = true; });
  await page.route("**/npm/@supabase/supabase-js@2/**", (route) => route.fulfill({ contentType: "text/javascript", body: `
    const session = ${JSON.stringify({ access_token: token, user })};
    window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session }, error: null }),
      refreshSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    } }) };` }));
  await page.route("**/api/client-config", (route) => route.fulfill({ json: {
    ok: true, url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true,
  } }));
}

test("My Profile lets a club admin choose an existing player after email verification", async ({ page }) => {
  const admin = {
    id: "9d40d99a-eb03-48ca-802a-c69823fd9959",
    email: "qa-admin@example.test",
    user_metadata: { firstName: "QA", lastName: "Admin", username: "qa.admin" },
    app_metadata: { role: "admin", status: "active", teamId: "team-north-carolina-courage" },
  };
  const token = "qa-requests-token";
  await mockSession(page, admin, token);
  await page.route("**/api/admin-users**", (route) => route.fulfill({ json: { ok: true, user: admin, users: [admin] } }));
  await page.route("**/api/presence**", (route) => route.fulfill({ json: { ok: true, entries: [] } }));
  await page.route("**/api/app-state**", (route) => route.fulfill({ json: { ok: true, entries: {}, metadata: {} } }));

  const id = "514da87c-e443-4543-b87d-ce04e616c961";
  let registration = "verify-email";
  let decision;
  let invitationData = [];
  await page.route("**/api/player-account-requests?view=invitations", (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    if (request.method() === "POST") {
      expect(request.postDataJSON()).toEqual({ playerId: "profile-b" });
      const expiresAt = "2026-12-07T00:00:00Z";
      invitationData = [{ id, playerId: "profile-b", expiresAt }];
      return route.fulfill({ status: 201, json: { ok: true, id, expiresAt, code: "ABCDE-12345-ABCDE-12345" } });
    }
    if (request.method() === "PATCH") {
      expect(request.postDataJSON()).toEqual({ revokeId: id });
      invitationData = [];
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ok: true, invitations: invitationData, players: [{ id: "profile-b", name: "QA Player" }] } });
  });
  await page.route("**/api/player-account-requests", (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    if (request.method() === "PATCH") {
      decision = request.postDataJSON();
      return route.fulfill({ json: { ok: true } });
    }
    const requests = decision ? [] : [{ id, firstName: "QA", lastName: "Player", email: "qa-player@example.test", registration }];
    const players = registration === "ready" ? [
      { id: "profile-a", name: "Alex Example", number: "12" },
      { id: "profile-b", name: "QA Player" },
    ] : undefined;
    return route.fulfill({ json: { ok: true, requests, players } });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?workspace=my-profile", { waitUntil: "domcontentloaded" });
  const invitationPanel = page.getByRole("region", { name: "Player invitations" });
  await invitationPanel.getByRole("combobox", { name: "Squad player" }).selectOption({ label: "QA Player" });
  await invitationPanel.getByRole("button", { name: "Create invitation code" }).click();
  await expect(invitationPanel.getByRole("textbox", { name: "Invitation code" })).toHaveValue("ABCDE-12345-ABCDE-12345");
  await invitationPanel.getByRole("button", { name: "Revoke code for QA Player" }).click();
  await expect(invitationPanel.getByRole("status")).toHaveText("Invitation revoked.");
  await expect(invitationPanel.getByRole("textbox", { name: "Invitation code" })).toHaveCount(0);

  const inbox = page.getByRole("region", { name: "Player account requests" });
  await expect(inbox.getByText("Waiting for email verification")).toBeVisible();
  await expect(inbox.getByRole("button", { name: "Link and approve" })).toHaveCount(0);

  registration = "ready";
  await inbox.getByRole("button", { name: "Refresh" }).click();
  const select = inbox.getByRole("combobox", { name: "Squad player" });
  await expect(select).toHaveValue("");
  await expect(select.locator("option")).toHaveText(["Choose a player", "Alex Example · #12", "QA Player"]);
  await select.selectOption({ label: "QA Player" });
  await inbox.getByRole("button", { name: "Link and approve" }).click();
  await expect(inbox.getByRole("status")).toContainText("Player linked and approved.");
  expect(decision).toEqual({ id, playerId: "profile-b" });
  await expect(inbox.getByText("qa-player@example.test")).toHaveCount(0);
});

test("the coaching platform declines a previously saved native Player Portal session", async ({ page }) => {
  await mockSession(page, {
    id: "04aac307-1d8c-4f07-8ad9-901fc1a0511c",
    email: "qa-player@example.test",
    user_metadata: { role: "coach" },
    app_metadata: { role: "player-portal", status: "active" },
  }, "qa-player-portal-token");
  const staffDataCalls = [];
  await page.route(/\/api\/(?:admin-users|app-state|player-account-requests)(?:\?|$)/, (route) => {
    staffDataCalls.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 403, json: { ok: false } });
  });
  await page.goto("/?workspace=my-profile", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("region", { name: "Coaching platform login" })).toBeVisible();
  await expect(page.locator("#hubShell")).toBeHidden();
  expect(staffDataCalls).toEqual([]);
});
