import { midnatt, midnattColor } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

function parseRgb(value) {
  const match = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?/i);
  if (!match) return null;
  return {
    rgb: match.slice(1, 4).map(Number),
    alpha: match[4] === undefined ? 1 : Number(match[4]),
  };
}

function luminance({ rgb: [red, green, blue] }) {
  const values = [red, green, blue].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
}

function contrastRatio(foreground, background) {
  const foregroundLum = luminance(foreground);
  const backgroundLum = luminance(background);
  const lighter = Math.max(foregroundLum, backgroundLum);
  const darker = Math.min(foregroundLum, backgroundLum);
  return (lighter + 0.05) / (darker + 0.05);
}

async function expectColor(locator, property, rgb, pseudoElement = null) {
  await expect.poll(async () => {
    const color = await locator.evaluate((element, { property, pseudoElement }) =>
      getComputedStyle(element, pseudoElement).getPropertyValue(property), { property, pseudoElement });
    return parseRgb(color);
  }, { message: `${locator} ${property}` }).toEqual({ rgb, alpha: 1 });
}

async function waitForPlatformShell(page) {
  await page.waitForFunction(
    () => {
      const shell = document.getElementById("hubShell");
      const login = document.getElementById("loginScreen");
      return Boolean(
        window.__footballScienceAppReady &&
          document.body?.dataset.appReady === "true" &&
          shell &&
          !shell.hidden &&
          login &&
          login.hidden &&
          !document.body.classList.contains("is-booting")
      );
    },
    null,
    { timeout: 20_000 }
  );
}

async function collectThemeRows(page, rootSelector, auditName) {
  return page.evaluate(
    ({ rootSelector: selector, auditName: name }) => {
      function parseAlpha(value) {
        const match = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?/i);
        if (!match) return 0;
        return match[4] === undefined ? 1 : Number(match[4]);
      }

      function visible(element) {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width >= 8 && rect.height >= 8 && style.visibility !== "hidden" && style.display !== "none";
      }

      function effectiveBackground(element) {
        let node = element;
        while (node && node.nodeType === Node.ELEMENT_NODE) {
          const background = window.getComputedStyle(node).backgroundColor;
          if (parseAlpha(background) >= 0.2) return background;
          node = node.parentElement;
        }
        return window.getComputedStyle(document.body).backgroundColor;
      }

      const root = document.querySelector(selector) || document.body;
      const candidates = [
        root,
        ...root.querySelectorAll(
          [
            "button",
            "input",
            "select",
            "textarea",
            "a",
            "[role='button']",
            "[role='tab']",
            "[class*='-hero']",
            "[class*='-card']",
            "[class*='-panel']",
            "[class*='-row']",
            "[class*='-item']",
            "[class*='-chip']",
            "[class*='-pill']",
            "[class*='-badge']",
          ].join(", ")
        ),
      ];

      return candidates
        .filter((element, index, list) => list.indexOf(element) === index)
        .filter(visible)
        .slice(0, 90)
        .map((element) => {
          const style = window.getComputedStyle(element);
          const className = typeof element.className === "string" ? element.className : "";
          return {
            name,
            tagName: element.tagName.toLowerCase(),
            className,
            color: style.color,
            backgroundColor: style.backgroundColor,
            effectiveBackgroundColor: effectiveBackground(element),
            isPrimaryAction: element.matches("button[type='submit'], .primary, .is-primary, .primary-button, #workspaceList > .is-active, .platform-nav-more-trigger.is-active"),
            isSurface: element.matches(
              [
                ".platform-sidebar",
                ".platform-topbar",
                ".workspace-view",
                "[class*='-hero']",
                "[class*='-card']",
                "[class*='-panel']",
                "[class*='-row']",
                "[class*='-item']",
              ].join(", ")
            ),
            isMuted: element.matches("small, [class*='-muted'], [class*='-meta'], [class*='-subtitle'], [class*='-hint'], [class*='-empty']"),
          };
        });
    },
    { rootSelector, auditName }
  );
}

