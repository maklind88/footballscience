import { expect, test } from "@playwright/test";
import { platformDefaultTeamId } from "../src/core/app-runtime-constants.mjs";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";

test.use({ serviceWorkers: "block" });

const themeKey = "football-platform-theme-mode-v1";
const pinKey = `fs_sidebar_v1_${platformDefaultTeamId}`;

async function openSettings(page, baseURL, { theme = "light", owner = true, installPrefs = { dismissedAt: "2026-01-01" } } = {}) {
  // Only static assets can reach the real origin, even when verifying a production build.
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    return url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { actor, writes } = await installSetPiecesCentralFixture(page);
  actor.app_metadata.role = owner ? "admin" : "coach";
  Object.assign(actor.user_metadata, {
    firstName: "Nora", lastName: "Holm", teamId: platformDefaultTeamId, team: "North Carolina Courage",
  });
  const title = owner ? "Head Coach" : "Assistant Coach";
  const profile = { ...actor, user_metadata: { ...actor.user_metadata, title } };
  await page.route("**/api/admin-users?me=1", route => route.fulfill({
    json: { ok: true, user: actor, canPreviewWorkspaces: owner },
  }));
  await page.route("**/api/admin-users", route => route.fulfill({ json: { ok: true, users: [profile] } }));

  // Give the synthetic session a real account preference read/write cycle.
  const accountUpdates = [];
  await page.exposeFunction("readSettingsAccount", () => ({ data: { user: actor }, error: null }));
  await page.route("**/npm/@supabase/supabase-js@2/**", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      const session = ${JSON.stringify({ access_token: "qa-settings", user: actor })};
      window.supabase = { createClient: () => ({ auth: {
        getSession: async () => ({ data: { session }, error: null }),
        refreshSession: async () => ({ data: { session }, error: null }),
        getUser: window.readSettingsAccount,
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      } }) };`,
  }));
  await page.route("https://qa.supabase.co/auth/v1/user", route => {
    expect(route.request().method()).toBe("PUT");
    const update = route.request().postDataJSON();
    accountUpdates.push(update);
    Object.assign(actor.user_metadata, update.data);
    return route.fulfill({ json: actor });
  });
  await page.addInitScript(({ themeKey, theme, installPrefs }) => {
    if (!localStorage.getItem(themeKey)) localStorage.setItem(themeKey, theme);
    localStorage.setItem("footballscience-install-app-prefs-v1", JSON.stringify(installPrefs));
  }, { themeKey, theme, installPrefs });
  // Wait for the late directory refresh before interacting with controls.
  async function waitForSettings() {
    await page.waitForFunction(title => window.__footballScienceAppReady &&
      window.platformAuthStore?.getCurrentUser?.()?.title === title, title);
    await page.evaluate(() => document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click());
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "settings");
  }
  await page.goto("/?workspace=settings", { waitUntil: "domcontentloaded" });
  await waitForSettings();
  return { view: page.locator("#settingsWorkspace"), writes, accountUpdates, waitForSettings };
}

test("The account menu can reopen Settings for staff without privileged workspaces", async ({ page, baseURL }) => {
  await openSettings(page, baseURL, { owner: false });
  await expect(page.locator("#workspaceList .platform-nav-more")).toHaveCount(0);
  await page.locator("#profileMenuButton").click();
  await page.locator("#profileMenuProfile").click();
  await expect(page.locator("#profileForm")).toBeVisible();
  await page.locator("#profileMenuButton").click();
  await page.locator('#profileMenu [data-open-workspace="settings"]').click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings", exact: true })).toBeVisible();
});

for (const [width, height, theme] of [[1470, 753, "light"], [1180, 763, "dark"], [768, 1024, "light"], [320, 650, "dark"]]) {
  test(`Settings fits at ${width}px in ${theme} mode and opens the personal profile`, async ({ page, baseURL }, info) => {
    await page.setViewportSize({ width, height });
    const { view } = await openSettings(page, baseURL, { theme });
    await expect(view).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-theme-mode", theme);
    await expect(view.locator(`input[name="settingsTheme"][value="${theme}"]`)).toBeChecked();
    await expect(view.locator('[data-settings-action="notifications"]')).toBeVisible();
    await expect(view.locator('[data-settings-action="storage"]')).toBeVisible();
    await expect(view.locator('.settings-device [data-install-app-surface="settings"] button')).toContainText("Install app");
    await expect(view.locator('[data-settings-pin="scouting"]')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`settings-${width}-${theme}.png`), fullPage: true });
    const overflow = await view.evaluate(root => [root, ...root.querySelectorAll("button, label, summary")]
      .filter(el => el.offsetWidth && (el.getBoundingClientRect().left < -1 || el.getBoundingClientRect().right > innerWidth + 1))
      .map(el => el.id || el.className));
    expect(overflow).toEqual([]);
    if (width === 320) {
      await view.locator("label").filter({ hasText: "Light" }).click();
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "light");
    }
    await view.locator('[data-settings-action="profile"]').click();
    await expect(page.locator("#profileForm")).toBeVisible();
    await expect(page.locator("#profileWorkspace .profile-title")).toHaveText("Nora Holm");
  });
}

test("Theme and sidebar controls stay in sync with the account menu and shortcut rail", async ({ page, baseURL }) => {
  const { view, accountUpdates, waitForSettings } = await openSettings(page, baseURL);
  const select = page.locator("#platformThemeModeSelect");
  const radio = mode => view.locator(`input[name="settingsTheme"][value="${mode}"]`);
  await radio("dark").press("Space");
  await expect(select).toHaveValue("dark");
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForSettings();
  await expect(radio("dark")).toBeChecked();
  await page.locator("#profileMenuButton").click();
  await page.locator('#profileMenu [data-profile-theme="light"]').click();
  await expect(radio("light")).toBeChecked();
  await page.keyboard.press("Escape");
  await radio("auto").press("Space");
  await expect(select).toHaveValue("auto");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "light");

  const labels = view.locator('[data-settings-action="sidebar"]');
  const toggle = page.locator("#sidebarToggle");
  const expanded = await toggle.getAttribute("aria-expanded");
  await expect(labels).toHaveAttribute("aria-checked", expanded);
  await labels.click();
  await expect(toggle).toHaveAttribute("aria-expanded", String(expanded !== "true"));
  await toggle.click();
  await expect(labels).toHaveAttribute("aria-checked", expanded);
  expect(accountUpdates).toEqual([]);
});

test("Install app stays available under This device after reminders are dismissed", async ({ page, baseURL }) => {
  const { view } = await openSettings(page, baseURL, { owner: false });
  const device = view.locator(".settings-device");
  await expect(device.getByRole("heading")).toHaveText("This device");
  await page.locator("#profileMenuButton").click();
  const menu = page.locator("#profileMenu");
  await expect(menu).toBeVisible();
  await expect(menu).not.toContainText(/Install app|App installed/i);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    window.__qaInstallCalls = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => { window.__qaInstallCalls++; };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
  });
  const install = device.locator('[data-install-app-action="install"]');
  await expect(install).toHaveAccessibleName(/^Install app/);
  await expect(page.locator("#platformInstallPromptHost")).toBeEmpty();
  await install.click();
  await expect(device.locator('[data-install-app-status="installed"]')).toContainText("App installed");
  await expect(device.locator("[data-install-app-action]")).toHaveCount(0);
  expect(await page.evaluate(() => window.__qaInstallCalls)).toBe(1);
  await view.locator('[data-settings-action="profile"]').click();
  await expect(page.locator("#profileForm")).toBeVisible();
  await page.locator("#profileMenuButton").click();
  await expect(menu).not.toContainText(/Install app|App installed/i);
  await menu.locator('[data-open-workspace="settings"]').click();
  await expect(device.locator('[data-install-app-status="installed"]')).toBeVisible();
});

test.describe("Settings on iPhone", () => {
  test.use({
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1",
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  });
  for (const dismissed of [true, false]) {
    test(`Install app opens one Home Screen guide with reminders ${dismissed ? "off" : "on"}`, async ({ page, baseURL }) => {
      const { view } = await openSettings(page, baseURL, { installPrefs: dismissed ? { dismissedAt: "2026-01-01" } : {} });
      const install = view.locator('.settings-device [data-install-app-action="guide"]');
      await expect(install).toHaveAccessibleName("Install app Add to Home Screen");
      const prompt = page.locator("#platformInstallPromptHost");
      await expect(prompt).toBeEmpty();
      await install.click();
      const guide = page.getByRole("dialog", { name: "Add to Home Screen" });
      await expect(guide.getByRole("listitem").first()).toContainText("Share");
      await page.keyboard.press("Escape");
      await expect(guide).toBeHidden();
      await expect(install).toBeFocused();
      await view.locator('[data-settings-action="profile"]').click();
      await expect(page.locator("#profileForm")).toBeVisible();
      if (dismissed) await expect(prompt).toBeEmpty();
      else await expect(prompt.locator('[data-install-app-action="guide"]')).toBeVisible();
    });
  }
});

test("Settings reuses the staff notification and storage dialogs", async ({ page, baseURL }) => {
  const { view } = await openSettings(page, baseURL);
  await view.locator('[data-settings-action="notifications"]').click();
  const notifications = page.getByRole("dialog", { name: "Desktop notifications" });
  await expect(notifications).toBeVisible();
  await notifications.getByRole("button", { name: "Close", exact: true }).click();
  await expect(notifications).toBeHidden();
  await expect(view.locator('[data-settings-action="notifications"]')).toBeFocused();
  await view.locator('[data-settings-action="storage"]').click();
  const storage = page.getByRole("dialog", { name: "Storage health" });
  await expect(storage).toBeVisible();
  // The close button moves as the report and forecast fill in above it.
  await expect(storage).toContainText("Available storage information read. No data was changed.");
  await expect(storage.locator("[data-storage-forecast]")).toBeVisible();
  await storage.getByRole("button", { name: "Close storage health" }).click();
  await expect(storage).toBeHidden();
  await expect(view).toBeVisible();
  await expect(view.locator('[data-settings-action="storage"]')).toBeFocused();
});

test("Club links use normal workspace navigation and retain one set of header tools", async ({ page, baseURL }) => {
  const { view } = await openSettings(page, baseURL);
  for (const target of ["staff", "admin"]) {
    await view.locator(`[data-settings-action="${target}"]`).click();
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", target);
    await expect(view).toHaveCount(0);
    await page.locator("#profileMenuButton").click();
    await page.locator('#profileMenu [data-open-workspace="settings"]').click();
    await expect(view).toBeVisible();
    await expect(page.locator(".workspace-view.is-active .workspace-top-card #homeNotifications")).toHaveCount(1);
    await expect(page.locator(".workspace-view.is-active .workspace-top-card #platformChatDock")).toHaveCount(1);
  }
});

test("Settings favorites use the same team-scoped account preference as More", async ({ page, baseURL }) => {
  const { view, accountUpdates, writes } = await openSettings(page, baseURL);
  const pin = view.locator('[data-settings-pin="scouting"]');
  const rail = page.locator('#workspaceList > [data-open-workspace="scouting"]');
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await pin.click();
  await expect(rail).toBeVisible();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => accountUpdates).toEqual([{ data: { [pinKey]: ["scouting"] } }]);
  await page.locator(".platform-nav-more-trigger").click();
  await page.locator('[data-sidebar-pin="scouting"]').click();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await expect(rail).toHaveCount(0);
  await expect.poll(() => accountUpdates[1]).toEqual({ data: { [pinKey]: [] } });
  expect(writes.filter(write => write.key === "football-workspace-hub-v3")).toEqual([]);
});

test("Settings caps favorites at three and allows replacing one without dropping the others", async ({ page, baseURL }) => {
  const { view, accountUpdates } = await openSettings(page, baseURL);
  const pin = id => view.locator(`[data-settings-pin="${id}"]`);
  const selected = view.locator('[data-settings-pin][aria-pressed="true"]');
  for (const id of ["scouting", "idp", "schedule"]) {
    await pin(id).click();
    await expect(pin(id)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(selected).toHaveCount(3);
  await expect(pin("session-planner")).toBeDisabled();
  await expect.poll(() => accountUpdates.at(-1)?.data[pinKey]).toEqual(["schedule", "idp", "scouting"]);
  await pin("idp").click();
  await expect(pin("session-planner")).toBeEnabled();
  await pin("session-planner").click();
  await expect(selected).toHaveCount(3);
  await expect(pin("idp")).toBeDisabled();
  await expect.poll(() => accountUpdates.at(-1)?.data[pinKey]).toEqual(["session-planner", "schedule", "scouting"]);
});

test("A coach without preview access keeps personal settings without owner shortcuts", async ({ page, baseURL }) => {
  const { view, accountUpdates } = await openSettings(page, baseURL, { owner: false });
  await expect(view.getByRole("region", { name: "Staff presence" })).toContainText("The platform admin can see your last sign-in");
  await expect(view.locator('[data-settings-action="profile"]')).toBeVisible();
  await expect(view.locator('[data-settings-action="notifications"]')).toBeVisible();
  await expect(view.locator('[data-settings-pin="admin"], [data-settings-pin="scouting"]')).toHaveCount(0);
  await expect(view.locator('[data-settings-action="admin"]')).toBeHidden();
  await expect(view.locator('[data-settings-action="staff"]')).toBeHidden();
  expect(accountUpdates).toEqual([]);
});
