import { midnattColor } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const dangerBackground = /^rgb\(185, 28, 28\)$/;

test("platform confirmation dialog resolves cancel and confirm actions", async ({ page }) => {
  await page.goto("/?workspace=schedule");
  await expect(page.locator("body")).toHaveAttribute("data-app-ready", "true");
  await expect(page.locator("#dashboardClubLogoImage")).toBeHidden();

  await page.evaluate(() => {
    window.__backgroundDeleteKeys = 0;
    document.addEventListener("keydown", (event) => {
      if (event.key === "Delete") window.__backgroundDeleteKeys += 1;
    });
    window.__platformConfirmResult = "pending";
    void import("/src/core/platform-confirm-dialog.mjs").then(({ confirmPlatformAction }) => {
      void confirmPlatformAction({
        eyebrow: "Clip Bank",
        title: "Remove clip?",
        message: "Remove this clip from the player's IDP Clip Bank?",
        confirmLabel: "Remove",
        tone: "danger",
        win: window,
      }).then((result) => {
        window.__platformConfirmResult = result;
      });
    });
  });

  await expect(page.locator(".platform-confirm-dialog")).toBeVisible();
  await expect(page.locator(".platform-confirm-dialog h2")).toHaveText("Remove clip?");
  await expect(page.locator(".platform-confirm-message")).toContainText("Remove this clip");
  await expect(page.locator("[data-platform-confirm-club-mark]")).toHaveClass(/has-logo/);
  await expect(page.locator("[data-platform-confirm-logo]")).toHaveAttribute(
    "src",
    /north-carolina-courage\.svg/
  );
  await expect(page.locator(".platform-confirm-mark-dot, .platform-confirm-mark-stem")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCSS("background-color", dangerBackground);
  await page.getByRole("button", { name: "Remove" }).press("Delete");
  expect(await page.evaluate(() => window.__backgroundDeleteKeys)).toBe(0);
  await page.locator("body").evaluate((body) => body.classList.add("is-dark-mode"));
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCSS("background-color", dangerBackground);
  const close = page.getByRole("button", { name: "Close confirmation" });
  await close.hover();
  await expect.poll(() => close.evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    const icon = button.firstElementChild.getBoundingClientRect();
    const dialog = button.closest(".platform-confirm-dialog").getBoundingClientRect();
    const closeInsets = [bounds.top - dialog.top, dialog.right - bounds.right];
    const iconInsets = [icon.top - bounds.top, bounds.bottom - icon.bottom, icon.left - bounds.left, bounds.right - icon.right];
    return {
      square: Math.abs(bounds.width - bounds.height) < 1,
      equalCornerGaps: Math.abs(closeInsets[0] - closeInsets[1]) < 1,
      centeredIcon: Math.abs(iconInsets[0] - iconInsets[1]) < 1 && Math.abs(iconInsets[2] - iconInsets[3]) < 1,
    };
  })).toEqual({ square: true, equalCornerGaps: true, centeredIcon: true });
  await close.click();
  await expect.poll(() => page.evaluate(() => window.__platformConfirmResult)).toBe(false);
  await expect(page.locator(".platform-confirm-dialog")).toHaveCount(0);

  await page.evaluate(() => {
    window.__platformConfirmResult = "pending";
    void import("/src/core/platform-confirm-dialog.mjs").then(({ confirmPlatformAction }) => {
      void confirmPlatformAction({
        eyebrow: "Admin",
        title: "Remove user?",
        message: "Remove this user from the platform?",
        confirmLabel: "Remove",
        tone: "danger",
        win: window,
      }).then((result) => {
        window.__platformConfirmResult = result;
      });
    });
  });

  await expect(page.locator(".platform-confirm-dialog")).toBeVisible();
  await expect(page.locator("[data-platform-confirm-logo]")).toHaveAttribute("src", /north-carolina-courage\.svg/);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => page.evaluate(() => window.__platformConfirmResult)).toBe(true);
});

test("platform confirmation uses the shared action color in both themes", async ({ page }) => {
  await enableSelectablePlatformTheme(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.locator("#hubShell")).toBeVisible();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-app-ready", "true");
  await expect(body).toHaveAttribute("data-theme-mode", "light");
  await page.evaluate(async () => {
    const { confirmPlatformAction } = await import("/src/core/platform-confirm-dialog.mjs");
    void confirmPlatformAction({ title: "Continue?", win: window });
  });

  const button = page.getByRole("button", { name: "Confirm", exact: true });
  await expect(button).toHaveCSS("background-color", /^rgb\(0, 102, 204\)$/);
  await expect(button).toHaveCSS("color", /^rgb\(255, 255, 255\)$/);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(body).toHaveAttribute("data-theme-mode", "dark");
  await expect(button).toHaveCSS("background-color", midnattColor("action"));
  await expect(button).toHaveCSS("color", midnattColor("actionText"));
  await page.keyboard.press("Escape");
  await expect(button).toHaveCount(0);
});

test("platform confirmation resolves the current club on open and falls back only to its initials", async ({ page }) => {
  await page.goto("/?workspace=schedule");
  await expect(page.locator("body")).toHaveAttribute("data-app-ready", "true");

  await page.evaluate(async () => {
    const { configurePlatformConfirmIdentity, confirmPlatformAction } = await import("/src/core/platform-confirm-dialog.mjs");
    window.__testConfirmIdentity = { logoUrl: "/assets/team-logos/north-carolina-courage.svg", logoInitials: "NCC" };
    configurePlatformConfirmIdentity(window, () => window.__testConfirmIdentity);
    void confirmPlatformAction({ title: "Delete plan?", tone: "danger", win: window });
  });
  await expect(page.locator("[data-platform-confirm-logo]")).toHaveAttribute("src", /north-carolina-courage\.svg/);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await page.evaluate(async () => {
    const { confirmPlatformAction } = await import("/src/core/platform-confirm-dialog.mjs");
    window.__testConfirmIdentity = { logoUrl: "/assets/team-logos/missing-club.svg", logoInitials: "NEW" };
    void confirmPlatformAction({ title: "Delete plan?", tone: "danger", win: window });
  });

  const logo = page.locator("[data-platform-confirm-logo]");
  await expect(logo).toHaveAttribute("src", /missing-club\.svg/);
  await logo.dispatchEvent("error");
  await expect(logo).toBeHidden();
  await expect(page.locator("[data-platform-confirm-club-mark]")).toHaveClass(/is-fallback/);
  await expect(page.locator("[data-platform-confirm-logo-fallback]")).toHaveText("NEW");
  await expect(page.locator("[data-platform-confirm-logo-fallback]")).toBeVisible();
});