function assertDarkThemeRows(rows, auditName) {
  expect.soft(rows.length, `${auditName} should expose themed surfaces`).toBeGreaterThan(0);

  for (const row of rows) {
    const text = parseRgb(row.color);
    const background = parseRgb(row.effectiveBackgroundColor);
    if (!text || !background || background.alpha < 0.2) continue;

    const ratio = contrastRatio(text, background);
    const backgroundLum = luminance(background);
    const minimumRatio = row.isPrimaryAction ? 4.5 : row.isMuted ? 2.7 : 3.0;

    expect.soft(ratio, `${row.name}:${row.tagName}.${row.className} needs readable dark-mode contrast`).toBeGreaterThanOrEqual(minimumRatio);

    if (row.isSurface && !row.isPrimaryAction) {
      expect.soft(backgroundLum, `${row.name}:${row.tagName}.${row.className} should not leak a light surface in dark mode`).toBeLessThan(0.54);
    }
  }
}

test("dark mode foundation keeps all major workspaces visually consistent and readable", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.localStorage.setItem("football-platform-theme-mode-v1", "dark");
  });

  await page.goto("/");
  await waitForPlatformShell(page);

  await expect(page.locator("body")).toHaveClass(/is-dark-mode/);
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");

  assertDarkThemeRows(await collectThemeRows(page, "body", "shell"), "shell");

  for (const workspaceId of [
    "player-profiles",
    "schedule",
    "periodization",
    "medical-team",
    "session-planner",
    "idp",
    "scouting",
    "gameplan",
    "transfer-room",
    "analysis-room",
    "staff",
    "admin",
    "set-pieces-room",
  ]) {
    const navItem = page.locator(`[data-open-workspace="${workspaceId}"]`).first();
    if (!(await navItem.count())) continue;
    if (!(await navItem.isVisible())) {
      await page.locator(".platform-nav-more").evaluate((element) => {
        element.open = true;
      }).catch(() => {});
    }
    if (!(await navItem.isVisible())) continue;

    await navItem.click();
    await expect(navItem).toHaveClass(/is-active/);
    assertDarkThemeRows(await collectThemeRows(page, ".workspace-view.is-active", workspaceId), workspaceId);
  }

  expect(pageErrors).toEqual([]);
});

