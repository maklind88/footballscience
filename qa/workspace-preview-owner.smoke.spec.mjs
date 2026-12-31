import { expect, test } from "@playwright/test";
import { platformSidebarMoreOrder, platformSidebarPrimaryOrder } from "../src/core/workspace-defaults.mjs";

const rememberedWorkspaceKey = "football-workspace-last-active-local-v1";
const profileTitle = "Workspace preview QA profile";

async function installAuthFixture(page, { id, role, canPreviewWorkspaces, rememberedWorkspace, directory = [], staffDepartment }) {
  const user = {
    id,
    email: `${id}@footballscience.test`,
    app_metadata: { role, status: "active", fs_staff_department: staffDepartment },
    user_metadata: { firstName: "Workspace", lastName: "Preview" },
  };
  const profile = { ...user, user_metadata: { ...user.user_metadata, title: profileTitle } };
  await page.addInitScript(({ key, rememberedWorkspace }) => {
    window.__footballScienceQaForceCentralState = true;
    localStorage.setItem("footballscience-install-app-prefs-v1", JSON.stringify({ dismissedAt: "2026-11-30T12:00:00Z" }));
    if (rememberedWorkspace) {
      sessionStorage.setItem(key, rememberedWorkspace);
      localStorage.setItem(key, rememberedWorkspace);
    }
  }, { key: rememberedWorkspaceKey, rememberedWorkspace });
  await page.route("**/npm/@supabase/supabase-js@2/**", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `
      const session = ${JSON.stringify({ access_token: `qa-preview-token-${id}`, user })};
      window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({ data: { session }, error: null }),
        refreshSession: async () => ({ data: { session }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      } }) };`,
  }));
  await page.route("**/api/client-config", (route) => route.fulfill({ json: {
    ok: true, url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true,
  } }));
  await page.route("**/api/admin-users**", (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer qa-preview-token-${id}`);
    const isProfile = new URL(route.request().url()).searchParams.get("me") === "1";
    return route.fulfill({ json: isProfile
      ? { ok: true, user: profile, canPreviewWorkspaces }
      : { ok: true, users: [profile, ...directory] } });
  });
  await page.route("**/api/app-state**", (route) => {
    const keys = new URL(route.request().url()).searchParams.get("keys") || "";
    return route.fulfill({ json: { ok: true, entries: {}, metadata: {}, absentKeys: keys.split(",").filter(Boolean) } });
  });
}

async function withStaffRules(page, workspaceAccess, staffDepartment, rulesReady) {
  const id = "20380000-0000-4000-8000-000000000001";
  const key = "football-workspace-hub-v3";
  await installAuthFixture(page, { id, role: "coach", canPreviewWorkspaces: false, staffDepartment });
  await page.route("**/api/app-state**", async route => {
    const keys = new URL(route.request().url()).searchParams.get("keys")?.split(",") || [];
    if (!keys.includes(key)) return route.fallback();
    if (rulesReady) await rulesReady;
    return route.fulfill({ json: { ok: true, entries: { [key]: JSON.stringify({ workspaceAccess }) },
      metadata: { [key]: { revision: 7 } }, absentKeys: keys.filter(item => item !== key) } });
  });
  return id;
}

test("a new verified member inherits More and a personal exception keeps working", async ({ page }) => {
  const key = JSON.stringify(["", "club-ncc", "team-ncc-first", "performance"]);
  const policy = { departments: { [key]: { level: "view", members: [] } } };
  const choices = { scouting: { ...policy, rules: { roles: { coach: "none" }, people: {} } } };
  const id = await withStaffRules(page, choices, key);
  choices["session-planner"] = { ...policy, rules: { roles: {}, people: { [id]: { role: "coach", level: "none" } } } };
  await openAsFixture(page, "/?workspace=scouting", id);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "scouting");
  await expect(page.locator('#workspaceList [data-open-workspace="session-planner"]')).toHaveCount(0);
  await expect(page.locator('#workspaceList [data-open-workspace="gameplan"]')).toHaveCount(0);
});

for (const destination of ["scouting", "schedule", "home"]) {
  test(`late department rules respect access and the latest navigation: ${destination}`, async ({ page }) => {
    const key = JSON.stringify(["", "club-ncc", "team-ncc-first", "performance"]);
    const rules = { roles: { coach: "none" }, people: {} };
    const departments = { [key]: { level: "view", members: [] } };
    const gate = Promise.withResolvers();
    const id = await withStaffRules(page, { scouting: { rules, departments } }, key, gate.promise);
    if (destination === "home") rules.people[id] = { role: "coach", level: "none" };
    try {
      await openAsFixture(page, "/?workspace=scouting", id);
      await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
      await expect(page.locator('[data-workspace-view="scouting"]')).not.toHaveClass(/is-active/);
      if (destination === "schedule") await page.locator('#workspaceList [data-open-workspace="schedule"]').click();
    } finally {
      gate.resolve();
    }
    await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated());
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", destination);
    await expect(page.locator(`[data-workspace-view="${destination}"]`)).toHaveClass(/is-active/);
    expect(new URL(page.url()).searchParams.get("workspace")).toBe(destination);
    expect(await page.evaluate(key => sessionStorage.getItem(key), rememberedWorkspaceKey)).toBe(destination);
  });
}

test("personal More access opens just the named room while role denials cover deep links and Chat", async ({ page }) => {
  const deny = { rules: { roles: { coach: "none" }, people: {} } };
  const choices = { "session-planner": deny, chat: deny, "player-profiles": deny };
  const id = await withStaffRules(page, choices);
  choices.scouting = { rules: { roles: { coach: "none" }, people: { [id]: { role: "coach", level: "view" } } } };
  await openAsFixture(page, "/?workspace=session-planner", id);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  for (const name of ["session-planner", "player-profiles", "academy", "admin", "gameplan"]) {
    await expect(page.locator('#workspaceList [data-open-workspace="' + name + '"]')).toHaveCount(0);
  }
  await expect(page.locator("#dashboardChatWidgetRoot")).toHaveJSProperty("hidden", true);
  await expect(page.locator("#workspaceList .platform-nav-more-trigger")).toHaveCount(0);
  await expect(page.locator('[data-open-workspace="skunks"]')).toHaveCount(0);
  const target = page.locator('#workspaceList > [data-open-workspace="scouting"]');
  await expect(target).toBeVisible();
  await target.click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "scouting");
  await openAsFixture(page, "/?workspace=admin", id);
  await expect(page.locator("body")).not.toHaveAttribute("data-active-workspace", "admin");
});

test("individual Sessions exception overrides a blocked role and keeps other workspaces closed", async ({ page }) => {
  const choices = {};
  const id = await withStaffRules(page, choices);
  choices["session-planner"] = { rules: { roles: { coach: "none" }, people: { [id]: { role: "coach", level: "view" } } } };
  choices["medical-team"] = { rules: { roles: { coach: "none" }, people: {} } };
  await openAsFixture(page, "/?workspace=session-planner", id);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "session-planner");
  await expect(page.locator('#workspaceList [data-open-workspace="medical-team"]')).toHaveCount(0);
  await expect(page.locator("#workspaceList .platform-nav-more-trigger")).toHaveCount(0);
});

async function openAsFixture(page, path, id) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible();
  await page.waitForFunction(({ id, profileTitle }) => {
    const user = window.platformAuthStore?.getCurrentUser?.();
    return window.__footballScienceAppReady && user?.id === id && user.title === profileTitle;
  }, { id, profileTitle });
  await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
}

test("Academy deep links hydrate Squad and Schedule for coaches without a preview grant", async ({ page }) => {
  const id = "qa-academy-coach";
  await installAuthFixture(page, { id, role: "coach", canPreviewWorkspaces: false });
  const date = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
  const player = { id: "qa-training-guest", name: "QA Training Guest", rosterType: "academy", countsInSquad: false };
  const member = { playerId: player.id, from: date, days: { [date]: { status: "available", reason: "" } } };
  const records = {
    "football-player-profiles-v1": { players: [player], academy: { members: [member], calendar: {} } },
    "football-schedule-v1": { events: [{ id: "qa-training", date, title: "Training", type: "training", time: "08:17" }] },
  };
  await page.route("**/api/app-state**", route => {
    const keys = new URL(route.request().url()).searchParams.get("keys")?.split(",") || [];
    const found = keys.filter(key => records[key]);
    if (!found.length) return route.fallback();
    return route.fulfill({ json: {
      ok: true,
      entries: Object.fromEntries(found.map(key => [key, JSON.stringify(records[key])])),
      metadata: Object.fromEntries(found.map(key => [key, { revision: 1 }])),
      absentKeys: keys.filter(key => !records[key]),
    } });
  });
  await openAsFixture(page, "/?workspace=academy", id);
  const academy = page.locator("#academyWorkspace");
  const link = page.locator('#workspaceList > [data-open-workspace="academy"]');
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(academy.locator('[data-academy="week"]')).toHaveAttribute("aria-pressed", "true");
  await expect(academy).toContainText(player.name);
  await expect(academy.locator("thead")).toContainText("08:17");
  await expect(academy.locator('[data-academy="edit"]').first()).toBeEnabled();
  await page.locator('#workspaceList > [data-open-workspace="schedule"]').click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(academy).toBeEmpty();
  await link.click();
  await expect(academy).toContainText(player.name);
  await page.goBack();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
});

test("a role without Squad access cannot open or restore Academy", async ({ page }) => {
  const id = "qa-academy-analyst";
  await installAuthFixture(page, { id, role: "analyst", canPreviewWorkspaces: false, rememberedWorkspace: "academy" });
  await openAsFixture(page, "/?workspace=academy", id);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(page.locator('#workspaceList [data-open-workspace="academy"]')).toHaveCount(0);
  await expect(page.locator("#academyWorkspace")).toBeEmpty();
});

test("platform navigation keeps desktop labels and mobile workspace menus usable", async ({ page }) => {
  const id = "qa-preview-owner";
  await page.setViewportSize({ width: 1165, height: 764 });
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true });
  // Nutrition requires its own server grant, even for the preview owner.
  await page.route("**/api/nutrition?*", route => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    expect(request.headers().authorization).toBe(`Bearer qa-preview-token-${id}`);
    const view = new URL(request.url()).searchParams.get("view");
    expect(["access", "updates"]).toContain(view);
    return route.fulfill({ json: {
      ok: true, actorId: id, teamId: "22222222-3333-4444-8555-666666666666",
      ...(view === "updates" && { version: 0, rows: [] }),
    } });
  });
  await openAsFixture(page, "/?workspace=home", id);

  const sidebar = page.locator("#hubSidebar");
  const nav = sidebar.getByRole("navigation", { name: "Platform sections" });
  const moreTrigger = nav.locator('.platform-nav-more-trigger[aria-label="More sections"]');
  const more = nav.getByRole("menu", { name: "More platform sections" });
  const schedule = nav.getByRole("button", { name: "Schedule", exact: true });
  await expect(nav.getByRole("button", { name: "Nutrition", exact: true })).toBeVisible();
  await sidebar.getByRole("button", { name: "Expand sidebar" }).click();
  const hasReadableLabel = (button) => button.locator(".platform-nav-text").evaluate((text) => {
    const { width, height } = text.getBoundingClientRect();
    return width > 10 && height > 10 && getComputedStyle(text).clip === "auto";
  });

  for (const workspaceId of platformSidebarPrimaryOrder) {
    const item = nav.locator(`[data-open-workspace="${workspaceId}"]`);
    if (workspaceId === "academy") {
      await expect(item).toHaveCount(0);
      continue;
    }
    await expect.poll(() => hasReadableLabel(item)).toBe(true);
  }
  await expect.poll(() => hasReadableLabel(moreTrigger)).toBe(true);
  await expect.poll(() => sidebar.evaluate((node) => {
    const rail = node.getBoundingClientRect();
    return [...node.querySelectorAll(".platform-nav > .platform-nav-item, .platform-nav-more-trigger, .platform-sidebar-profile")]
      .every((item) => item.getBoundingClientRect().right <= rail.right);
  })).toBe(true);
  const tooltip = page.locator(".top-icon-menu-floating-label.is-visible");
  await schedule.hover();
  await expect(tooltip).toHaveCount(0);
  await schedule.click();
  await expect(schedule).toHaveClass(/is-active/);
  await expect(schedule).toHaveAttribute("aria-current", "page");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");

  await moreTrigger.click();
  await expect(more).toBeVisible();
  for (const workspaceId of platformSidebarMoreOrder) {
    const item = more.locator(`[data-open-workspace="${workspaceId}"]`);
    await expect(item).toBeVisible();
    await expect.poll(() => hasReadableLabel(item)).toBe(true);
  }
  await more.locator('[data-open-workspace="game-model"]').click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "game-model");
  await expect(page.locator('[data-workspace-view="game-model"]')).toHaveClass(/is-active/);
  await expect(moreTrigger).toHaveClass(/is-active/);
  await expect(more).toBeHidden();
  await expect(nav.locator('.platform-nav-more-item[data-open-workspace="game-model"]')).toHaveAttribute("aria-current", "page");

  await page.setViewportSize({ width: 940, height: 764 });
  await sidebar.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(schedule).toBeVisible();
  await expect.poll(() => hasReadableLabel(schedule)).toBe(false);
  await nav.getByRole("button", { name: "Sessions", exact: true }).hover();
  await expect(tooltip).toHaveText("Sessions");

  await page.setViewportSize({ width: 390, height: 760 });
  await expect.poll(() => sidebar.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    const bottomGap = window.innerHeight - bounds.bottom;
    return bottomGap > 0 && bottomGap <= 16
      && bounds.left > 0 && Math.abs(bounds.left - (window.innerWidth - bounds.right)) <= 1;
  })).toBe(true);
  await expect.poll(() => hasReadableLabel(schedule)).toBe(false);
  await moreTrigger.click();
  await expect(more).toBeVisible();
  await expect(more).toBeInViewport({ ratio: 0.95 });
  const admin = more.getByRole("button", { name: "Admin", exact: true });
  await expect.poll(() => admin.evaluate((node) => {
    const { right, top, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(right - 16, top + height / 2));
  })).toBe(true);
  const team = more.getByRole("button", { name: "Team", exact: true });
  await expect.poll(() => hasReadableLabel(team)).toBe(true);
  await team.click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "staff");

  const profileButton = sidebar.getByRole("button", { name: /open profile menu/i });
  await profileButton.click();
  await expect(profileButton).toHaveAttribute("aria-expanded", "true");
  const profileMenu = sidebar.locator("#profileMenu");
  await expect(profileMenu).toBeInViewport({ ratio: 0.95 });
  await profileMenu.getByRole("menuitem", { name: "Profile", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "my-profile");
});

test("Team opens the canonical login editor for the selected staff account", async ({ page, baseURL }) => {
  const id = "qa-staff-login-owner";
  const resets = [];
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  await page.route("**/api/send-reset", route => {
    const request = route.request();
    expect(new URL(request.url()).origin).toBe(origin);
    expect(request.method()).toBe("POST");
    expect(request.headers().authorization).toBe(`Bearer qa-preview-token-${id}`);
    resets.push(request.postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true, directory: [
    { id: "qa-staff-coach", role: "coach", status: "active", firstName: "Staff", lastName: "Coach", email: "coach@footballscience.test", username: "staff.coach" },
    { id: "qa-staff-player", role: "guest", status: "active", firstName: "Portal", lastName: "Player", playerOnly: true },
    { id: "qa-staff-unverified", role: "guest", status: "active", firstName: "Unverified", lastName: "Guest", staffIdentityUnknown: true },
  ] });
  await page.route("**/api/audit-log?limit=80", (route) => route.fulfill({ json: { ok: true, entries: [] } }));
  await openAsFixture(page, "/?workspace=staff", id);
  const staff = page.locator("#staffWorkspace");
  await staff.getByRole("button", { name: /Staff Coach/ }).click();
  await staff.getByRole("button", { name: "Manage login", exact: true }).click();

  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "admin");
  const editor = page.getByRole("dialog", { name: "Edit Staff Coach" });
  await expect(editor.getByRole("textbox", { name: "Email", exact: true })).toHaveValue("coach@footballscience.test");
  await expect(editor.getByRole("textbox", { name: "Username", exact: true })).toHaveValue("staff.coach");
  await expect(editor.locator('input[name="password"],input[name="passwordConfirm"]')).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "Send reset code", exact: true })).toBeEnabled();
  await expect(editor.locator('[data-admin-recovery]')).toHaveAttribute("data-recipient", "coach@footballscience.test");
  await editor.getByRole("button", { name: "Send reset code" }).click();
  await expect(editor.locator("#adminResetConfirm")).toContainText("coach@footballscience.test");
  expect(resets).toEqual([]);
  await editor.getByRole("button", { name: "Send reset code" }).click();
  await expect(editor.locator(".admin-security-status")).toContainText("Reset code sent");
  expect(resets).toEqual([{ userId: "qa-staff-coach", expectedEmail: "coach@footballscience.test" }]);
  const admin = page.locator("#adminWorkspace");
  await expect(admin).not.toContainText("Portal Player");
  await expect(admin).not.toContainText("Unverified Guest");

  for (const section of ["Profile", "Access", "Password"]) {
    await expect(editor.getByText(section, { exact: true })).toBeVisible();
  }
  const activity = editor.locator("details").filter({ hasText: "Account activity" });
  await expect(activity).toHaveJSProperty("open", false);
  await activity.locator("summary").press("Enter");
  await expect(activity.getByText(/Last sign[ -]in/i)).toBeVisible();
  await activity.locator("summary").click();

  await page.setViewportSize({ width: 390, height: 700 });
  await expect.poll(() => editor.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.left >= -1 && bounds.right <= window.innerWidth + 1
      && bounds.top >= -1 && bounds.bottom <= window.innerHeight + 1
      && node.scrollWidth <= node.clientWidth + 1;
  })).toBe(true);

  const editorBody = editor.locator(".admin-edit-user-body");
  expect(await editorBody.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  const save = editor.getByRole("button", { name: "Save", exact: true });
  const cancel = editor.getByRole("button", { name: "Cancel", exact: true });
  await expect(save).toBeInViewport({ ratio: 0.95 });
  await expect(cancel).toBeInViewport({ ratio: 0.95 });
  await activity.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 0.95 });
  await expect(cancel).toBeInViewport({ ratio: 0.95 });

  await editor.getByRole("textbox", { name: "Username", exact: true }).fill("unsaved.staff.qa");
  await cancel.click();
  await expect(editor).toHaveCount(0);

  await admin.locator('.admin-user-main[data-admin-select-user="qa-staff-coach"]').click();
  await expect(editor.getByRole("textbox", { name: "Username", exact: true })).toHaveValue("staff.coach");
  await editor.getByRole("button", { name: "Close", exact: true }).click();

  await admin.locator(`.admin-user-main[data-admin-select-user="${id}"]`).click();
  const selfEditor = admin.getByRole("dialog", { name: "Edit Workspace Preview" });
  for (const field of ["role", "status", "teamId"]) {
    await expect(selfEditor.locator(`select[name="${field}"]`)).toBeDisabled();
  }
});

test("No staff department is preselected in Admin or Team when creating an account", async ({ page }) => {
  const id = "qa-add-staff-admin";
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true });
  for (const [workspace, add, form] of [
    ["admin", '[data-admin-panel="users"] [data-admin-open-create-user]', "#adminCreateUserForm"],
    ["staff", "[data-staff-open-create-user]", "#staffUserForm"],
  ]) {
    await openAsFixture(page, "/?workspace=" + workspace, id);
    await page.locator(add).first().click();
    await expect(page.locator(form + ' input[name="department"]')).toHaveValue("");
    await expect(page.locator(form)).toContainText("New staff inherit access");
  }
});

test("Admin directory preserves the server's missing department hint alongside the usual display labels", async ({ page }) => {
  const id = "qa-directory-hint";
  const staff = { id: "31000000-1000-4000-8000-000000000003", role: "coach", status: "active",
    department: "Football", clubId: "club-ncc", teamId: "team-ncc-first", departmentSuggestionMissing: true };
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true, directory: [staff] });
  await openAsFixture(page, "/?workspace=admin", id);
  await expect.poll(() => page.evaluate(target =>
    window.platformAuthStore.getUsers().find(user => user.id === target), staff.id)).toMatchObject(staff);
});

test("Admin can confirm an existing department or move staff without treating a profile-only edit as approval", async ({ page }) => {
  const id = "qa-scope-admin";
  const staff = { id: "31000000-1000-4000-8000-000000000002", role: "coach", status: "active",
    firstName: "Sample", lastName: "Staff", email: "sample@footballscience.test", username: "sample.staff",
    clubId: "club-ncc", teamId: "team-ncc-first", department: "Football" };
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true, directory: [staff] });
  const updates = [];
  await page.route("**/api/admin-users**", route => {
    if (route.request().method() !== "PUT") return route.fallback();
    const { assignStaffDepartment, department } = route.request().postDataJSON();
    updates.push({ assignStaffDepartment, department });
    return route.fulfill({ json: { ok: true, user: staff } });
  });
  for (const action of ["title", "approve", "move"]) {
    await openAsFixture(page, "/?workspace=admin", id);
    await page.locator('.admin-user-main[data-admin-select-user="' + staff.id + '"]').click();
    const editor = page.getByRole("dialog", { name: "Edit Sample Staff" });
    if (action === "title") await editor.locator('input[name="title"]').fill("Test coach");
    if (action === "approve") await editor.getByRole("checkbox", { name: /Confirm this team/ }).check();
    if (action === "move") await editor.locator('input[name="department"]').fill("Analysis");
    const count = updates.length;
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => updates.length).toBe(count + 1);
    expect(updates.at(-1)).toEqual({ assignStaffDepartment: action === "title" ? undefined : true, department: action === "move" ? "Analysis" : "Football" });
  }
});

test("Admin separates the searchable Users directory from Clubs & teams without changing saved settings", async ({ page }) => {
  const id = "qa-admin-directory-owner";
  const team = {
    clubId: "club-qa-directory",
    clubName: "QA Directory Club",
    teamId: "team-qa-directory-first",
    teamName: "QA Directory First Team",
  };
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true, directory: [
    { ...team, id: "qa-dir-willow", role: "coach", status: "active", firstName: "Willow", lastName: "Coach", email: "coach.staff@footballscience.test", username: "northcoach" },
    { ...team, id: "qa-dir-river", role: "analyst", status: "active", firstName: "River", lastName: "Analyst", email: "review.staff@footballscience.test", username: "qa.analysis" },
    { ...team, id: "qa-dir-portal", role: "guest", status: "active", firstName: "Portal", lastName: "Player", playerOnly: true },
  ] });
  await page.route("**/api/audit-log?limit=80", (route) => route.fulfill({ json: { ok: true, entries: [] } }));
  await openAsFixture(page, "/?workspace=admin", id);

  const admin = page.locator("#adminWorkspace");
  const nav = admin.getByRole("navigation", { name: "Admin sections" });
  const usersTab = nav.getByRole("button", { name: "Staff accounts", exact: true });
  const clubsTab = nav.getByRole("button", { name: "Clubs & teams", exact: true });
  const users = admin.locator('[data-admin-panel="users"]');
  const clubs = admin.locator('[data-admin-panel="clubs"]');
  const permissions = admin.locator('[data-admin-panel="permissions"]');
  const search = users.getByRole("searchbox", { name: "Search users" });
  const willow = users.locator('.admin-user-main[data-admin-select-user="qa-dir-willow"]');
  const river = users.locator('.admin-user-main[data-admin-select-user="qa-dir-river"]');

  await expect(usersTab).toHaveAttribute("aria-current", "page");
  await expect(users).toBeVisible();
  await expect(clubs).toBeHidden();
  await expect(permissions).toBeHidden();
  await expect(willow).toBeVisible();
  await expect(river).toBeVisible();
  await expect(users).not.toContainText("Portal Player");

  const storedSettings = () => page.evaluate(() => [
    localStorage.getItem("football-platform-structure-v1"),
    localStorage.getItem("football-workspace-hub-v3"),
  ]);
  const savedBefore = await storedSettings();
  for (const query of ["Willow Coach", "coach.staff@footballscience.test", "  NORTHCOACH  "]) {
    await search.fill(query);
    await expect(willow).toBeVisible();
    await expect(river).toBeHidden();
  }
  await search.fill("qa-nobody-matches");
  await expect(willow).toBeHidden();
  await expect(river).toBeHidden();
  await search.fill("northcoach");

  await clubsTab.click();
  await expect(clubsTab).toHaveAttribute("aria-current", "page");
  await expect(users).toBeHidden();
  await expect(clubs).toBeVisible();
  await expect(clubs.getByRole("heading", { name: "QA Directory Club", exact: true })).toBeVisible();
  const teamRow = clubs.locator(".admin-organization-team").filter({ hasText: "QA Directory First Team" });
  await expect(teamRow.getByRole("button", { name: "Add user", exact: true })).toBeVisible();
  const setup = clubs.locator("[data-admin-structure-setup]");
  await expect(setup).toHaveJSProperty("open", false);
  await setup.getByText("Add club or team", { exact: true }).click();
  const draft = clubs.locator('#adminClubForm input[name="clubName"]');
  await draft.fill("Unsaved QA Club Name");

  await usersTab.click();
  await expect(search).toHaveValue("northcoach");
  await expect(willow).toBeVisible();
  await expect(river).toBeHidden();
  await search.fill("");
  await expect(river).toBeVisible();
  await clubsTab.click();
  await expect(draft).toHaveValue("Unsaved QA Club Name");
  expect(await storedSettings()).toEqual(savedBefore);
});

test("Admin hides unused panels and keeps recent activity collapsed until opened", async ({ page }) => {
  const id = "qa-admin-activity-owner";
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true });
  let auditSummary = "QA initial audit entry";
  await page.route("**/api/audit-log?limit=80", (route) => {
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().authorization).toBe(`Bearer qa-preview-token-${id}`);
    return route.fulfill({ json: { ok: true, entries: [{
      id: "qa-admin-activity",
      action: "qa.admin.activity",
      summary: auditSummary,
      createdAt: "2026-11-30T12:00:00Z",
    }] } });
  });
  await openAsFixture(page, "/?workspace=admin", id);

  const admin = page.locator("#adminWorkspace");
  const nav = admin.getByRole("navigation", { name: "Admin sections" });
  const permissionsTab = nav.getByRole("button", { name: "Permissions", exact: true });
  const permissions = admin.locator('[data-admin-panel="permissions"]');
  await expect(nav.getByRole("button", { name: "Staff accounts", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(admin.locator("#platformAppearanceForm, .platform-install-admin-panel, .pr-card")).toHaveCount(0);
  await expect(permissions).toBeHidden();

  await permissionsTab.click();
  await expect(permissionsTab).toHaveAttribute("aria-current", "page");
  await expect(permissions).toBeVisible();
  const activity = permissions.locator("details.admin-audit-card");
  const disclosure = activity.locator("summary").filter({ hasText: "Recent Admin Activity" });
  for (const title of ["Workspace access", "Transfer Room access"]) {
    const section = permissions.locator("details").filter({ hasText: title });
    await expect(section.locator(":scope > summary")).toBeVisible();
    await expect(section).toHaveJSProperty("open", false);
  }
  const refresh = activity.getByRole("button", { name: "Refresh", exact: true });
  await expect(disclosure).toBeVisible();
  await expect(activity).toHaveJSProperty("open", false);
  await expect(refresh).toBeHidden();

  await disclosure.press("Enter");
  await expect(activity.getByText(auditSummary, { exact: true })).toBeVisible();
  auditSummary = "QA refreshed audit entry";
  await refresh.click();
  await expect(activity.getByText(auditSummary, { exact: true })).toBeVisible();
  await expect(activity).toHaveJSProperty("open", true);
  await expect(permissionsTab).toHaveAttribute("aria-current", "page");

  await disclosure.click();
  await expect(activity).toHaveJSProperty("open", false);
  await expect(activity.getByText(auditSummary, { exact: true })).toBeHidden();
});

for (const role of ["admin", "team-admin", "club-admin", "coach", "analyst"]) {
  test("Skunk Room: a non-owner " + role + " cannot use a link, cached selection or navigation event", async ({ page }) => {
    const id = "qa-not-owner-" + role;
    await page.setViewportSize({ width: role === "analyst" ? 390 : 1180, height: 763 });
    await installAuthFixture(page, { id, role, canPreviewWorkspaces: false, rememberedWorkspace: "skunks" });
    const requests = [];
    await page.route("**/api/skunks**", route => {
      requests.push(route.request().method());
      return route.fulfill({ status: 403, json: { ok: false } });
    });
    await openAsFixture(page, "/?workspace=skunks", id);
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
    await expect(page.locator('#workspaceList .platform-nav-more, [data-open-workspace="skunks"], [data-sidebar-open="skunks"]')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "skunks" } })));
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
    await expect(page.locator("#skunksWorkspace")).toBeHidden();
    expect(requests).toEqual([]);
  });
}

for (const [id, role] of [["qa-other-platform-admin", "admin"], ["qa-coach", "coach"]]) {
  test(`${role} without the account grant cannot open preview workspaces through other navigation`, async ({ page }) => {
    await installAuthFixture(page, { id, role, canPreviewWorkspaces: false, rememberedWorkspace: "staff" });
    await openAsFixture(page, "/?workspace=game-model", id);

    const nav = page.getByRole("navigation", { name: "Platform sections" });
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
    await expect(nav.locator(".platform-nav-more-trigger")).toHaveCount(0);
    for (const workspaceId of platformSidebarMoreOrder) {
      await expect(page.locator(`[data-open-workspace="${workspaceId}"]:visible`)).toHaveCount(0);
    }

    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "admin" } }));
    });
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
    await expect(page.getByRole("navigation", { name: "Admin sections" })).toHaveCount(0);
    await nav.locator('[data-open-workspace="schedule"]').click();
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
    await page.evaluate(() => {
      history.replaceState({ footballScienceWorkspaceId: "scouting" }, "", "/?workspace=scouting");
      history.pushState({ footballScienceWorkspaceId: "schedule" }, "", "/?workspace=schedule");
    });
    await page.goBack();
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
    await expect(page.locator('[data-workspace-view="scouting"]')).not.toHaveClass(/is-active/);
  });
}

test("a signed Player Brief opens the recipient portal without granting access to the Gameplan editor", async ({ page }) => {
  const id = "qa-brief-recipient";
  const grantedToken = "qa-signed-player-brief";
  const briefPath = "/?workspace=gameplan&playerBrief=1";
  await installAuthFixture(page, { id, role: "coach", canPreviewWorkspaces: false });
  await page.route("**/api/gameplan-player-brief?token=**", (route) => {
    const token = new URL(route.request().url()).searchParams.get("token");
    return token === grantedToken
      ? route.fulfill({ json: { ok: true, plan: { title: "QA match" }, player: { name: "QA recipient" },
        brief: { headline: "QA published player brief" }, receipt: {} } })
      : route.fulfill({ status: 401, json: { ok: false, reason: "The brief link is invalid." } });
  });

  await openAsFixture(page, `${briefPath}&token=${grantedToken}`, id);
  const workspace = page.locator('[data-workspace-view="gameplan"]');
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "player-brief");
  await expect(workspace.getByRole("heading", { name: "QA published player brief" })).toBeVisible();
  await expect(workspace.locator("[data-gameplan-tab]")).toHaveCount(0);

  await openAsFixture(page, `${briefPath}&token=invalid`, id);
  await expect(workspace.getByRole("heading", { name: "Brief unavailable" })).toBeVisible();
  await expect(workspace.getByText("The brief link is invalid.")).toBeVisible();
  await expect(workspace.locator("[data-gameplan-tab]")).toHaveCount(0);

  await openAsFixture(page, briefPath, id);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(workspace).not.toHaveClass(/is-active/);
});
