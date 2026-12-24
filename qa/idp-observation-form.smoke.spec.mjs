import { expect, test } from "@playwright/test";
import { midnattColor } from "./helpers/midnatt-colors.mjs";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

for (const width of [1180, 760, 390, 320]) {
  test(`Staff can start a note directly on the only focus at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 550 : 763 });
    if (width === 760) {
      await enableSelectablePlatformTheme(page);
      await page.addInitScript(() => localStorage.setItem("football-platform-theme-mode-v1", "dark"));
    }
    const profile = { playerId: "keeper", playerName: "Alex Wickenheiser", position: "Goalkeeper" };
    const focus = { id: "focus-a", status: "Active", focusLevel: "main", category: "Technical",
      title: "Appropriate save selection and execution based on ball-carrier/striker distance" };
    const writes = [];
    await page.route("**/api/idp**", (route) => {
      const request = route.request();
      if (request.method() !== "GET") writes.push(request.method());
      const action = new URL(request.url()).searchParams.get("action");
      const json = action === "dashboard" ? { players: [{ profile }] }
        : action === "player" ? { profile, focuses: [focus] } : {};
      return route.fulfill({ json });
    });
    await page.goto("/?workspace=idp");
    await page.getByRole("button", { name: profile.playerName, exact: true }).click();
    const add = page.getByRole("button", { name: "Add observation", exact: true });
    await add.click();
    const dialog = page.getByRole("dialog", { name: "Add observation", exact: true });
    const note = dialog.getByRole("textbox", { name: "Note", exact: true });
    await expect(note).toBeFocused();
    await expect(dialog).toContainText(profile.playerName);
    await expect(dialog.locator(".idp-form-focus-title")).toHaveText(focus.title);
    await expect(dialog.getByRole("combobox", { name: "Change focus" })).toHaveCount(0);
    await expect(dialog.locator("[name=focusId]")).toHaveValue(focus.id);
    await expect(dialog.getByRole("button", { name: "Add observation" })).toBeInViewport({ ratio: 1 });
    await expect(note).toBeInViewport({ ratio: 1 });
    await dialog.screenshot({ path: info.outputPath(`observation-${width}.png`) });
    await page.keyboard.type("Fast feet");
    const type = dialog.getByRole("combobox", { name: "Observation type" });
    await type.selectOption("Training Observation");
    const selected = dialog.getByRole("button", { name: "Training" });
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    // Wait for the selected style to settle before comparing it with the other options.
    const activeBg = width === 760 ? midnattColor("selected") : "rgb(15, 118, 110)";
    await expect(selected).toHaveCSS("background-color", activeBg);
    if (width === 760) await expect(selected).toHaveCSS("color", midnattColor("action"));
    await expect(dialog.getByRole("button", { name: "Match", exact: true })).not.toHaveCSS("background-color", activeBg);
    await type.selectOption("Performance Note");
    await expect(dialog.locator(".idp-observation-more span")).toHaveText("Performance Note");
    const body = dialog.locator(".idp-form-dialog-body");
    expect(await body.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await expect(note).toHaveValue("Fast feet");
    await page.keyboard.press("Escape");
    await expect(add).toBeFocused();
    expect(writes).toEqual([]);
  });
}