for (const viewport of [{ width: 1000, height: 800 }, { width: 390, height: 844 }]) {
  test(`floating shortcuts and Home stay in sync at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(new Date("2026-08-24T16:00:00Z"));
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      localStorage.setItem("football-player-profiles-v1", JSON.stringify({
        rosterVersion: "qa-home-theme-v1",
        schemaVersion: 3,
        players: [
          { id: "theme-player-today", name: "Avery Stone", birthDate: "2001-08-24" },
          { id: "theme-player-upcoming", name: "Blake River", birthDate: "2000-08-27" },
        ],
        removedPlayerIds: [],
      }));
    });
    await page.goto("/?workspace=home");
    await waitForPlatformShell(page);

    const sidebar = page.locator(".platform-sidebar");
    const profile = sidebar.locator("#profileMenuButton");
    const select = sidebar.getByLabel("Theme mode");
    const schedule = sidebar.locator('.platform-nav-item[data-open-workspace="schedule"]');
    const legend = page.locator("#dashboardSchedulePreview .dashboard-schedule-legend");
    const home = page.locator(".platform-home-view.is-active");
    const birthday = home.locator(".home-timeline .home-birthday-row");
    const railBlue = [21, 34, 53];
    const railLight = [239, 246, 255];
    const indicator = midnatt.action;

    await profile.click();
    for (const [mode, focusColor, panel] of [
      ["light", [0, 102, 204], [255, 255, 255]],
      ["dark", indicator, midnatt.panel],
    ]) {
      await select.selectOption(mode);
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
      await expectColor(sidebar, "background-color", mode === "dark" ? midnatt.elevated : panel);
      const activeHome = sidebar.locator('[data-open-workspace="home"][aria-current="page"]');
      await expectColor(activeHome, "background-color", mode === "dark" ? midnatt.selected : railBlue);
      await expectColor(activeHome, "color", mode === "dark" ? midnatt.action : railLight);
      await expectColor(sidebar.locator("#profileMenu"), "background-color", panel);
      await select.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(select).toBeFocused();
      await expectColor(select, "outline-color", focusColor);
      await expect(select).toHaveCSS("outline-style", "solid");

      const isDark = mode === "dark";
      await expectColor(home, "background-color", isDark ? midnatt.page : [245, 245, 247]);
      await expectColor(home.locator(".platform-home-hero"), "background-color", isDark ? midnatt.page : [245, 245, 247]);
      await expect(home.locator(".platform-home-hero")).toHaveCSS("box-shadow", "none");
      await expectColor(page.locator(".platform-content"), "background-color", isDark ? midnatt.page : [245, 245, 247]);
      for (const selector of [
        ".dashboard-presentation-card", ".dashboard-upcoming-lineup-card",
        ".dashboard-schedule-month-card", ".leaderboard-home-summary", ".home-timeline",
      ]) {
        const card = home.locator(selector).first();
        await expect(card).toBeVisible();
        // Compact actions share a surface with their parent instead of painting a separate panel.
        await expect.poll(() => card.evaluate((element) => {
          for (let node = element; node; node = node.parentElement) {
            const color = getComputedStyle(node).backgroundColor;
            if (color !== "rgba(0, 0, 0, 0)") return color;
          }
        }), { message: selector + " panel colour" }).toBe("rgb(" + panel.join(", ") + ")");
        if (isDark) await expect(card).toHaveCSS("box-shadow", "none");
      }
      await expectColor(home.locator(".platform-home-hero .workspace-heading"), "color", isDark ? midnatt.text : [17, 24, 39]);
      await expect(home.locator(".platform-home-welcome")).toHaveCount(0);
      await expect(birthday).toBeVisible();
      await expect(birthday).toContainText("Avery Stone");
      await expect(birthday).toContainText("Turns 25");
      await expect(home.locator(".home-day-list")).not.toContainText("Blake River");
      const todayStyles = await birthday.locator(".home-copy small").evaluate((text) => {
        let node = text;
        while (node.parentElement && getComputedStyle(node).backgroundColor === "rgba(0, 0, 0, 0)") node = node.parentElement;
        return { text: getComputedStyle(text).color, background: getComputedStyle(node).backgroundColor };
      });
      expect(contrastRatio(parseRgb(todayStyles.text), parseRgb(todayStyles.background))).toBeGreaterThanOrEqual(4.5);
      await expect(home.locator(".dashboard-schedule-day.is-match").first()).toHaveCSS(
        "background-color", isDark ? midnattColor("danger", 0.11) : /^rgba\(255, 59, 48, 0\.14\)$/
      );

      for (const [category, color] of [
        ["match", isDark ? midnatt.danger : [255, 59, 48]],
        ["training", isDark ? midnatt.info : [10, 132, 255]],
        ["travel", isDark ? midnatt.warning : [255, 159, 10]],
        ["recovery", isDark ? midnatt.success : [50, 173, 190]],
      ]) {
        await expectColor(legend.locator(`.is-${category} i`), "background-color", color);
      }
    }

    await select.selectOption("auto");
    await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("body")).toHaveAttribute("data-theme-mode", "dark");
    await profile.click();

    const chatLauncher = page.locator(".dashboard-chat-launcher");
    const presentationButton = home.locator("[data-dashboard-open-presentation]").first();
    await expect(home).toHaveCSS("box-shadow", "none");
    await expect(home.locator("#dashboardGrid")).toHaveCSS("box-shadow", "none");
    for (const selector of [".dashboard-chat-widget-root", ".dashboard-chat-widget", ".dashboard-chat-launcher"]) {
      const layer = page.locator(selector);
      await expect(layer).toHaveCSS("box-shadow", "none");
      await expect(layer).toHaveCSS("filter", "none");
    }
    await expect(presentationButton).toHaveCSS("box-shadow", "none");
    await expect(home.locator(".dashboard-schedule-day.is-today")).toHaveCSS("box-shadow", /inset/);
    if (viewport.width > 820) {
      await chatLauncher.hover();
      await expect(chatLauncher).toHaveCSS("box-shadow", "none");
      await presentationButton.hover();
      await expect(presentationButton).toHaveCSS("box-shadow", "none");
    }
    await page.keyboard.press("Tab");
    await presentationButton.focus();
    await expect(presentationButton).toHaveCSS("outline-style", "solid");
    await expectColor(presentationButton, "outline-color", indicator);
    await expect(presentationButton).toHaveCSS("box-shadow", "none");

    if (viewport.width > 820) {
      await schedule.hover();
      const tooltip = page.getByRole("tooltip");
      await expect(tooltip).toHaveText("Schedule");
      await expect(tooltip).toHaveCSS("opacity", "1");
      await expectColor(tooltip, "background-color", midnatt.elevated);
    }

    await schedule.click();
    await expect(schedule).toHaveAttribute("aria-current", "page");
    await expectColor(schedule, "background-color", midnatt.selected);
    await expectColor(schedule, "color", midnatt.action);
    expect(await schedule.evaluate(el => getComputedStyle(el, "::before").content)).toBe("none");
  });
}
