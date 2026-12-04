import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

const workspaces = [
  ["home", "Home"],
  ["schedule", "Schedule", "#scheduleTodayButton"],
  ["periodization", "Periodization", "#periodizationMonthSelect"],
  ["medical-team", "Medical Room", ".medical-header-dates button"],
  ["session-planner", "Session Planner", ".session-date-strip button"],
  ["player-profiles", "Squad Room", "[data-player-profile-new-open]"],
  ["idp", "Player Development"],
  ["analysis-room", "Analysis Room", ".analysis-room-tabs button"],
  ["set-pieces-room", "Set Pieces Room", '[data-set-piece-action="edit-mode"]'],
  ["game-model", "Game Model", "[data-gm-view]"],
  ["performance-room", "Performance Room", "[data-pr-focus]"],
  ["scouting", "Scouting", ".scouting-settings-menu summary"],
  ["gameplan", "Gameplan"],
  ["transfer-room", "Transfer Room"],
  ["staff", "Team"],
  ["admin", "Access & Users", ".admin-settings-nav button"],
  ["my-profile", "Profile"],
  ["settings", "Settings"],
];

for (const [mode, width] of [["light", 1418], ["dark", 390]]) {
  test(`Workspace top cards show the club and fit at ${width}px in ${mode} mode`, async ({ page, baseURL }) => {
    test.setTimeout(100_000);
    const origin = new URL(baseURL).origin;
    await page.setViewportSize({ width, height: 780 });
    await page.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
        ? route.continue() : route.abort();
    });
    const fixture = await installSetPiecesCentralFixture(page);
    await page.route("**/api/admin-users**", (route) => {
      const profile = new URL(route.request().url()).searchParams.get("me") === "1";
      return route.fulfill({ json: profile
        ? { ok: true, user: fixture.actor, canPreviewWorkspaces: true }
        : { ok: true, users: [fixture.actor], roles: ["admin", "coach"] } });
    });
    await enableSelectablePlatformTheme(page);
    await page.addInitScript((mode) => {
      localStorage.setItem("football-platform-theme-mode-v1", mode);
      localStorage.setItem("footballscience-install-app-prefs-v1", JSON.stringify({ dismissedAt: "2026-12-04T16:00:00Z" }));
    }, mode);

    for (const [id, title, controlSelector] of workspaces) {
      await test.step(title, async () => {
        await page.goto(`/?workspace=${id}`, { waitUntil: "domcontentloaded" });
        const view = page.locator(".workspace-view.is-active");
        const header = view.locator(".workspace-top-card").first();
        const heading = header.getByRole("heading", { name: title, level: 1, exact: true });
        const mark = header.locator(".workspace-top-card__mark");
        const club = header.locator(".workspace-top-card__club");
        await expect(page.locator("body")).toHaveAttribute("data-active-workspace", id);
        await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
        await expect(heading).toBeVisible();
        await expect(club).toHaveText("North Carolina Courage");
        await expect(mark.locator("img")).toBeVisible();
        await expect.poll(() => mark.locator("img").evaluate((logo) => logo.naturalWidth)).toBeGreaterThan(0);
        await expect(header).toHaveCSS("border-radius", "8px");
        await expect(header).toHaveCSS("box-shadow", "none");
        await expect(heading).toHaveCSS("font-size", width > 540 ? "32px" : "26.4px");
        const fits = await header.evaluate((card) => {
          const bounds = card.getBoundingClientRect();
          return [...card.querySelectorAll(".workspace-top-card__identity, .workspace-top-card__title, .workspace-top-card__mark")]
            .every((node) => {
              const rect = node.getBoundingClientRect();
              return rect.width > 0 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
            });
        });
        expect(fits).toBe(true);
        if (controlSelector) await expect(view.locator(controlSelector).first()).toBeVisible();
      });
    }
  });
}
