import { expect, test } from "@playwright/test";
import { platformSidebarMoreOrder } from "../src/core/workspace-defaults.mjs";

const rememberedWorkspaceKey = "football-workspace-last-active-local-v1";
const profileTitle = "Workspace preview QA profile";

async function installAuthFixture(page, { id, role, canPreviewWorkspaces, rememberedWorkspace }) {
  const user = {
    id,
    email: `${id}@footballscience.test`,
    app_metadata: { role, status: "active" },
    user_metadata: { firstName: "Workspace", lastName: "Preview" },
  };
  const profile = { ...user, user_metadata: { ...user.user_metadata, title: profileTitle } };
  await page.addInitScript(({ key, rememberedWorkspace }) => {
    window.__footballScienceQaForceCentralState = true;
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
      : { ok: true, users: [profile] } });
  });
  await page.route("**/api/app-state**", (route) => {
    const keys = new URL(route.request().url()).searchParams.get("keys") || "";
    return route.fulfill({ json: { ok: true, entries: {}, metadata: {}, absentKeys: keys.split(",").filter(Boolean) } });
  });
}

async function openAsFixture(page, path, id) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible();
  await page.waitForFunction(({ id, profileTitle }) => {
    const user = window.platformAuthStore?.getCurrentUser?.();
    return window.__footballScienceAppReady && user?.id === id && user.title === profileTitle;
  }, { id, profileTitle });
  await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
}

test("the granted platform administrator can navigate to preview workspaces from More", async ({ page }) => {
  const id = "qa-preview-owner";
  await installAuthFixture(page, { id, role: "admin", canPreviewWorkspaces: true });
  await openAsFixture(page, "/?workspace=home", id);

  const nav = page.getByRole("navigation", { name: "Platform sections" });
  await expect(nav.locator('[data-open-workspace="session-planner"]')).toBeVisible();
  await nav.locator('.platform-nav-more-trigger[aria-label="More sections"]').click();
  const more = nav.getByRole("menu", { name: "More platform sections" });
  await expect(more).toBeVisible();
  for (const workspaceId of platformSidebarMoreOrder) {
    await expect(more.locator(`[data-open-workspace="${workspaceId}"]`)).toBeVisible();
  }
  await more.locator('[data-open-workspace="game-model"]').click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "game-model");
  await expect(page.locator('[data-workspace-view="game-model"]')).toHaveClass(/is-active/);
});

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
