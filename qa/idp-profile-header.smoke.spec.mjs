import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

for (const width of [1180, 1024, 390]) {
  test(`IDP player header keeps Squad's notification and chat controls at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 763 });
    if (width === 1024) {
      await enableSelectablePlatformTheme(page);
      await page.addInitScript(() => localStorage.setItem("football-platform-theme-mode-v1", "dark"));
    }
    const profile = { playerId: "qa-header", playerName: "Alex Wickenheiser", position: "Goalkeeper" };
    await page.route("**/api/idp?*", (route) => {
      const action = new URL(route.request().url()).searchParams.get("action");
      const json = action === "dashboard" ? { players: [{ profile, overallStatus: "New Clips To Review" }] }
        : action === "player" ? { profile, focuses: [] } : {};
      return route.fulfill({ json });
    });
    await page.goto("/?workspace=player-profiles");
    const tools = page.locator("#hubShell .platform-masthead");
    const squad = page.locator(".squad-command-bar.workspace-top-card");
    await expect(squad.locator("#homeNotifications")).toBeInViewport();
    const original = await tools.elementHandle();
    const squadChat = await squad.locator("#platformChatDock").boundingBox();
    const titleSize = await squad.locator("h1").evaluate((node) => getComputedStyle(node).fontSize);
    await squad.screenshot({ path: info.outputPath("squad.png") });

    await page.locator('#workspaceList [data-open-workspace="idp"]').click();
    const root = page.locator("#idpWorkspace");
    await root.getByRole("button", { name: profile.playerName, exact: true }).click();
    const header = root.locator(".idp-header.is-player-context");
    const bell = header.locator("#homeNotifications");
    const chat = header.locator("#platformChatDock");
    await expect(header.getByRole("heading", { name: profile.playerName })).toBeVisible();
    await expect(header.locator("h1")).toHaveCSS("font-size", titleSize);
    await expect(header.locator(".idp-profile-header-status")).toBeVisible();
    await expect(bell).toBeInViewport({ ratio: 1 });
    await expect(chat).toBeInViewport({ ratio: 1 });
    await expect(tools).toHaveCount(1);
    expect(await tools.evaluate((node, previous) => node === previous, original)).toBe(true);
    const chatBox = await chat.boundingBox();
    const bellBox = await bell.boundingBox();
    await header.screenshot({ path: info.outputPath("idp-player.png") });
    expect(bellBox.x + bellBox.width).toBeLessThanOrEqual(chatBox.x);
    expect(chatBox.width).toBe(squadChat.width);
    expect(chatBox.height).toBe(squadChat.height);
    const actions = header.getByLabel("Open quick actions");
    if (width >= 1024) {
      expect(Math.abs(chatBox.x - squadChat.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(chatBox.y - squadChat.y)).toBeLessThanOrEqual(1);
      const box = await actions.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(bellBox.x);
      expect(Math.abs(box.y + box.height / 2 - chatBox.y - chatBox.height / 2)).toBeLessThan(1);
    } else {
      // IDP has two local menus, which move below the shared tools on phones.
      const identity = await header.locator(".workspace-top-card__identity").boundingBox();
      expect(identity.x + identity.width).toBeLessThanOrEqual(bellBox.x);
      expect((await actions.boundingBox()).y).toBeGreaterThanOrEqual(chatBox.y + chatBox.height);
    }
    await bell.click();
    await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bell).toBeFocused();
    await actions.click();
    await expect(header.getByRole("menu", { name: "Quick actions" })).toBeInViewport({ ratio: 1 });
    await actions.click();
    await root.getByRole("button", { name: "Goals", exact: true }).click();
    await expect(chat).toBeInViewport({ ratio: 1 });
    await root.getByRole("button", { name: "Squad", exact: true }).click();
    await expect(root.locator(".is-overview-mode .workspace-top-card #homeNotifications")).toBeVisible();
    expect(await tools.evaluate((node, previous) => node === previous, original)).toBe(true);
  });
}
