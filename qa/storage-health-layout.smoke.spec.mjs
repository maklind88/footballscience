import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function openTestDialog(page, dark, syncOnly = false) {
  // Use the real dialog and theme without starting the app or an account session.
  await page.route("**/qa-storage-layout", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/platform-theme-foundation.css">
    </head><body class="${dark ? "is-dark-mode" : ""}" data-theme-mode="${dark ? "dark" : "light"}">
      <button id="open">Storage health</button>
    </body></html>`,
  }));
  await page.goto("/qa-storage-layout");
  return page.evaluate(async syncOnly => {
    const { openStorageHealth } = await import("/src/core/storage-health-dialog.mjs");
    localStorage.setItem("qa-recovery", "private draft contents");
    const before = Object.entries(localStorage);
    document.querySelector("#open").focus();
    window.platformAuthStore = { getStorageHealthScope: () => "qa-team" };
    await openStorageHealth({
      documentRef: document,
      storage: localStorage,
      indexedDB: { databases: async () => [] },
      navigatorRef: { storage: {
        estimate: async () => ({ usage: 2 ** 30, quota: 10 * 2 ** 30 }),
        persisted: async () => true,
      } },
      hasSaveWarning: () => true,
      getLocalSaveReports: () => syncOnly ? [] : [{ label: "Session Planner", quota: true, confirmedWriteAttempt: true }],
    });
    return before;
  }, syncOnly);
}

test("a good quota estimate never masks a sync warning", async ({ page }) => {
  await openTestDialog(page, false, true);
  const dialog = page.locator("dialog[data-storage-health]");
  await expect(dialog.locator("[data-storage-forecast]")).toHaveAttribute("data-level", "ok");
  await expect(dialog.locator(".storage-alerts")).toContainText("Saving or sync needs attention");
  await expect(dialog.locator(".storage-alerts")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

for (const [width, height, theme] of [[1180, 753, "light"], [320, 640, "dark"]]) {
  test(`Storage health prioritizes save issues and keeps close reachable at ${width}px · ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const before = await openTestDialog(page, theme === "dark");
    const dialog = page.getByRole("dialog", { name: "Storage health", exact: true });
    const close = dialog.getByRole("button", { name: "Close storage health", exact: true });
    const body = dialog.locator(".storage-health-body");
    const forecast = body.locator("[data-storage-forecast]");
    const warning = body.locator(".storage-alerts").getByText(/Session Planner/).first();
    const summary = body.locator("summary").filter({ hasText: "Technical details" });
    await expect(forecast.locator("meter")).toHaveAttribute("aria-valuetext", "10% used");
    await expect(forecast).toContainText("9 GiB left");
    await expect(warning).toBeInViewport();
    await expect(dialog.locator(".storage-alerts")).not.toContainText("Saving or sync needs attention");
    await expect(summary).toBeVisible();
    expect(await summary.evaluate(el => el.closest("details").open)).toBe(false);
    for (const section of [forecast, summary]) {
      expect(await section.evaluate(el => {
        const alerts = el.closest("dialog").querySelector(".storage-alerts");
        return Boolean(alerts.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      })).toBe(true);
    }
    await expect(dialog).not.toContainText("private draft contents");
    await expect(dialog).toBeInViewport({ ratio: 0.99 });
    await expect(close).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({ path: info.outputPath(`storage-health-${width}.png`) });

    await summary.click();
    expect(await summary.evaluate(el => el.closest("details").open)).toBe(true);
    await expect.poll(() => body.evaluate(el => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    })).toBeGreaterThan(0);
    expect(await body.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(close).toBeInViewport({ ratio: 0.99 });

    await page.evaluate(() => dispatchEvent(new CustomEvent("platform:user-change")));
    await expect(dialog).toContainText("Account or team changed");
    await expect(dialog).not.toContainText("Session Planner");
    await expect(forecast).toHaveCount(0);
    await close.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("#open")).toBeFocused();
    expect(await page.evaluate(() => Object.entries(localStorage))).toEqual(before);
  });
}
