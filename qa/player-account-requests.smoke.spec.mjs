import { expect, test } from "@playwright/test";

async function mockSession(page, user, token) {
  await page.addInitScript(() => {
    window.__footballScienceQaForceCentralState = true;
    localStorage.setItem("footballscience-install-app-prefs-v1", JSON.stringify({ dismissedAt: "2026-11-30T12:00:00Z" }));
  });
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

const admin = {
  id: "9d40d99a-eb03-48ca-802a-c69823fd9959",
  email: "qa-admin@example.test",
  user_metadata: { firstName: "QA", lastName: "Admin", username: "qa.admin", title: "Verified profile" },
  app_metadata: { role: "admin", status: "active", teamId: "team-north-carolina-courage" },
};
const token = "qa-requests-token";

async function mockAdmin(page, canPreviewWorkspaces, users = [admin]) {
  await mockSession(page, { ...admin, user_metadata: { ...admin.user_metadata, title: "" } }, token);
  await page.route("**/api/admin-users**", (route) => {
    const profileRequest = new URL(route.request().url()).searchParams.get("me") === "1";
    const user = { ...admin, user_metadata: { ...admin.user_metadata, title: "Account profile loaded" } };
    return route.fulfill({ json: profileRequest
      ? { ok: true, user, canPreviewWorkspaces }
      : { ok: true, users } });
  });
  await page.route("**/api/presence**", (route) => route.fulfill({ json: { ok: true, entries: [] } }));
  await page.route("**/api/app-state**", (route) => {
    const keys = new URL(route.request().url()).searchParams.get("keys") || "";
    return route.fulfill({ json: { ok: true, entries: {}, metadata: {}, absentKeys: keys.split(",").filter(Boolean) } });
  });
}

async function openAdminWorkspace(page, path) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady &&
    window.platformAuthStore?.getCurrentUser?.()?.title === "Verified profile");
  await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
}

async function openTeamFromMore(page) {
  const navigation = page.getByRole("navigation", { name: "Platform sections" });
  await navigation.locator('.platform-nav-more-trigger[aria-label="More sections"]').click();
  await navigation.getByRole("menu", { name: "More platform sections" }).locator('[data-open-workspace="staff"]').click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "staff");
}

function teamAccountViews(page) {
  return page.getByRole("group", { name: "Team account views" });
}

function openPlayerApp(page) {
  return teamAccountViews(page).getByRole("button", { name: "Player App", exact: true }).click();
}

function playerAppSections(page) {
  return page.getByRole("group", { name: "Player App sections" });
}

function openPlayerAppSection(page, name) {
  return playerAppSections(page).getByRole("button", { name, exact: true }).click();
}

