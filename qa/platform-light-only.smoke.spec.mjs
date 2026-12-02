import { expect, test } from "@playwright/test";

const themeKey = "football-platform-theme-mode-v1";

for (const [width, saved, path] of [
  [1440, "dark", "player-profiles"],
  [390, "auto", "schedule"],
  [390, null, "home"],
]) {
  test(`staff platform stays light at ${width}px with saved theme ${saved ?? "unset"}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(({ themeKey, saved }) => {
      if (saved) localStorage.setItem(themeKey, saved);
      window.__qaDarkThemeApplied = false;
      new MutationObserver((records) => {
        if (records.some(({ target, attributeName, oldValue }) => target === document.body
          && (oldValue?.includes("is-dark-mode") || (attributeName === "data-theme-mode" && oldValue === "dark")))) {
          window.__qaDarkThemeApplied = true;
        }
        if (document.body?.classList.contains("is-dark-mode") || document.body?.dataset.themeMode === "dark") {
          window.__qaDarkThemeApplied = true;
        }
      }).observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["class", "data-theme-mode"] });
    }, { themeKey, saved });

    await page.goto(`/?workspace=${path}`);
    await expect(page.locator(`[data-workspace-view="${path}"].is-active`)).toBeVisible();
    const body = page.locator("body");
    const assertLight = async () => {
      await expect(body).toHaveAttribute("data-theme-mode", "light");
      await expect(body).not.toHaveClass(/is-dark-mode/);
      await expect(body).toHaveCSS("color-scheme", "light");
      expect(await page.evaluate((key) => ({
        bootedDark: window.__qaDarkThemeApplied,
        saved: localStorage.getItem(key),
      }), themeKey)).toEqual({ bootedDark: false, saved });
    };

    await assertLight();
    await page.locator("#profileMenuButton").click();
    const menu = page.locator("#profileMenu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("combobox", { name: "Theme mode" })).toHaveCount(0);
    await expect(menu.getByRole("menuitem", { name: "Log out" })).toBeVisible();
    await page.emulateMedia({ colorScheme: "light" });
    await page.emulateMedia({ colorScheme: "dark" });
    await assertLight();

    await page.reload();
    await expect(page.locator(`[data-workspace-view="${path}"].is-active`)).toBeVisible();
    await assertLight();
  });
}

test("staff platform starts light before the runtime on a dark system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript((key) => localStorage.setItem(key, "dark"), themeKey);
  await page.route("**/app.js*", (route) => route.abort());
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("head meta[name=color-scheme]")).toHaveAttribute("content", "light");
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "light");
  await expect(page.locator("body")).not.toHaveClass(/is-dark-mode/);
  await expect(page.locator("#platformThemeModeSelect")).toBeHidden();
});
