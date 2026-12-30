import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block", viewport: { width: 1384, height: 825 } });

test.beforeEach(async ({ page, baseURL }) => {
  // Install the network boundary first. Only the shell and static assets use the host.
  const origin = new URL(baseURL).origin;
  await page.routeWebSocket("**/*", socket => socket.close());
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { actor } = await installSetPiecesCentralFixture(page);
  await page.route("**/api/admin-users**", route => route.fulfill({ json:
    new URL(route.request().url()).searchParams.has("me")
      ? { ok: true, user: actor, canPreviewWorkspaces: true }
      : { ok: true, users: [actor], roles: ["admin", "coach"] },
  }));
  await page.route("**/api/player-account-requests**", route => route.fulfill({
    json: { ok: true, players: [], accounts: [], requests: [], invitations: [] },
  }));
});

async function ready(page, workspace) {
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isHydrated());
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", workspace);
}

test("IDP reload returns to the chosen player and Goals", async ({ page }) => {
  const profile = { playerId: "qa-detail", playerName: "QA Detail", status: "active" };
  await page.route("**/api/idp?*", route => {
    const params = new URL(route.request().url()).searchParams;
    const json = params.get("action") === "dashboard" ? { players: [{ profile, overallStatus: "On Track" }] }
      : params.get("action") === "player" && params.get("playerId") === profile.playerId ? { profile, goals: [] } : {};
    return route.fulfill({ json });
  });
  await page.goto("/?workspace=idp");
  await ready(page, "idp");
  const root = page.locator("#idpWorkspace");
  await root.locator('[data-idp-player="qa-detail"]').click();
  const goals = root.getByRole("button", { name: "Goals", exact: true });
  await goals.click();
  const check = async () => {
    await expect(root.getByRole("heading", { name: profile.playerName, exact: true })).toBeVisible();
    await expect(goals).toHaveAttribute("aria-pressed", "true");
    await expect(root.locator(".idp-goals-board")).toBeVisible();
  };
  await check();
  await page.locator('#workspaceList [data-open-workspace="schedule"]').first().click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await page.locator('#workspaceList [data-open-workspace="idp"]').first().click();
  await check();
  await page.reload();
  await ready(page, "idp");
  await check();
});

for (const [workspace, label, control, panel, selection] of [
  ["medical-team", "History", '[data-medical-ops-tab="history"]', "[data-medical-history-search]"],
  ["admin", "Permissions", '[data-admin-section="permissions"]', '[data-admin-panel="permissions"]', "page"],
  ["staff", "Player App", '[data-team-account-view="player"]', "#teamPlayerAppWorkspace [data-player-linked-accounts]"],
]) {
  test(`${workspace} reload returns to ${label}`, async ({ page }) => {
    await page.goto(`/?workspace=${workspace}`);
    await ready(page, workspace);
    const button = page.locator(control);
    await button.click();
    const check = async () => {
      await expect(button).toHaveAttribute(selection ? "aria-current" : "aria-pressed", selection || "true");
      await expect(page.locator(panel)).toBeVisible();
    };
    await check();
    await page.reload();
    await ready(page, workspace);
    await check();
  });
}