test("Team shows account access on an archived player's profile", async ({ page }) => {
  await mockAdmin(page, true);
  const key = "football-player-profiles-v1";
  const player = {
    id: "archive-account-player",
    name: "QA Former Player",
    position: "Defender",
    primaryRole: "CB",
    archivedAt: "2026-09-01T12:00:00Z",
    archiveVersion: 1,
    countsInSquad: true,
    rosterType: "squad",
  };
  await page.route("**/api/app-state**", (route) => {
    const keys = (new URL(route.request().url()).searchParams.get("keys") || "").split(",");
    if (!keys.includes(key)) return route.fallback();
    return route.fulfill({ json: {
      ok: true,
      entries: { [key]: JSON.stringify({ schemaVersion: 3, rosterVersion: "qa-archive-access", players: [], archivedPlayers: [player] }) },
      metadata: { [key]: { revision: 2, moduleId: "player-profiles" } },
      absentKeys: keys.filter((entry) => entry !== key),
    } });
  });
  const link = { playerId: player.id, userId: "fa6d4cf4-82c7-4d70-b967-a0be679a18f5", linkedAt: "2026-02-20T12:00:00Z" };
  let revoked = false;
  await page.route("**/api/player-account-requests?view=accounts", (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
    if (route.request().method() === "GET") return route.fulfill({ json: { ok: true, accounts: revoked ? [] : [link] } });
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual({ action: "revoke", ...link });
    revoked = true;
    return route.fulfill({ json: { ok: true } });
  });

  await page.route("**/api/player-account-requests?view=invitations", (route) =>
    route.fulfill({ json: { ok: true, players: [], invitations: [] } }));
  await page.route("**/api/player-account-requests", (route) =>
    route.fulfill({ json: { ok: true, requests: [] } }));
  await openAdminWorkspace(page, "/?workspace=staff");
  await openPlayerApp(page);
  await expect(page.locator("[data-linked-accounts-status]")).toHaveText("No linked player accounts.");
  await expect(page.locator("[data-player-register-row]")).toHaveCount(0);
  await teamAccountViews(page).getByRole("button", { name: "Archived players", exact: true }).click();
  const row = page.locator(`#teamArchivedPlayersWorkspace [data-player-profile-select="${player.id}"]`);
  await row.click();
  const profile = page.getByRole("dialog", { name: `${player.name} player profile` });
  const card = profile.locator("[data-squad-archived-account-access]");
  await expect(card.getByRole("status")).toHaveText("Active access");
  await card.getByRole("button", { name: "Revoke access", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Revoke Player App access?" })
    .getByRole("button", { name: "Revoke access", exact: true }).click();
  await expect(card.getByRole("status")).toHaveText("No active access. Player App access revoked.");
  await expect(profile).toBeVisible();
  expect(revoked).toBe(true);
});

const archiveTestPlayer = {
  id: "archive-option-player",
  name: "QA Departing Player",
  position: "Defender",
  primaryRole: "CB",
  countsInSquad: true,
  rosterType: "squad",
};
const archiveTestAccount = {
  playerId: archiveTestPlayer.id,
  userId: "fa6d4cf4-82c7-4d70-b967-a0be679a18f5",
  linkedAt: "2026-02-20T12:00:00Z",
};

async function mockArchiveWithPlayerApp(page, {
  beforeArchiveAcknowledgement, failRevoke = false, failAccountRead = false, failArchiveVerification = false,
} = {}) {
  await mockAdmin(page, true);
  const key = "football-player-profiles-v1";
  const writes = [];
  const revocations = [];
  const entries = {
    [key]: JSON.stringify({
      schemaVersion: 3,
      rosterVersion: "qa-archive-option",
      players: [archiveTestPlayer],
      archivedPlayers: [],
    }),
  };
  const revisions = { [key]: 2 };
  let archiveVerified = false;

  await page.route("**/api/app-state**", async (route) => {
    if (route.request().method() === "GET") {
      const query = new URL(route.request().url()).searchParams;
      const keys = (query.get("keys") || "").split(",").filter(Boolean);
      if (query.get("fresh") === "1" && keys.length === 1 && keys[0] === key && writes.length > 0) {
        if (failArchiveVerification) return route.fulfill({ status: 503, json: { ok: false } });
        archiveVerified = true;
      }
      return route.fulfill({ json: {
        ok: true,
        entries: Object.fromEntries(keys.filter((entry) => entry in entries).map((entry) => [entry, entries[entry]])),
        metadata: Object.fromEntries(keys.filter((entry) => entry in entries).map((entry) => [entry, { revision: revisions[entry] }])),
        absentKeys: keys.filter((entry) => !(entry in entries)),
      } });
    }
    const { key: writeKey, value } = route.request().postDataJSON();
    const movingToArchive = writeKey === key
      && JSON.parse(value).archivedPlayers?.some(({ id }) => id === archiveTestPlayer.id);
    if (movingToArchive) {
      writes.push(JSON.parse(value));
      await beforeArchiveAcknowledgement?.();
    }
    entries[writeKey] = value;
    revisions[writeKey] = (revisions[writeKey] || 0) + 1;
    return route.fulfill({ json: { ok: true, key: writeKey, value, metadata: { revision: revisions[writeKey] } } });
  });

  const otherAccount = {
    playerId: "different-player", userId: "b4b13a8c-d6aa-44cc-9b1e-fb4ba1793de6",
    linkedAt: "2026-02-21T12:00:00Z",
  };
  await page.route("**/api/player-account-requests?view=accounts", (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
    if (route.request().method() === "GET") {
      return failAccountRead
        ? route.fulfill({ status: 503, json: { ok: false } })
        : route.fulfill({ json: { ok: true, accounts: [otherAccount, archiveTestAccount] } });
    }
    expect(route.request().method()).toBe("PATCH");
    revocations.push(route.request().postDataJSON());
    expect(archiveVerified).toBe(true);
    expect(JSON.parse(entries[key]).archivedPlayers).toContainEqual(expect.objectContaining({ id: archiveTestPlayer.id }));
    return failRevoke
      ? route.fulfill({ status: 503, json: { ok: false } })
      : route.fulfill({ json: { ok: true } });
  });
  return { writes, revocations };
}

async function openArchiveConfirmation(page) {
  await openAdminWorkspace(page, "/?workspace=player-profiles");
  await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated());
  const row = page.locator(`[data-player-profile-select="${archiveTestPlayer.id}"]`);
  await row.click();
  const profile = page.getByRole("dialog", { name: `${archiveTestPlayer.name} player profile` });
  await profile.getByRole("button", { name: "History", exact: true }).click();
  const archivePlayer = profile.getByRole("button", { name: "Archive player", exact: true });
  await archivePlayer.click();
  const confirmation = page.getByRole("dialog", { name: "Archive player?", exact: true });
  return { row, profile, archivePlayer, confirmation };
}

test("Squad Room revokes the selected Player App account after the central archive acknowledgement", async ({ page }) => {
  let allowAcknowledgement;
  const acknowledgement = new Promise((resolve) => { allowAcknowledgement = resolve; });
  const { writes, revocations } = await mockArchiveWithPlayerApp(page, {
    beforeArchiveAcknowledgement: () => acknowledgement,
  });

  const { confirmation, row } = await openArchiveConfirmation(page);
  const revoke = confirmation.getByRole("checkbox", { name: "Also revoke Player App access", exact: true });
  await expect(revoke).toBeVisible();
  await expect(revoke).not.toBeChecked();
  await revoke.check();
  try {
    await confirmation.getByRole("button", { name: "Archive player", exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(revocations).toEqual([]);
  } finally {
    allowAcknowledgement();
  }
  await expect.poll(() => revocations).toEqual([{ action: "revoke", ...archiveTestAccount }]);
  await expect(row).toHaveCount(0);
  await expect(page.getByText("Player archived. Player App access revoked.", { exact: true })).toBeVisible();
});

test("Squad Room cancellation and archive without opting in preserve Player App access", async ({ page }) => {
  const { revocations, writes } = await mockArchiveWithPlayerApp(page);
  const { confirmation, row, archivePlayer } = await openArchiveConfirmation(page);
  const revoke = confirmation.getByRole("checkbox", { name: "Also revoke Player App access", exact: true });

  await revoke.check();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(archivePlayer).toBeFocused();
  await expect(row).toHaveCount(1);
  expect(writes).toEqual([]);
  expect(revocations).toEqual([]);

  await archivePlayer.click();
  await expect(revoke).toBeVisible();
  await expect(revoke).not.toBeChecked();
  await confirmation.getByRole("button", { name: "Archive player", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(row).toHaveCount(0);
  expect(revocations).toEqual([]);
});

test("Team hides archived accounts, invitation history and profile choices until restoration", async ({ page }) => {
  const { writes, revocations } = await mockArchiveWithPlayerApp(page);
  const active = { id: "different-player", name: archiveTestPlayer.name };
  const players = [active, archiveTestPlayer];
  const expired = { id: "former-invite", playerId: archiveTestPlayer.id, expiresAt: "2025-01-01T00:00:00Z" };
  await page.route("**/api/player-account-requests?view=invitations", (route) =>
    route.fulfill({ json: { ok: true, invitations: [expired], players } }));
  await page.route("**/api/player-account-requests", (route) =>
    route.fulfill({ json: { ok: true, players, requests: [{
      id: "pending", firstName: "QA", lastName: "Applicant", email: "qa-applicant@example.test", registration: "ready",
    }] } }));

  const { confirmation, row } = await openArchiveConfirmation(page);
  await confirmation.getByRole("button", { name: "Archive player", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(row).toHaveCount(0);
  await openTeamFromMore(page);
  await openPlayerApp(page);
  const account = page.locator(`[data-player-register-row="${archiveTestAccount.userId}"]`);
  const choices = page.locator(`[data-player-app-management] option[value="${archiveTestPlayer.id}"]`);
  const invites = page.locator("[data-player-invitation-list] [role=listitem]");
  await expect(page.locator("[data-player-register-row]")).toHaveCount(1);
  await expect(account).toHaveCount(0);
  await expect(page.locator(`[data-player-app-management] option[value="${active.id}"]`)).toHaveCount(2);
  await expect(choices).toHaveCount(0);
  await expect(invites).toHaveCount(0);

  await teamAccountViews(page).getByRole("button", { name: "Archived players", exact: true }).click();
  await page.locator(`#teamArchivedPlayersWorkspace [data-player-profile-select="${archiveTestPlayer.id}"]`).click();
  const profile = page.getByRole("dialog", { name: `${archiveTestPlayer.name} player profile` });
  await profile.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(profile.locator("[data-squad-archived-account-access]")).toContainText("Active access");
  await profile.getByRole("button", { name: "History", exact: true }).click();
  await profile.getByRole("button", { name: "Restore player", exact: true }).click();
  await page.getByRole("dialog", { name: "Restore player?", exact: true })
    .getByRole("button", { name: "Restore player", exact: true }).click();
  await expect(profile).toBeHidden();
  await openPlayerApp(page);
  await expect(account).toBeVisible();
  await expect(choices).toHaveCount(2);
  await expect(invites).toHaveCount(1);
  expect(revocations).toEqual([]);
});

test("Squad Room retains the archive and surfaces recovery when Player App access cannot be revoked", async ({ page }) => {
  const { writes, revocations } = await mockArchiveWithPlayerApp(page, { failRevoke: true });
  const { confirmation, row } = await openArchiveConfirmation(page);

  await confirmation.getByRole("checkbox", { name: "Also revoke Player App access", exact: true }).check();
  await confirmation.getByRole("button", { name: "Archive player", exact: true }).click();
  await expect.poll(() => revocations).toEqual([{ action: "revoke", ...archiveTestAccount }]);
  await expect(row).toHaveCount(0);
  expect(writes).toHaveLength(1);
  await expect(page.getByText(/Could not confirm that Player App access was revoked/i)).toBeVisible();
});

test("Squad Room preserves access when the roster archive cannot be verified centrally", async ({ page }) => {
  const { writes, revocations } = await mockArchiveWithPlayerApp(page, { failArchiveVerification: true });
  const { confirmation, row } = await openArchiveConfirmation(page);

  await confirmation.getByRole("checkbox", { name: "Also revoke Player App access", exact: true }).check();
  await confirmation.getByRole("button", { name: "Archive player", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(row).toHaveCount(0);
  await expect(page.getByText(/Could not confirm the server save\. Player App access was not changed/i)).toBeVisible();
  expect(revocations).toEqual([]);
});

test("Squad Room leaves the player active when the linked account cannot be verified", async ({ page }) => {
  const { writes, revocations } = await mockArchiveWithPlayerApp(page, { failAccountRead: true });
  const { confirmation, row, profile } = await openArchiveConfirmation(page);

  await confirmation.getByRole("checkbox", { name: "Also revoke Player App access", exact: true }).check();
  await confirmation.getByRole("button", { name: "Archive player", exact: true }).click();
  await expect(profile.getByText(/Could not verify Player App access/i)).toBeVisible();
  await expect(row).toHaveCount(1);
  expect(writes).toEqual([]);
  expect(revocations).toEqual([]);
});

test("Player App opens from More and keeps invitation work across sections on mobile", async ({ page }) => {
  await mockAdmin(page, true);
  const playerRequests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/player-account-requests") playerRequests.push(request);
  });
  await page.route("**/api/player-account-requests?view=accounts", (route) => route.fulfill({ json: { ok: true, accounts: [] } }));

  const id = "514da87c-e443-4543-b87d-ce04e616c961";
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  let registration = "verify-email";
  let decision;
  let invitationData = [];
  await page.route("**/api/player-account-requests?view=invitations", (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    if (request.method() === "POST") {
      expect(request.postDataJSON()).toEqual({ playerId: "profile-b" });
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
  await openAdminWorkspace(page, "/?workspace=my-profile");
  await expect(page.locator("#profileForm")).toBeVisible();
  await expect(page.locator("#profileWorkspace").locator("[data-player-invitations], [data-player-account-requests]")).toHaveCount(0);
  expect(playerRequests).toEqual([]);
  await openTeamFromMore(page);
  await expect(teamAccountViews(page).getByRole("button", { name: "Staff accounts" })).toHaveAttribute("aria-pressed", "true");
  expect(playerRequests).toEqual([]);
  await openPlayerApp(page);
  const management = page.getByRole("region", { name: "Player App", exact: true });
  const accounts = management.getByRole("region", { name: "Player accounts", exact: true });
  const invitationPanel = management.getByRole("region", { name: "Player invitations" });
  const inbox = management.getByRole("region", { name: "Player account requests" });
  const sections = playerAppSections(page);
  await expect(sections.getByRole("button", { name: "Accounts", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(accounts).toBeVisible();
  const pendingCount = sections.locator("[data-player-pending-count]");
  await expect(pendingCount).toBeVisible();
  await expect(pendingCount).toHaveText("1");
  await expect(invitationPanel).toBeHidden();
  await expect(inbox).toBeHidden();
  expect(await sections.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);

  await management.getByRole("button", { name: "Invite player", exact: true }).click();
  await expect(sections.getByRole("button", { name: "Invitations", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(accounts).toBeHidden();
  await expect(inbox).toBeHidden();
  const invitePlayer = invitationPanel.getByRole("combobox", { name: "Squad player" });
  await invitePlayer.selectOption({ label: "QA Player" });
  await openPlayerAppSection(page, "Requests");
  await expect(invitationPanel).toBeHidden();
  await expect(inbox.getByText("Waiting for email verification")).toBeVisible();
  await openPlayerAppSection(page, "Invitations");
  await expect(invitePlayer).toHaveValue("profile-b");
  const playerWrites = () => playerRequests.filter((request) => request.method() !== "GET").map((request) => request.method());
  expect(playerWrites()).toEqual([]);

  await invitationPanel.getByRole("button", { name: "Create invitation code" }).click();
  const code = invitationPanel.getByRole("textbox", { name: "Invitation code" });
  await expect(code).toHaveValue("ABCDE-12345-ABCDE-12345");
  await openPlayerAppSection(page, "Accounts");
  await expect(code).toBeHidden();
  await openPlayerAppSection(page, "Invitations");
  await expect(code).toHaveValue("ABCDE-12345-ABCDE-12345");
  expect(playerWrites()).toEqual(["POST"]);
  const invitation = invitationPanel.getByRole("listitem").filter({ hasText: "QA Player" });
  await expect(invitation.getByText("Active", { exact: true })).toBeVisible();
  await expect(invitation.locator("time")).toHaveAttribute("datetime", expiresAt);

  await invitationPanel.getByRole("button", { name: "Revoke code for QA Player" }).click();
  await expect(invitationPanel.getByRole("status")).toHaveText("Invitation revoked.");
  await expect(code).toHaveCount(0);

  await openPlayerAppSection(page, "Requests");
  await expect(inbox.getByText("Waiting for email verification")).toBeVisible();
  await expect(inbox.getByRole("button", { name: "Link and approve" })).toHaveCount(0);

  registration = "ready";
  await inbox.getByRole("button", { name: "Refresh" }).click();
  await expect(inbox.getByText("Ready to review", { exact: true })).toBeVisible();
  const select = inbox.getByRole("combobox", { name: "Squad player" });
  await expect(select).toHaveValue("");
  await expect(select.locator("option")).toHaveText(["Choose a player", "Alex Example · #12", "QA Player"]);
  await select.selectOption({ label: "QA Player" });
  await inbox.getByRole("button", { name: "Link and approve" }).click();
  await expect(inbox.getByRole("status")).toContainText("Player linked and approved.");
  expect(decision).toEqual({ id, playerId: "profile-b" });
  await expect(inbox.getByText("qa-player@example.test")).toHaveCount(0);
  await expect(pendingCount).toBeHidden();
});

test("Admin opens the existing Player App controls in Team without reloading", async ({ page }) => {
  const initialTime = new Date("2026-11-30T20:00:00Z");
  const untilExpiryMs = 2 * 60 * 1000;
  await page.clock.install({ time: initialTime });
  await mockAdmin(page, true);
  await page.route("**/api/audit-log?limit=80", (route) => route.fulfill({ json: { ok: true, entries: [] } }));
  const player = { id: "qa-admin-invite-player", name: "QA Invitation Player" };
  const invitationId = "514da87c-e443-4543-b87d-ce04e616c961";
  const requestId = "4d64e4f4-9cf9-4d7b-8ae3-12212b500eee";
  const expiresAt = new Date(initialTime.getTime() + untilExpiryMs).toISOString();
  const calls = [];
  let invitations = [];
  await page.route("**/api/player-account-requests**", (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    const view = new URL(request.url()).searchParams.get("view");
    calls.push({ method: request.method(), view });
    if (request.method() === "POST") {
      expect(view).toBe("invitations");
      expect(request.postDataJSON()).toEqual({ playerId: player.id });
      invitations = [{ id: invitationId, playerId: player.id, expiresAt }];
      return route.fulfill({ status: 201, json: { ok: true, id: invitationId, expiresAt, code: "ABCDE-12345-ABCDE-12345" } });
    }
    expect(request.method()).toBe("GET");
    if (view === "accounts") return route.fulfill({ json: { ok: true, accounts: [{
      playerId: "qa-linked-player",
      userId: "34b0ada0-ad33-4b68-b7c4-dfe6a186b7a0",
      linkedAt: "2026-11-30T00:00:00Z",
      name: "QA Linked Player",
      email: "linked@example.test",
    }] } });
    if (view === "invitations") {
      return route.fulfill({ json: { ok: true, invitations, players: [player] } });
    }
    return route.fulfill({ json: { ok: true, requests: [{
      id: requestId, firstName: "QA", lastName: "Request", email: "pending@example.test", registration: "verify-email",
    }] } });
  });

  await openAdminWorkspace(page, "/?workspace=admin");
  const workspace = page.locator("#adminWorkspace");
  await expect(workspace.locator('[data-admin-panel="users"]').getByText("QA Admin", { exact: true })).toBeVisible();
  const timeOrigin = await page.evaluate(() => performance.timeOrigin);
  expect(calls).toEqual([]);
  await workspace.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Player App", exact: true }).click();

  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "staff");
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
  await expect(teamAccountViews(page).getByRole("button", { name: "Player App", exact: true })).toHaveAttribute("aria-pressed", "true");
  const management = page.getByRole("region", { name: "Player App", exact: true });
  await expect(management.getByRole("region", { name: "Player accounts", exact: true })
    .getByRole("button", { name: /QA Linked Player/ })).toBeVisible();
  await openPlayerAppSection(page, "Requests");
  await expect(management.getByRole("region", { name: "Player account requests" }).getByText("pending@example.test")).toBeVisible();
  await openPlayerAppSection(page, "Invitations");
  const invitationPanel = management.getByRole("region", { name: "Player invitations" });
  const invitePlayer = invitationPanel.getByRole("combobox", { name: "Squad player" });
  const eligiblePlayer = invitePlayer.locator("option").filter({ hasText: player.name });
  await invitePlayer.selectOption({ label: player.name });
  await invitationPanel.getByRole("button", { name: "Create invitation code" }).click();
  const code = invitationPanel.getByRole("textbox", { name: "Invitation code" });
  const invitation = invitationPanel.getByRole("listitem").filter({ hasText: player.name });
  await expect(code).toHaveValue("ABCDE-12345-ABCDE-12345");
  await expect(invitation.getByText("Active", { exact: true })).toBeVisible();
  await expect(eligiblePlayer).toHaveCount(0);

  await page.clock.fastForward(untilExpiryMs + 1000);
  await expect(invitation.getByText("Expired", { exact: true })).toBeVisible();
  await expect(code).toBeHidden();
  await expect(invitation.getByRole("button", { name: /Revoke code/ })).toBeHidden();
  await expect(eligiblePlayer).toHaveCount(1);
  expect(calls.filter(({ method }) => method !== "GET")).toEqual([{ method: "POST", view: "invitations" }]);
});

test("Player accounts open a profile inspector from the register and return to the same search on mobile", async ({ page }) => {
  await mockAdmin(page, true);
  const key = {
    playerId: "profile-b",
    userId: "34b0ada0-ad33-4b68-b7c4-dfe6a186b7a0",
    linkedAt: "2026-11-30T00:00:00.123456+00:00",
  };
  const label = { name: "QA Player", email: "qa-player@example.test" };
  const second = {
    ...key, playerId: "profile-c", userId: "a28f8741-b986-4e1d-bebe-083198d6334c",
    name: "Jamie Example", email: "jamie@example.test", canSetPassword: false,
  };
  let accounts = [{ ...key, ...label, canSetPassword: true }, second];
  let refreshUnavailable = false;
  const actions = [];
  await page.route("**/api/player-account-requests?view=invitations", (route) => route.fulfill({ json: { ok: true, players: [], invitations: [] } }));
  await page.route("**/api/player-account-requests", (route) => route.fulfill({ json: { ok: true, requests: [] } }));
  await page.route("**/api/player-account-requests?view=accounts", (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    if (request.method() === "GET") return refreshUnavailable
      ? route.fulfill({ status: 503, json: { ok: false, reason: "Player services are temporarily unavailable. Try again." } })
      : route.fulfill({ json: { ok: true, accounts } });
    expect(request.method()).toBe("PATCH");
    const action = request.postDataJSON();
    actions.push(action);
    if (action.password === "a-weak-password") return route.fulfill({
      status: 422, json: { ok: false, code: "weak_password", reason: "That password did not meet the security requirements." },
    });
    if (action.action === "revoke") accounts = accounts.filter(({ userId }) => userId !== action.userId);
    return route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 1165, height: 764 });
  await openAdminWorkspace(page, "/?workspace=home");
  await openTeamFromMore(page);
  await openPlayerApp(page);
  const linked = page.getByRole("region", { name: "Player accounts", exact: true });
  const firstPlayer = linked.getByRole("button", { name: /QA Player/ });
  const secondPlayer = linked.getByRole("button", { name: /Jamie Example/ });
  const detail = linked.locator("[data-player-account-detail]");
  const back = linked.getByRole("button", { name: "Back to accounts", exact: true });
  const filter = linked.getByRole("searchbox", { name: "Search player accounts" });
  const register = linked.getByRole("table", { name: "Linked player accounts" });
  await expect(register.getByRole("columnheader", { name: "Sign-in email", exact: true })).toBeVisible();
  await expect(firstPlayer).toBeVisible();
  await expect(secondPlayer).toBeVisible();
  await expect(register.getByRole("cell", { name: label.email, exact: true })).toBeVisible();
  await expect(register.getByRole("cell", { name: second.email, exact: true })).toBeVisible();
  await expect(detail).toBeHidden();
  await filter.fill("jamie");
  await expect(firstPlayer).toBeHidden();
  await secondPlayer.click();
  await expect(detail).toBeVisible();
  await expect(detail.locator("[data-player-account-email]")).toHaveText(second.email);
  await expect(detail.getByText("Linked since", { exact: true })).toBeVisible();
  await expect(detail.locator("time")).toHaveAttribute("datetime", new Date(second.linkedAt).toISOString());
  await expect(secondPlayer).toHaveAttribute("aria-expanded", "true");
  await expect(linked.getByRole("button", { name: "Change password" })).toBeHidden();
  await back.click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(filter).toHaveValue("jamie");
  await secondPlayer.click();
  await expect(detail).toBeVisible();
  await expect(detail.locator("[data-player-account-email]")).toHaveText(second.email);
  await expect(detail.getByRole("heading", { name: second.name, exact: true })).toBeFocused();
  await expect(register).toBeHidden();
  await expect(secondPlayer).toBeHidden();
  await expect(filter).toBeHidden();
  await back.click();
  await expect(detail).toBeHidden();
  await expect(filter).toHaveValue("jamie");
  await expect(firstPlayer).toBeHidden();
  await expect(secondPlayer).toBeFocused();
  expect(actions).toEqual([]);

  await page.setViewportSize({ width: 1165, height: 764 });
  await filter.fill("");
  await firstPlayer.click();
  await expect(linked.locator("[data-player-account-email]")).toHaveText(label.email);
  const input = linked.getByLabel("New password");
  await expect(input).toBeHidden();
  await linked.getByRole("button", { name: "Change password" }).click();
  await expect(linked.getByRole("button", { name: "Revoke access" })).toBeHidden();
  await input.fill("a-weak-password");
  await linked.getByRole("button", { name: "Save password" }).click();
  const actionStatus = linked.locator("[data-player-account-action-status]");
  await expect(actionStatus).toContainText("did not meet the security requirements");
  await expect(input).toBeVisible();
  await expect(input).toHaveValue("");
  const password = "Synthetic-Player-Password!";
  await input.fill(password);
  await linked.getByRole("button", { name: "Save password" }).click();
  await expect(actionStatus).toHaveText("Player password updated.");
  await expect(input).toHaveValue("");
  expect(actions).toEqual([{ ...key, action: "set-password", password: "a-weak-password" }, { ...key, action: "set-password", password }]);

  refreshUnavailable = true;
  await linked.getByRole("button", { name: "Refresh" }).click();
  await expect(linked.locator("[data-linked-accounts-status]")).toContainText("The last loaded list is shown");
  await expect(linked.getByRole("button", { name: "Change password" })).toBeDisabled();
  await expect(linked.getByRole("button", { name: "Revoke access" })).toBeDisabled();
  refreshUnavailable = false;
  await linked.getByRole("button", { name: "Refresh" }).click();

  const revoke = linked.getByRole("button", { name: "Revoke access" });
  await revoke.click();
  const confirm = page.getByRole("alertdialog", { name: "Revoke Player App access?" });
  await expect(confirm).toContainText("The player's profile and history will be kept.");
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(revoke).toBeEnabled();
  expect(actions).toHaveLength(2);

  await revoke.click();
  await confirm.getByRole("button", { name: "Revoke access", exact: true }).click();
  await expect(linked.locator("[data-linked-accounts-status]")).toHaveText("Player App access revoked.");
  await expect(firstPlayer).toHaveCount(0);
  await expect(secondPlayer).toBeVisible();
  await expect(detail).toBeHidden();
  expect(actions).toEqual([
    { ...key, action: "set-password", password: "a-weak-password" },
    { ...key, action: "set-password", password },
    { ...key, action: "revoke" },
  ]);
});

for (const destination of ["Schedule", "Staff accounts"]) test(`switching to ${destination} clears player details and ignores an earlier request`, async ({ page }) => {
  await mockAdmin(page, true);
  let started;
  const refreshStarted = new Promise((resolve) => { started = resolve; });
  let finish;
  const releaseRefresh = new Promise((resolve) => { finish = resolve; });
  let loads = 0;
  const request = {
    id: "514da87c-e443-4543-b87d-ce04e616c961",
    firstName: "QA",
    lastName: "Player",
    email: "qa-old@example.test",
    registration: "verify-email",
  };
  await page.route("**/api/player-account-requests?view=invitations", (route) => route.fulfill({ json: { ok: true, players: [], invitations: [] } }));
  await page.route("**/api/player-account-requests?view=accounts", (route) => route.fulfill({ json: { ok: true, accounts: [] } }));
  await page.route("**/api/player-account-requests", async (route) => {
    loads++;
    if (loads === 2) {
      started();
      await releaseRefresh;
      return route.fulfill({ json: { ok: true, requests: [{ ...request, email: "qa-stale@example.test" }] } });
    }
    return route.fulfill({ json: { ok: true, requests: loads === 1 ? [request] : [] } });
  });

  await openAdminWorkspace(page, "/?workspace=home");
  await openTeamFromMore(page);
  await openPlayerApp(page);
  await openPlayerAppSection(page, "Requests");
  const inbox = page.getByRole("region", { name: "Player account requests" });
  await expect(inbox.getByText(request.email)).toBeVisible();
  await inbox.getByRole("button", { name: "Refresh" }).click();
  await refreshStarted;
  if (destination === "Schedule") {
    const navigation = page.getByRole("navigation", { name: "Platform sections" });
    await navigation.locator('[data-open-workspace="schedule"]').click();
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  } else {
    await teamAccountViews(page).getByRole("button", { name: "Staff accounts" }).click();
    await expect(page.locator("#staffWorkspace")).toBeVisible();
  }
  try {
    await expect(page.getByText(request.email, { exact: true })).toHaveCount(0);
  } finally {
    finish();
  }
  if (destination === "Schedule") await openTeamFromMore(page);
  else await openPlayerApp(page);
  await openPlayerAppSection(page, "Requests");
  await expect(inbox.getByText("No pending player account requests.")).toBeVisible();
  await expect(page.getByText("qa-stale@example.test", { exact: true })).toHaveCount(0);
});

test("Team sorts staff by name and separates player and unverified accounts", async ({ page }) => {
  const user = (id, firstName, lastName, role, flags = {}) => ({
    id, firstName, lastName, role, status: "active", email: `${id}@example.test`,
    teamId: "team-north-carolina-courage", ...flags,
  });
  await mockAdmin(page, true, [
    user("coach-z", "Zoe", "Coach", "coach"),
    user("player", "QA", "Portal Player", "guest", { playerOnly: true }),
    user("unknown", "QA", "Unclassified", "guest", { staffIdentityUnknown: true }),
    admin,
    user("staff-guest", "Ana", "Guest", "guest", { playerOnly: false }),
  ]);
  const playerReads = [];
  await page.route("**/api/player-account-requests**", (route) => {
    const view = new URL(route.request().url()).searchParams.get("view");
    playerReads.push(view);
    return route.fulfill({ json: { ok: true, requests: [], invitations: [], players: [], accounts: [] } });
  });
  await openAdminWorkspace(page, "/?workspace=staff");
  const staff = page.locator("#staffWorkspace");
  await expect(page.getByRole("heading", { name: "Team", exact: true })).toBeVisible();
  await expect(staff.locator(".staff-user-list [data-staff-select-user] strong")).toHaveText(["Ana Guest", "QA Admin", "Zoe Coach"]);
  await expect(staff.getByText("Some accounts are temporarily hidden while their account type is being verified.")).toBeVisible();
  expect(playerReads).toEqual([]);
  const search = staff.getByRole("searchbox", { name: "Search staff" });
  await search.fill("nobody matches");
  await expect(staff.locator("[data-staff-search-empty]")).toBeVisible();
  await search.fill("gue ana");
  await expect(staff.locator(".staff-user-row:visible")).toHaveCount(1);
  await expect(staff.locator("[data-staff-match-count]")).toHaveText("1 of 3");
  await expect(staff.getByRole("button", { name: "Manage login" })).toHaveCount(0);
  await staff.locator('[data-staff-select-user="staff-guest"]').click({ timeout: 8000 });
  const selected = staff.locator(".staff-profile-card");
  await expect(selected.getByRole("heading", { name: "Ana Guest" })).toBeVisible();
  await expect(selected.locator("[data-staff-remove-user]")).toBeVisible();
  await expect(staff.locator(".staff-user-row [data-staff-remove-user]")).toHaveCount(0);
  await expect(search).toHaveValue("gue ana");
  await openPlayerApp(page);
  await expect(staff).toBeHidden();
  await expect(page.getByRole("region", { name: "Player accounts", exact: true })).toContainText("No linked player accounts.");
  expect(playerReads).toContain("accounts");
  await teamAccountViews(page).getByRole("button", { name: "Staff accounts" }).click();
  await expect(selected.getByRole("heading", { name: "Ana Guest" })).toBeVisible();
  await expect(search).toHaveValue("gue ana");
  await expect(page.getByRole("region", { name: "Player App", exact: true })).toBeHidden();
});

test("Player App hides all task sections when access is denied during a refresh", async ({ page }) => {
  await mockAdmin(page, true);
  let accessDenied = false;
  await page.route("**/api/player-account-requests**", (route) => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    const view = new URL(request.url()).searchParams.get("view");
    if (view === "accounts") return route.fulfill({ json: { ok: true, accounts: [] } });
    if (view === "invitations") return route.fulfill({ json: { ok: true, invitations: [], players: [] } });
    if (accessDenied) return route.fulfill({ status: 403, json: { ok: false } });
    return route.fulfill({ json: { ok: true, requests: [{
      id: "514da87c-e443-4543-b87d-ce04e616c961",
      firstName: "QA",
      lastName: "Player",
      email: "pending@example.test",
      registration: "verify-email",
    }] } });
  });

  await openAdminWorkspace(page, "/?workspace=staff");
  await openPlayerApp(page);
  await openPlayerAppSection(page, "Requests");
  const management = page.getByRole("region", { name: "Player App", exact: true });
  const inbox = management.getByRole("region", { name: "Player account requests" });
  await expect(inbox.getByText("pending@example.test")).toBeVisible();
  accessDenied = true;
  await inbox.getByRole("button", { name: "Refresh" }).click();

  await expect(management.getByText("Player App account management is unavailable for this team.", { exact: true })).toBeVisible();
  await expect(playerAppSections(page)).toBeHidden();
  await expect(management.locator("[data-player-access-pane] .player-access-surface:visible")).toHaveCount(0);
  await expect(management.getByText("pending@example.test")).toHaveCount(0);
});

test("an admin without the preview grant cannot open Player App management by direct link", async ({ page }) => {
  await mockAdmin(page, false);
  const requests = [];
  await page.route("**/api/player-account-requests**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ status: 403, json: { ok: false } });
  });
  for (const workspace of ["admin", "staff"]) {
    await openAdminWorkspace(page, `/?workspace=${workspace}`);
    await expect(page.locator(`[data-workspace-view="${workspace}"]`)).not.toHaveClass(/is-active/);
    await expect(page.locator(".platform-nav-more-trigger")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Player App", exact: true })).toHaveCount(0);
    await expect(page.locator("[data-player-app-management]:visible")).toHaveCount(0);
  }
  expect(requests).toEqual([]);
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
