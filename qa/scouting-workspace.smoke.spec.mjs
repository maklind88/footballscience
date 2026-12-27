import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import {
  openScoutingDatabaseTab,
  startScoutingDatabaseLoad,
  waitForScoutingRows,
} from "./helpers/scouting-database-readiness.mjs";

const workspaceHubKey = "football-workspace-hub-v3";
const playerProfilesKey = "football-player-profiles-v1";
const scoutingAccessRoles = ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"];
const qaDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.dirname(qaDir);

function getFallbackCompareRecordOutsideFirstPage() {
  const importSource = fs.readFileSync(path.join(projectRoot, "scouting-import-data.js"), "utf8");
  const context = { window: {} };
  vm.runInNewContext(importSource, context);
  const database = context.window.__footballScienceBundledScoutingDatabase;
  const records = Array.isArray(database.records) ? database.records : [];
  const sortedRecords = [...records].sort((a, b) => (Number(b?.[9]) || 0) - (Number(a?.[9]) || 0) || String(a?.[1] || "").localeCompare(String(b?.[1] || "")));
  const record = sortedRecords[120] || sortedRecords[records.length - 1];
  return {
    id: String(record?.[0] || ""),
    name: String(record?.[1] || ""),
  };
}

async function dismissDashboardModal(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const isOpen = await page.evaluate(() => {
      const modalRoot = document.getElementById("dashboardModalRoot");
      return Boolean(modalRoot && !modalRoot.hidden);
    });

    if (isOpen) {
      const closeButton = page
        .locator(
          "button[data-dashboard-news-dismiss], button[data-dashboard-tutorial-never], button[data-dashboard-tutorial-save], button[data-dashboard-modal-close], [data-dashboard-news-dismiss]"
        )
        .first();

      if ((await closeButton.count()) > 0) {
        await closeButton.click({ force: true }).catch(() => {});
      }
    }

    await page.waitForTimeout(150);
  }
}

async function bootApp(page) {
  const pageErrors = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  page.on("dialog", async (dialog) => {
    await dialog.dismiss().catch(() => {});
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
  await page.waitForFunction(() => Boolean(window.footballScienceDataSafety), null, { timeout: 15_000 });
  await page.waitForTimeout(450);
  await dismissDashboardModal(page);
  return { pageErrors };
}

async function openWorkspace(page, workspaceId, viewId = workspaceId) {
  await dismissDashboardModal(page);
  const visibleTrigger = page.locator(`[data-open-workspace="${workspaceId}"]:visible`).first();
  if ((await visibleTrigger.count()) > 0) {
    await visibleTrigger.click();
  } else {
    await page.evaluate((targetWorkspaceId) => {
      window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: targetWorkspaceId } }));
    }, workspaceId);
  }
  await dismissDashboardModal(page);
  await expect(page.locator(`[data-workspace-view="${viewId}"].is-active`)).toBeVisible();
}

async function seedScoutingAccess(page, scoutingState = null) {
  await page.addInitScript(
    ({ key, state }) => {
      window.localStorage.removeItem("football-scouting-v1");
      if (state) {
        window.localStorage.setItem("football-scouting-v1", JSON.stringify(state));
      }
      window.localStorage.setItem(
        key,
        JSON.stringify({
          activeWorkspaceId: "home",
          workspaceAccess: {
            home: { view: ["admin", "coach"], edit: ["admin", "coach"] },
            scouting: { view: ["admin", "coach"], edit: ["admin", "coach"] },
          },
        })
      );
    },
    { key: workspaceHubKey, state: scoutingState }
  );
}

async function seedScoutingAccessForRoles(page, roles = scoutingAccessRoles, scoutingState = null) {
  await page.addInitScript(
    ({ key, accessRoles, state }) => {
      window.localStorage.removeItem("football-scouting-v1");
      if (state) {
        window.localStorage.setItem("football-scouting-v1", JSON.stringify(state));
      }
      window.localStorage.setItem(
        key,
        JSON.stringify({
          activeWorkspaceId: "home",
          workspaceAccess: {
            home: { view: accessRoles, edit: accessRoles },
            scouting: { view: accessRoles, edit: accessRoles },
          },
        })
      );
    },
    { key: workspaceHubKey, accessRoles: roles, state: scoutingState }
  );
}

async function setQaCurrentRole(page, role) {
  await page.evaluate((nextRole) => {
    const user = {
      id: `qa-${nextRole}`,
      email: `${nextRole}@footballscience.test`,
      firstName: "QA",
      lastName: nextRole,
      username: `qa-${nextRole}`,
      role: nextRole,
      title: "QA",
      department: "Football",
      clubId: "club-ncc",
      clubName: "North Carolina Courage",
      teamId: "team-ncc-first",
      teamName: "North Carolina Courage",
      team: "North Carolina Courage",
      status: "active",
    };
    window.platformAuthStore?.writeUsers?.([user]);
    window.platformAuthStore?.setCurrentUser?.(user.id);
  }, role);
  await expect.poll(() => page.evaluate(() => document.body.dataset.userRole || ""), { timeout: 10_000 }).toBe(role);
}

async function nextPaint(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function loadScoutingDatabase(page) {
  await startScoutingDatabaseLoad(page, { startTimeout: 15_000 });
  return waitForScoutingRows(page, { timeout: 75_000 });
}

async function prepareScoutingDatabase(page) {
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);

  await openWorkspace(page, "scouting");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "scouting");
  await expect(page.locator(".scouting-tab.is-active")).toContainText("Shadow XI");

  await page.locator('.scouting-tab[data-scouting-tab="database"]').click();
  await expect(page.locator(".scouting-tab.is-active")).toContainText("Database");
  await expect(page.locator("#dashboardModalRoot")).toBeHidden();

  return loadScoutingDatabase(page);
}

async function getStableSearchTerm(firstRow) {
  const rowText = await firstRow.innerText();
  return rowText
    .split(/\s+/)
    .map((part) => part.replace(/[^a-z0-9]/gi, ""))
    .find((part) => part.length >= 3)
    ?.slice(0, 4)
    .toLowerCase() || "a";
}

async function selectMatchingPositionFilter(page) {
  return page.evaluate(() => {
    const workspace = document.querySelector('[data-workspace-view="scouting"].is-active');
    const select = workspace?.querySelector('[data-scouting-filter="position"]');
    const row = workspace?.querySelector("[data-scouting-record-row]");
    const positionText = row?.querySelector(".scouting-record-position")?.textContent?.trim() || "";
    if (!select || !positionText) {
      return "";
    }
    const option = Array.from(select.options).find((entry) => {
      const value = entry.value?.trim();
      return value && value !== "all" && (positionText === value || positionText.includes(value) || value.includes(positionText));
    });
    return option?.value || "";
  });
}

async function openFirstScoutingProfile(page) {
  const firstRow = await waitForScoutingRows(page);
  const recordId = await firstRow.getAttribute("data-open-scouting-record");
  await firstRow.click();
  const profileModal = page.locator("[data-scouting-profile-modal]").first();
  await expect(profileModal).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(
    (targetRecordId) => {
      const modal = document.querySelector("[data-scouting-profile-modal]");
      if (!modal) {
        return false;
      }
      const rect = modal.getBoundingClientRect();
      const controls = Array.from(modal.querySelectorAll("[data-toggle-scouting-favorite], [data-add-scouting-record-to-shadow]"));
      const expectedControls = targetRecordId
        ? controls.filter((control) => control.getAttribute("data-toggle-scouting-favorite") === targetRecordId || control.getAttribute("data-add-scouting-record-to-shadow") === targetRecordId)
        : controls;
      return rect.width > 0 && rect.height > 0 && expectedControls.length >= 2 && expectedControls.every((control) => !control.disabled);
    },
    recordId,
    { timeout: 30_000 }
  );
  await expect(profileModal).toHaveAttribute("tabindex", "-1");
  return { profileModal, recordId };
}

async function expectScoutingDatabasePayloadNotLoaded(page) {
  await expect
    .poll(
      () =>
        page.evaluate(() => ({
          hasDatabase: Boolean(window.__footballScienceScoutingDatabase),
          hasScript: Array.from(document.scripts).some((script) => /scouting-import-data\.js/.test(script.src || "")),
          hasRows: Boolean(document.querySelector('[data-workspace-view="scouting"].is-active [data-scouting-record-grid] [data-open-scouting-record]')),
          hasLoader: Boolean(document.querySelector('[data-workspace-view="scouting"].is-active :is(.scouting-database-progress, .scouting-database-loader)')),
        })),
      { timeout: 5_000 }
    )
    .toEqual({ hasDatabase: false, hasScript: false, hasRows: false, hasLoader: false });
}

test("Scouting non-database tabs do not load the player database payload", async ({ page }) => {
  test.setTimeout(60_000);
  await seedScoutingAccess(page, { activeTab: "shadow-xi" });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);

  await openWorkspace(page, "scouting");
  await expect(page.locator(".scouting-tab.is-active")).toContainText("Shadow XI");
  await expectScoutingDatabasePayloadNotLoaded(page);

  for (const tabId of ["my-team", "lists", "reports", "shadow-xi"]) {
    const tab = page.locator(`.scouting-tab[data-scouting-tab="${tabId}"]`).first();
    await expect(tab).toBeVisible({ timeout: 15_000 });
    await tab.click();
    await expect(tab).toHaveClass(/is-active/);
    await page.waitForTimeout(350);
    await expectScoutingDatabasePayloadNotLoaded(page);
  }
});

test("Scouting managed tab changes preserve the original and its durable copy", async ({ page }) => {
  await seedScoutingAccess(page, { activeTab: "shadow-xi", favoriteRecordIds: ["qa-preserved-favorite"] });
  const { pageErrors } = await bootApp(page);
  const readCopies = () => page.evaluate(() => [
    localStorage.getItem("football-scouting-v1"),
    localStorage.getItem("football-scouting-durable-state-v1"),
  ]);
  await page.evaluate(() => {
    const bridge = window.footballScienceCentralState;
    const getStatus = bridge.getStatus;
    bridge.getStatus = () => ({ ...getStatus(), localDev: false });
  });
  const before = await readCopies();
  await openWorkspace(page, "scouting");
  await page.locator('.scouting-tab[data-scouting-tab="lists"]').first().click();
  const readView = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("football-scouting-v1:view-v1")));
  await expect.poll(readView).toMatchObject({ activeTab: "lists" });
  expect(await readView()).not.toHaveProperty("favoriteRecordIds");
  expect(await readCopies()).toEqual(before);
  expect(pageErrors).toEqual([]);
});

for (const restoredProfile of [false, true]) {
  test(`Scouting monitor opens Database with restored profile ${restoredProfile}`, async ({ page }) => {
    await seedScoutingAccess(page, {
      activeTab: "shadow-xi",
      selectedRecordId: restoredProfile ? "qa-restored-profile" : "",
      favoriteRecordIds: ["qa-preserved-favorite"],
    });
    const boot = await bootApp(page);
    expect(boot.pageErrors).toEqual([]);
    await openWorkspace(page, "scouting");
    const profile = page.locator("[data-scouting-profile-modal]");
    if (restoredProfile) await expect(profile).toBeVisible();
    else await expect(profile).toHaveCount(0);

    await openScoutingDatabaseTab(page);

    await expect(profile).toHaveCount(0);
    await expect(page.locator('.scouting-tab[data-scouting-tab="database"]')).toHaveAttribute("aria-selected", "true");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("football-scouting-v1")));
    expect(saved.selectedRecordId).toBe("");
    expect(saved.favoriteRecordIds).toEqual(["qa-preserved-favorite"]);
  });
}

test("Scouting monitor fails closed when the restored profile cannot close", async ({ page }) => {
  await seedScoutingAccess(page, { activeTab: "shadow-xi", selectedRecordId: "qa-restored-profile" });
  await bootApp(page);
  await openWorkspace(page, "scouting");
  const profile = page.locator("[data-scouting-profile-modal]");
  await expect(profile).toBeVisible();
  await page.evaluate(() => {
    document.addEventListener("click", (event) => {
      if (event.target.closest("button[data-close-scouting-profile]")) event.stopImmediatePropagation();
    }, true);
  });

  await expect(openScoutingDatabaseTab(page, { timeout: 1000 })).rejects.toThrow();

  await expect(profile).toBeVisible();
  await expect(page.locator('.scouting-tab[data-scouting-tab="database"]')).toHaveAttribute("aria-selected", "false");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("football-scouting-v1")).selectedRecordId)).toBe("qa-restored-profile");
});

test("Scouting lists show the club crest and only delete after confirming", async ({ page }) => {
  await seedScoutingAccess(page, { activeTab: "lists", lists: [{ id: "qa-watch", name: "QA Watch", recordIds: [] }] });
  await page.goto("/?workspace=scouting");
  const card = page.locator(".scouting-list-card").filter({ hasText: "QA Watch" });
  await expect(card).toBeVisible();
  await card.locator("summary").click();
  const trigger = card.getByRole("button", { name: "Delete list", exact: true });
  const dialog = page.getByRole("alertdialog", { name: "Delete scouting list?" });
  await trigger.click();
  await expect(dialog.locator("[data-platform-confirm-logo]")).toHaveAttribute("src", /north-carolina-courage\.svg$/);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeVisible();
  await trigger.click();
  await dialog.getByRole("button", { name: "Delete list", exact: true }).click();
  await expect(card).toHaveCount(0);
});

for (const width of [1470, 390]) {
  test(`Scouting lists add a favorite to a shortlist without moving or duplicating it at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 763 });
    await seedScoutingAccess(page, {
      activeTab: "lists",
      favoriteRecordIds: ["qa-wing"],
      lists: [{ id: "qa-main", name: "Main Shortlist", recordIds: [] }],
      playerSnapshots: { "qa-wing": {
        recordId: "qa-wing", name: "Luany", position: "RW / RAMF / RWB", club: "Atletico Madrid Feminino", season: "2025/2026",
      } },
    });
    await page.goto("/?workspace=scouting");
    const row = page.locator(".scouting-list-profile");
    await expect(row).toContainText("Luany");
    await expect(row.locator(".scouting-list-club")).toHaveText("Atletico Madrid Feminino");
    await expect(row.locator(".scouting-list-season")).toHaveText("2025/2026");
    await page.screenshot({ path: testInfo.outputPath(`lists-${width}.png`) });
    const save = page.getByLabel("Add Luany to list", { exact: true });
    const saveBox = await save.boundingBox();
    const compareBox = await page.locator(".scouting-list-actions .scouting-compare-pick").boundingBox();
    expect(saveBox.x + saveBox.width).toBeLessThanOrEqual(compareBox.x + 0.5);
    expect(Math.min(saveBox.width, compareBox.width)).toBeGreaterThanOrEqual(width === 390 ? 40 : 36);
    const destination = page.locator('.scouting-list-save-menu [data-list-destination="qa-main"]');
    await save.click();
    await expect(destination).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await destination.press("Escape");
    await expect(destination).toBeHidden();
    await expect(save).toBeFocused();
    await save.press("Enter");
    await destination.click();
    await expect(page.locator("[data-scouting-list-status]")).toHaveText("Added to Main Shortlist");
    await expect(row).toContainText("Luany");
    await save.click();
    await expect(destination).toBeDisabled();
    await page.locator('[data-scouting-select-list="qa-main"]').click();
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Luany");
    await page.getByText("New list", { exact: true }).click();
    await page.getByLabel("List name", { exact: true }).fill("Wingers");
    await page.getByRole("button", { name: "Create list", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Wingers" })).toBeVisible();
    await page.getByRole("button", { name: "Add Luany to Wingers" }).click();
    await expect(page.getByText("Add from Favorites")).toHaveCount(0);
    await expect(row).toContainText("Luany");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("football-scouting-v1")));
    expect(saved.favoriteRecordIds).toEqual(["qa-wing"]);
    expect(saved.lists.map((list) => list.recordIds)).toEqual([["qa-wing"], ["qa-wing"]]);
  });
}

test("Scouting lists reveal later players and Compare shows facts without ranking them", async ({ page }, testInfo) => {
  const ids = Array.from({ length: 33 }, (_, index) => `qa-p${index + 1}`);
  await seedScoutingAccess(page, {
    activeTab: "lists",
    favoriteRecordIds: ids.slice(0, 2),
    lists: [{ id: "qa-watch", name: "QA Watch", recordIds: ids }],
    playerSnapshots: Object.fromEntries(ids.map((recordId, index) => [recordId, {
      recordId, name: `Player ${index + 1}`, club: "Bay FC", season: "2026", position: "RW", minutes: String(120 + index),
      age: index === 0 ? "0" : "24",
    }])),
  });
  await page.goto("/?workspace=scouting");
  await page.getByRole("button", { name: "QA Watch", exact: true }).click();
  const list = page.locator('[data-scouting-list-id="qa-watch"]');
  const players = list.locator("[data-open-scouting-record]");
  await expect(players).toHaveCount(16);
  const search = list.getByRole("searchbox", { name: "Search saved players" });
  await search.fill("player 33");
  await expect(players).toHaveCount(1);
  await expect(players).toContainText("Player 33");
  await players.first().click();
  await expect(page.locator("[data-scouting-profile-modal]")).toBeVisible();
  await page.locator(".scouting-profile-close").click();
  await expect(search).toHaveValue("player 33");
  await expect(players).toHaveCount(1);
  await search.clear();
  await expect(players).toHaveCount(16);
  expect(await search.evaluate((input) => parseFloat(getComputedStyle(input).paddingLeft))).toBeGreaterThanOrEqual(32);
  await page.screenshot({ path: testInfo.outputPath("lists-many.png") });
  await list.getByText("Show 16 more").press("Enter");
  await expect(players.nth(16)).toBeFocused();
  await list.getByText("Show 1 more").click();
  await expect(players).toHaveCount(33);
  await expect(players.last()).toContainText("Player 33");
  await page.getByRole("tab", { name: "Compare", exact: true }).click();
  const favorites = page.locator(".scouting-compare-favorites button");
  await favorites.first().click();
  await favorites.first().click();
  const table = page.getByRole("region", { name: "Player metrics" });
  await expect(table).toContainText("120");
  await expect(table).toContainText("121");
  await expect(table).not.toContainText("Winner");
  const ages = table.locator(".scouting-comparison-table-row").filter({ hasText: "Age" });
  await expect(ages.locator("span")).toHaveText(["n/a", "24"]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("football-scouting-v1")).playerSnapshots["qa-p1"].age)).toBe("0");
  await expect(table.locator(".scouting-comparison-table-row").filter({ hasText: "Matches" })).toContainText("n/a");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("facts-390.png") });
});

test("Scouting lists keep the last player's destinations visible and the filter intact in dark mode", async ({ page }, testInfo) => {
  await enableSelectablePlatformTheme(page);
  await page.addInitScript(() => window.localStorage.setItem("football-platform-theme-mode-v1", "dark"));
  await page.setViewportSize({ width: 390, height: 844 });
  const ids = Array.from({ length: 13 }, (_, index) => `qa-${index}`);
  await seedScoutingAccess(page, {
    activeTab: "lists",
    favoriteRecordIds: ids,
    lists: [{ id: "qa-forward", name: "Forwards", recordIds: [] }, { id: "qa-loan", name: "Loan options", recordIds: [] }],
    playerSnapshots: Object.fromEntries(ids.map((recordId, i) => [recordId, {
      recordId, name: `Winger ${i + 1}`, club: "Malmö FF", position: "RW", season: "2026",
    }])),
  });
  await page.goto("/?workspace=scouting");
  await expect(page.locator("body")).toHaveClass(/is-dark-mode/);
  const search = page.getByRole("searchbox", { name: "Search saved players" });
  await search.fill("malmo");
  await expect(page.locator(".scouting-list-profile")).toHaveCount(13);
  const backgrounds = await page.locator(".scouting-list-card").evaluateAll((items) =>
    items.map((item) => getComputedStyle(item).backgroundColor));
  expect(backgrounds[0]).not.toBe(backgrounds[1]);
  await page.screenshot({ path: testInfo.outputPath("lists-dark.png") });
  const save = page.getByLabel("Add Winger 13 to list", { exact: true });
  await save.evaluate((button) => button.scrollIntoView({ block: "end" }));
  await save.press("Enter");
  const target = page.locator('.scouting-list-save-menu:visible [data-list-destination="qa-loan"]');
  await expect(target).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("lists-dark-menu.png") });
  await target.click();
  await expect(search).toHaveValue("malmo");
  await expect(save).toHaveAttribute("title", "Added to Loan options");
});

for (const [width, height, theme] of [[1470, 763, "light"], [390, 844, "dark"]]) {
  test(`Scouting Reports starts from saved players, validates and reads a report at ${width}px`, async ({ page }, testInfo) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height });
    await enableSelectablePlatformTheme(page);
    await page.addInitScript((mode) => localStorage.setItem("football-platform-theme-mode-v1", mode), theme);
    await seedScoutingAccess(page, {
      activeTab: "reports", comparisonLab: { playerIds: ["koyama"] }, favoriteRecordIds: ["luany", "koyama"],
      playerSnapshots: {
        koyama: { recordId: "koyama", name: "S. Koyama", position: "DMF", club: "North Carolina Courage", season: "2026" },
        luany: { recordId: "luany", name: "Luany", position: "RW", club: "Atletico Madrid Femenino", season: "2025/2026" },
      },
      targets: [{ id: "qa-target", recordId: "koyama", name: "S. Koyama", club: "North Carolina Courage", priority: "high", status: "longlist" }],
    });
    await page.goto("/?workspace=scouting");
    const panel = page.getByRole("tabpanel", { name: "Reports" });
    const snapshot = async (name) => {
      expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`reports-${name}-${width}.png`) });
    };
    const draft = page.getByRole("dialog", { name: "Create scout report" });
    const start = panel.getByRole("button", { name: "Draft report for S. Koyama" });
    await expect(start).toHaveCount(1);
    await expect(start).toBeVisible();
    await snapshot("start");
    await panel.getByRole("button", { name: "Draft report for Luany" }).click();
    const target = draft.getByLabel("Pipeline target");
    await expect(target).toHaveValue("");
    await expect(draft.getByLabel("Report title")).toHaveValue("Luany");
    await page.keyboard.press("Escape");
    await expect(draft).toHaveCount(0);
    await start.click();
    await expect(target).toHaveValue("qa-target");
    await expect(draft.getByLabel("Report title")).toBeFocused();
    const save = draft.getByRole("button", { name: "Save report" });
    await expect(save).toBeInViewport({ ratio: 1 });
    expect(await draft.evaluate((node) => getComputedStyle(node).backgroundColor)).toMatch(/^rgb\(/);
    expect(await draft.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
    await snapshot("draft");
    await draft.getByLabel("Report type").selectOption("opposition");
    await expect(target).toBeHidden();
    await expect(target).toBeDisabled();
    await draft.getByLabel("Report type").selectOption("player");
    await expect(target).toHaveValue("qa-target");
    await draft.getByLabel("Recommendation").selectOption("shortlist");
    await draft.getByLabel("Assessment").fill("A".repeat(1201));
    await expect(save).toBeDisabled();
    await draft.getByLabel("Assessment").fill("Finds space between the lines.");
    await draft.getByLabel("Next step").fill("Second live review");
    await draft.getByText("Grades and confidence").click();
    await draft.getByLabel("Tactical").selectOption("4");
    await save.click();
    await expect(draft).toHaveCount(0);
    const reader = panel.locator(".scouting-report-reader");
    await expect(reader).toContainText("Shortlist");
    await reader.locator("summary").press("Enter");
    await expect(reader.getByText(/Second live review/)).toBeVisible();
    await expect(reader.getByText("4/5", { exact: true })).toBeVisible();
    await expect(reader.getByRole("button", { name: "View player" })).toBeVisible();
    await snapshot("read");
    const query = panel.getByRole("searchbox", { name: "Search saved reports" });
    expect(await query.evaluate((node) => parseFloat(getComputedStyle(node).paddingInlineStart))).toBeGreaterThanOrEqual(34);
    await query.fill("koyama space");
    await panel.getByRole("button", { name: "Create report" }).click();
    await expect(draft.getByLabel("Report title")).toHaveValue("");
    await draft.getByRole("button", { name: "Close report builder" }).click();
    await expect(query).toHaveValue("koyama space");
    await expect(reader).toBeVisible();
    await panel.getByText("Start with a player").click();
    await expect(start).toBeVisible();
    await expectScoutingDatabasePayloadNotLoaded(page);
    await panel.locator("[data-expand-scouting-reports-panel]").click();
    await expect(panel.getByRole("heading", { name: "Recruitment pipeline" })).toBeVisible();
    const overflow = await panel.locator(".scouting-target-board-column, .scouting-target-card, .scouting-target-actions").evaluateAll(
      (nodes) => nodes.some((node) => node.scrollWidth > node.clientWidth)
    );
    expect(overflow).toBe(false);
    expect(await panel.locator(".scouting-target-actions button").evaluateAll(
      (buttons) => buttons.every((button) => button.clientWidth > 90)
    )).toBe(true);
    await snapshot("pipeline");
    const saved = panel.getByRole("combobox", { name: "Saved players" });
    await expect(saved.locator("option")).toHaveCount(2);
    await expect(panel.locator("[data-scouting-drag-target]")).toHaveCount(1);
    await saved.selectOption("luany");
    await panel.getByRole("button", { name: "Add to pipeline" }).click();
    await expect(panel.locator("[data-scouting-drag-target]")).toHaveCount(2);
    await expect(saved).toHaveCount(0);
    await panel.getByRole("button", { name: "Saved reports" }).click();
    await expect(reader).toBeVisible();
    await panel.locator("[data-report-shadow]").click();
    await expect(page.getByRole("tab", { name: "Shadow XI" })).toHaveAttribute("aria-selected", "true");
    expect(errors).toEqual([]);
  });
}

test("Scouting report search filters titles and summaries without changing saved reports", async ({ page }) => {
  await seedScoutingAccess(page, {
    activeTab: "reports",
    reports: Array.from({ length: 4 }, (_, index) => ({
      id: `report-${index}`, title: `Report ${index}`, summary: index === 2 ? "Malmo\u0308 winger" : "Keeper", createdAt: "2026-01-01T00:00:00Z",
    })),
  });
  await page.goto("/?workspace=scouting");
  const query = page.getByRole("searchbox", { name: "Search saved reports" });
  const results = page.locator(".scouting-reports-list .scouting-target-card:visible");
  await query.fill("report malmo");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("Report 2");
  await query.fill("Sundsvall");
  await expect(page.getByText("No matching reports")).toBeVisible();
  await query.clear();
  await expect(results).toHaveCount(4);
});

test("Scouting Reports keeps destructive actions behind the report menu on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedScoutingAccess(page, {
    activeTab: "reports",
    reports: [{ id: "qa-report", title: "Match notes", summary: "Synthetic notes", createdAt: "2026-01-01T00:00:00Z" }],
  });
  await page.goto("/?workspace=scouting");
  const actions = page.getByLabel("Report actions for Match notes", { exact: true });
  const remove = page.getByRole("button", { name: "Delete report", exact: true });
  await expect(remove).toHaveCount(0);
  await actions.press("Enter");
  await expect(remove).toBeInViewport({ ratio: 1 });
  await remove.press("Escape");
  await expect(actions).toBeFocused();
  await expect(remove).toHaveCount(0);
  await actions.click();
  await remove.click();
  await expect(page.getByText("No reports yet", { exact: true })).toBeVisible();
});

test("Scouting primary tabs expose keyboard and screen-reader navigation", async ({ page }) => {
  await seedScoutingAccess(page, { activeTab: "shadow-xi" });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await openWorkspace(page, "scouting");

  const tablist = page.getByRole("tablist", { name: "Scouting views" });
  const shadowTab = tablist.getByRole("tab", { name: "Shadow XI" });
  const databaseTab = tablist.getByRole("tab", { name: "Database" });
  const reportsTab = tablist.getByRole("tab", { name: "Reports" });
  const panel = page.getByRole("tabpanel");

  await expect(shadowTab).toHaveAttribute("aria-selected", "true");
  await expect(shadowTab).toHaveAttribute("tabindex", "0");
  await shadowTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(databaseTab).toBeFocused();
  await expect(databaseTab).toHaveAttribute("aria-selected", "true");
  await expect(shadowTab).toHaveAttribute("tabindex", "-1");
  await expect(panel).toHaveAttribute("aria-labelledby", "scouting-tab-database");

  await page.keyboard.press("End");
  await expect(reportsTab).toBeFocused();
  await expect(reportsTab).toHaveAttribute("aria-selected", "true");
  await expect(panel).toHaveAttribute("aria-labelledby", "scouting-tab-reports");
});

test("Scouting database load, search and position filter stay stable", async ({ page }) => {
  test.setTimeout(180_000);
  await seedScoutingAccess(page);
  const firstRow = await prepareScoutingDatabase(page);
  const searchTerm = await getStableSearchTerm(firstRow);
  const queryInput = page.locator('[data-scouting-database-search-form] input[name="query"]').first();
  await expect(queryInput).toBeEnabled({ timeout: 15_000 });
  await queryInput.fill(searchTerm);
  await queryInput.press("Enter");
  await expect(queryInput).toHaveValue(searchTerm);
  await waitForScoutingRows(page, { timeout: 45_000 });
  await expect(page.locator(".scouting-tab.is-active")).toContainText("Database");

  const positionSelect = page.locator('[data-scouting-filter="position"]').first();
  const matchingPosition = await selectMatchingPositionFilter(page);
  if ((await positionSelect.count()) > 0 && matchingPosition) {
    await expect(positionSelect).toBeEnabled({ timeout: 15_000 });
    await positionSelect.selectOption(matchingPosition);
    await waitForScoutingRows(page, { timeout: 45_000 });
  }
  await expect(page.locator(".scouting-tab.is-active")).toContainText("Database");

  const advancedToggle = page.locator("[data-toggle-scouting-advanced-filters]").first();
  await advancedToggle.click();
  await expect(advancedToggle).toHaveAttribute("aria-expanded", "true");
  await queryInput.fill("");
  await page.locator('.scouting-tab[data-scouting-tab="lists"]').click();
  await page.locator('.scouting-tab[data-scouting-tab="database"]').click();
  await expect(page.locator('[data-scouting-database-search-form] input[name="query"]').first()).toHaveValue(searchTerm);
  await expect(page.locator("[data-toggle-scouting-advanced-filters]").first()).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".scouting-database-advanced-filters").first()).toBeHidden();

  await page.locator(".scouting-settings-menu > summary").click();
  await page.locator('[data-open-scouting-settings-panel="datasource"]').click();
  const dataFoundation = page.locator(".scouting-data-quality");
  await expect(dataFoundation).toContainText("source rows");
  await expect(dataFoundation).toContainText("loaded sample");
  expect(await dataFoundation.innerText()).not.toMatch(/\b1 rows\s*\//i);
});

async function expectOwnerCanOpenScoutingDatabase(page) {
  await openWorkspace(page, "scouting");
  const databaseTab = page.locator('.scouting-tab[data-scouting-tab="database"]').first();
  await expect(databaseTab).toBeVisible({ timeout: 15_000 });
  await databaseTab.click();
  await expect(page.locator(".scouting-tab.is-active")).toContainText("Database");
  await expect(page.locator("[data-scouting-load-fsdb]")).toHaveCount(0);
  const reachabilityHandle = await page.waitForFunction(
    () => {
      const workspace = document.querySelector('[data-workspace-view="scouting"].is-active');
      const isVisible = (node) => Boolean(node && (node.offsetParent || node.getClientRects().length));
      const loadButton = workspace?.querySelector("[data-scouting-load-database]");
      if (isVisible(loadButton)) {
        return !loadButton.disabled && /(Load scouting player database|Open player database)/i.test(loadButton.textContent || "")
          ? "load-ready"
          : "";
      }
      if (isVisible(workspace?.querySelector(":is(.scouting-database-progress, .scouting-database-loader)"))) return "loading";
      if (isVisible(workspace?.querySelector("[data-scouting-record-grid] [data-open-scouting-record], [data-scouting-record-row]"))) {
        return "loaded";
      }
      return "";
    },
    null,
    { timeout: 15_000 }
  );
  await expect(await reachabilityHandle.jsonValue()).toMatch(/^(load-ready|loading|loaded)$/);
}

test("Scouting Database replaces a started initial request when a player search is submitted", async ({ page }, testInfo) => {
  let releaseFirstRequest;
  const heldRequest = new Promise((resolve) => { releaseFirstRequest = resolve; });
  const snapshots = [];
  const options = { leagues: ["NWSL"], positions: ["GK", "CF"], seasons: ["2025", "2026"], teams: ["North Carolina Courage"] };
  await page.route("**/api/scouting**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    const data = { ok: true, enabled: true, source: "api" };
    if (action === "status") return route.fulfill({ json: { ...data, dataset: { available: true, ready: true, readMode: "versioned" } } });
    if (action === "options") return route.fulfill({ json: { ...data, options } });
    const query = params.get("query") || "";
    if (action !== "snapshot") return route.fulfill({ json: { ...data, records: [] } });
    const season = params.get("season") || "2026";
    const position = params.get("position") || "GK";
    snapshots.push({ query, season, position });
    if (!query) await heldRequest;
    const record = [query ? "target" : "old", query ? "K. Sheridan" : "Old result", "North Carolina Courage", "North Carolina Courage", "NWSL", season, position, 31, 20, 1338, "", "", "", "", {}];
    await route.fulfill({ json: { ...data, records: [record], metrics: [], options, page: { offset: 0, limit: 20, returned: 1, total: 1, hasMore: false } } }).catch((error) => {
      if (query) throw error;
    });
  });
  await seedScoutingAccess(page, { activeTab: "database" });
  await bootApp(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
  try {
    await openWorkspace(page, "scouting");
    await expect.poll(() => snapshots.map(({ query }) => query)).toEqual([""]);
    const search = page.getByRole("searchbox", { name: "Search players", exact: true });
    await search.fill("Sheridan");
    await search.press("Enter");
    const grid = page.locator("[data-scouting-record-grid]");
    await expect(grid).toContainText("K. Sheridan");
    releaseFirstRequest();
    await expect(grid).not.toContainText("Old result");
    const season = page.locator('[data-scouting-filter="season"]');
    await season.selectOption("2025");
    await expect(grid.locator(".scouting-record-season")).toHaveText("2025");
    expect(snapshots.filter((request) => request.season === "2025")).toEqual([{ query: "Sheridan", season: "2025", position: "GK" }]);
    await page.screenshot({ path: testInfo.outputPath("scouting-database-desktop.png") });
  } finally {
    releaseFirstRequest();
  }
});

test("Scouting preview owner can reach the unified database", async ({ page }) => {
  await seedScoutingAccessForRoles(page, scoutingAccessRoles, {
    activeTab: "database",
    databaseFilters: { source: "fsdb", fsdbGenderSegment: "women" },
  });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await expectOwnerCanOpenScoutingDatabase(page);
});

for (const role of scoutingAccessRoles) {
  test(`Scouting preview blocks ${role} even with stored workspace permissions`, async ({ page }) => {
    await seedScoutingAccessForRoles(page);
    await bootApp(page);
    await setQaCurrentRole(page, role);
    await expect(page.locator('#workspaceList [data-open-workspace="scouting"]')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("platform:open-workspace", {
      detail: { workspaceId: "scouting" },
    })));
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
    await expect(page.locator('[data-workspace-view="scouting"].is-active')).toHaveCount(0);
  });
}

test("Scouting profile favorite and Shadow XI actions stay stable", async ({ page }) => {
  test.setTimeout(180_000);
  await seedScoutingAccess(page);
  await prepareScoutingDatabase(page);
  const { profileModal } = await openFirstScoutingProfile(page);
  const favoriteButton = profileModal.locator("[data-toggle-scouting-favorite]").first();
  await expect(favoriteButton).toBeEnabled({ timeout: 15_000 });
  if (!/Favorited/i.test(await favoriteButton.innerText())) {
    await favoriteButton.click();
    await expect(favoriteButton).toContainText("Favorited");
  }

  await profileModal.locator('[data-scouting-profile-tab="reports"]').click();
  const create = profileModal.getByRole("button", { name: "Create report draft" });
  await create.click();
  const draft = page.getByRole("dialog", { name: "Create scout report" });
  await expect(draft.getByLabel("Recommendation")).toHaveValue("pending");
  await draft.getByLabel("Next step").fill("Second review");
  await draft.getByRole("button", { name: "Close report builder" }).click();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("football-scouting-v1")));
  expect(before.targets).toHaveLength(0);
  expect(before.reports).toHaveLength(0);
  await create.click();
  await expect(draft.getByLabel("Next step")).toHaveValue("Second review");
  await draft.getByRole("button", { name: "Save report" }).click();
  await expect(profileModal).toContainText("Second review");
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("football-scouting-v1")));
  expect(after.targets).toHaveLength(0);
  expect(after.reports[0]).toMatchObject({ recordId: before.selectedRecordId, recommendation: "pending", confidence: null });
  await profileModal.locator('[data-scouting-profile-tab="overview"]').click();

  const playerActionsSummary = profileModal.locator(".scouting-profile-action-menu > summary").first();
  await expect(playerActionsSummary).toBeVisible({ timeout: 15_000 });
  await playerActionsSummary.click();
  const addToShadowButton = profileModal.locator("[data-add-scouting-record-to-shadow]").first();
  const roleStack = profileModal.locator("[data-scouting-profile-role-stack]").first();
  await expect(addToShadowButton).toBeEnabled({ timeout: 15_000 });
  const currentRoleCount = Number((await roleStack.innerText()).trim()) || 0;
  if (currentRoleCount < 1) {
    await addToShadowButton.click();
  }
  await expect
    .poll(async () => Number((await roleStack.innerText()).trim()) || 0, { timeout: 45_000 })
    .toBeGreaterThan(0);
  await profileModal.locator(".scouting-profile-close").click();
  await expect(page.locator("[data-scouting-profile-modal]")).toBeHidden();
  const shadowTab = page.locator('.scouting-tab[data-scouting-tab="shadow-xi"]').first();
  await expect(shadowTab).toBeVisible();
  await shadowTab.click();
  await expect(shadowTab).toHaveClass(/is-active/);
  await expect(page.locator(".scouting-shadow-player").first()).toBeVisible({ timeout: 30_000 });
});

test("Scouting Shadow XI shows a single favorite without search and supports dragging it onto the pitch", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await seedScoutingAccess(page, {
    activeTab: "shadow-xi",
    favoriteRecordIds: ["qa-wing"],
    playerSnapshots: {
      "qa-wing": { recordId: "qa-wing", name: "Luany", club: "Atletico Madrid Femenino", position: "RW / RWB", season: "2026" },
    },
  });
  const boot = await bootApp(page);
  await openWorkspace(page, "scouting");
  const sidebar = page.getByRole("complementary", { name: "Shadow XI boards and favorites" });
  await expect(sidebar.getByRole("textbox", { name: "Search favorites" })).toHaveCount(0);
  const favorite = sidebar.locator('[data-scouting-drag-favorite-record="qa-wing"]');
  const wing = page.locator('[data-shadow-slot-role="rw"]');
  await favorite.dragTo(wing);
  await expect(wing.getByRole("button", { name: "Luany", exact: true })).toBeVisible();
  await expect(favorite.getByText("On board: RW")).toBeVisible();
  for (const width of [1470, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 763 });
    const club = wing.getByText("Atletico Madrid Femenino", { exact: true });
    await expect(club).toBeVisible();
    expect(await club.evaluate((node) => node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`shadow-one-favorite-${width}.png`) });
  }
  await wing.getByRole("button", { name: "Find targets for RW" }).press("Enter");
  await expect(page.locator(".scouting-tab.is-active")).toHaveText("Database");
  await expect(page.locator('[data-scouting-filter="position"]')).toHaveValue("RW");
  expect(boot.pageErrors).toEqual([]);
});

test("Scouting Shadow XI sidebar switches boards, scopes sharing, and places favorites on touch and keyboard", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1418, height: 756 });
  await seedScoutingAccess(page, {
    activeTab: "shadow-xi",
    favoriteRecordIds: ["qa-wing", "qa-keeper"],
    playerSnapshots: {
      "qa-wing": { recordId: "qa-wing", name: "Al\u00edcia Silva", club: "North Carolina Courage", position: "RW / RWB", season: "2026" },
      "qa-keeper": { recordId: "qa-keeper", name: "Maya Espinoza", club: "Bay FC", position: "GK", season: "2026" },
    },
  });
  const boot = await bootApp(page);
  await openWorkspace(page, "scouting");

  const sidebar = page.getByRole("complementary", { name: "Shadow XI boards and favorites" });
  const picker = sidebar.getByRole("combobox", { name: "Active board" });
  const sharing = sidebar.getByRole("combobox", { name: "Sharing" });
  const originalBoardId = await picker.inputValue();
  await expect(sharing).toHaveValue("private");
  await sharing.selectOption("team");
  await expect(sharing).toHaveValue("team");
  await page.screenshot({ path: testInfo.outputPath("shadow-sidebar-desktop.png") });

  await sidebar.getByLabel("New board", { exact: true }).press("Enter");
  await sidebar.getByLabel("Board name").fill("Summer shortlist");
  await sidebar.getByRole("button", { name: "Create board" }).click();
  await expect(picker).toBeFocused();
  const newBoardId = await picker.inputValue();
  expect(newBoardId).not.toBe(originalBoardId);
  await expect(page.locator(".scouting-shadow-summary h2")).toHaveText("Summer shortlist");
  await expect(sharing).toHaveValue("private");

  const search = sidebar.getByRole("textbox", { name: "Search favorites" });
  await search.pressSequentially("courage alicia");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("courage alicia");
  await expect(sidebar.getByText("Maya Espinoza")).toHaveCount(0);
  const placement = sidebar.getByLabel("Place Al\u00edcia Silva on board", { exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await placement.press("Space");
  const role = sidebar.getByRole("combobox", { name: "Position for Al\u00edcia Silva" });
  await expect(role).toBeVisible();
  await sidebar.screenshot({ path: testInfo.outputPath("shadow-sidebar-mobile.png") });
  await role.selectOption("rw");
  await sidebar.getByRole("button", { name: "Add as first choice" }).press("Enter");
  const pitch = page.locator(".scouting-shadow-pitch");
  const rightWing = pitch.locator('[data-shadow-slot-role="rw"]');
  await expect(rightWing.getByRole("button", { name: "Al\u00edcia Silva" })).toBeVisible();
  await expect(rightWing.getByText("North Carolina Courage", { exact: true })).toBeVisible();
  await expect(rightWing.getByRole("button", { name: "Find targets for RW" })).toHaveText("RW");
  await expect(page.getByLabel("Shadow XI overview")).toContainText("1 / 11");
  await page.screenshot({ path: testInfo.outputPath("shadow-filled-mobile.png") });
  await expect(sidebar.getByText("On board: RW")).toBeVisible();
  await expect(placement).toBeFocused();
  await placement.press("Enter");
  await expect(role.locator('option[value="rw"]')).toBeDisabled();

  await picker.selectOption(originalBoardId);
  await expect(sharing).toHaveValue("team");
  await expect(rightWing.getByRole("button", { name: "Find targets for RW" })).toBeVisible();
  await picker.selectOption(newBoardId);
  await expect(sharing).toHaveValue("private");
  await expect(rightWing.getByRole("button", { name: "Al\u00edcia Silva" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(boot.pageErrors).toEqual([]);
});

for (const theme of ["light", "dark"]) {
  test(`Scouting Compare keeps player identities, seasons and facts aligned in ${theme}`, async ({ page }, testInfo) => {
    await enableSelectablePlatformTheme(page);
    await page.addInitScript((mode) => localStorage.setItem("football-platform-theme-mode-v1", mode), theme);
    await page.setViewportSize({ width: 1470, height: 763 });
    const playerSnapshots = {
      koyama: { recordId: "koyama", name: "S. Koyama", position: "DMF / LDMF / CF", club: "North Carolina Courage",
        league: "NWSL", season: "2026", age: "21", minutes: "1315", passportCountry: "Japan" },
      luany: { recordId: "luany", name: "Luany", position: "RW / RAMF / RWB", club: "Atletico Madrid Feminino",
        league: "Liga F", season: "2025/2026", age: "23", minutes: "1270", passportCountry: "Brazil" },
      wing: { recordId: "wing", name: "A. Johansdotter", position: "RW", club: "Malmö FF", season: "2026", passportCountry: "Sweden, Denmark" },
      keeper: { recordId: "keeper", name: "T. Keeper", position: "GK", club: "Bay FC", season: "2026" },
    };
    await seedScoutingAccess(page, { activeTab: "comparison", comparisonLab: { playerIds: ["koyama"] },
      playerSnapshots, favoriteRecordIds: ["luany"], lists: [{ id: "extra", name: "Scouting picks", recordIds: ["wing", "keeper"] }] });
    await page.goto("/?workspace=scouting");
    const preview = page.locator(".scouting-compare-preview");
    await expect(preview).toContainText("North Carolina Courage");
    await expect(preview).toContainText("Japan");
    await expect(preview.locator("dd")).toHaveText(["21", "n/a", /1,?315/]);
    for (const width of [1470, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 763 });
      await page.screenshot({ path: testInfo.outputPath(`compare-solo-${width}.png`) });
    }
    await page.locator('[data-add-scouting-comparison-player="luany"]').click();
    const region = page.getByRole("region", { name: "Player metrics" });
    const headers = region.getByRole("columnheader");
    await expect(headers).toHaveCount(3);
    for (const width of [390, 1470, 768, 320]) {
      await page.setViewportSize({ width, height: width === 1470 ? 763 : 844 });
      const sizes = await region.evaluate((table) => {
        const bounds = (el) => el.getBoundingClientRect();
        const cells = [...table.querySelectorAll("[role=columnheader]")];
        const facts = [...table.querySelector(".scouting-comparison-table-row").children];
        return {
          overflow: Math.max(0, table.scrollWidth - table.clientWidth, document.documentElement.scrollWidth - window.innerWidth),
          aligned: cells.every((cell, i) => Math.abs(bounds(cell).left - bounds(facts[i]).left) < 1),
          clipped: [...table.querySelectorAll("button strong, [role=cell]")].some((el) =>
            el.scrollWidth > el.clientWidth + 1 || bounds(el).bottom > bounds(el.closest("[role=row]")).bottom + 1),
        };
      });
      expect(sizes, String(width)).toEqual({ overflow: 0, aligned: true, clipped: false });
      await page.screenshot({ path: testInfo.outputPath(`compare-two-${width}.png`) });
    }
    const sources = page.getByLabel("Saved lists", { exact: true });
    await sources.selectOption("extra");
    await page.locator('[data-add-scouting-comparison-player="wing"]').click();
    await page.locator('[data-add-scouting-comparison-player="keeper"]').click();
    await expect(headers).toHaveCount(5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.getByRole("button", { name: "Remove Luany", exact: true }).click();
    await expect(headers).toHaveCount(4);
    const metrics = page.locator("[data-scouting-comparison-metric-summary]");
    await metrics.click();
    const filter = page.getByRole("searchbox", { name: "Search metrics" });
    await filter.fill("minutes");
    await page.locator('[data-scouting-comparison-metric-checkbox][value="minutes"]').check();
    await filter.press("Escape");
    await expect(metrics).toBeFocused();
    await expect(page.getByText("No clear leader", { exact: true })).toBeVisible();
    await expect(region).toContainText("Incomplete");
  });
}

test("Scouting carries Database and Lists selections through Compare into a report draft", async ({ page }, testInfo) => {
  const legacyDownloads = [];
  await page.route(/\/scouting-import-data\.js(?:\?|$)/, (route) => {
    legacyDownloads.push(route.request().url());
    return route.abort();
  });
  const makeRecord = (id, name, rank, season = "2026") => [id, name, "Test FC", "Test FC", "NWSL", season, "CF", 25, 20, 1600,
    "", "", "", "", { xg: { value: .42, quality: "trusted" } }, null, null, id, null, id,
    rank ? { versionedBenchmarks: { xg: { p: [100, rank] } } } : {}];
  const records = [makeRecord("qa-athena", "Athena North"), makeRecord("qa-lena", "Lena Vale"), makeRecord("qa-ida", "Ida West"), makeRecord("qa-noor", "Noor East"), makeRecord("qa-evie", "Evie South")];
  const options = { leagues: ["NWSL"], seasons: ["2026"], teams: ["Test FC"], positions: ["CF"] };
  await page.route("**/api/scouting**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const common = { ok: true, enabled: true, source: "api" };
    const action = params.get("action");
    if (action === "status") return route.fulfill({ json: { ...common, dataset: { available: true, ready: true, readMode: "versioned" } } });
    if (action === "options") return route.fulfill({ json: { ...common, options } });
    if (action === "profile") {
      const index = records.findIndex((record) => record[0] === params.get("recordId"));
      const source = records[index];
      const record = makeRecord(source[0], source[1], index === 1 ? 0 : 80 + index);
      return route.fulfill({ json: { ...common, record, seasons: [record] } });
    }
    return route.fulfill({ json: { ...common, records, options, metrics: [{ id: "xg", label: "xG", direction: "higher" }],
      page: { offset: 0, limit: 20, returned: records.length, total: records.length, hasMore: false } } });
  });
  await seedScoutingAccess(page, { activeTab: "database", favoriteRecordIds: ["qa-lena"], comparisonLab: { metricIds: ["xg"] } });
  const boot = await bootApp(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
  await openWorkspace(page, "scouting");
  await loadScoutingDatabase(page);
  const compareTab = page.getByRole("tab", { name: "Compare", exact: true });
  const a = page.getByRole("button", { name: "Add Athena North to Compare", exact: true });
  await expect(a).toHaveCount(0);
  const athenaActions = page.getByLabel("More actions for Athena North", { exact: true });
  await athenaActions.press("Enter");
  const athenaRow = page.locator('[data-scouting-record-row="qa-athena"]');
  await athenaRow.getByRole("button", { name: "Add to favorites", exact: true }).click();
  await expect(athenaRow.getByRole("button", { name: "Remove favorite", exact: true })).toHaveAttribute("aria-pressed", "true");
  await athenaRow.getByRole("button", { name: "Remove favorite", exact: true }).click();
  await a.press("Enter");
  const removeAthena = page.getByRole("button", { name: "Remove Athena North from Compare", exact: true });
  await expect(removeAthena).toBeFocused();
  await removeAthena.press("Escape");
  await expect(athenaActions).toBeFocused();
  await expect(removeAthena).toHaveCount(0);
  await expect(compareTab).toContainText("1");
  await page.getByRole("tab", { name: "Lists", exact: true }).click();
  await page.getByRole("button", { name: "Add Lena Vale to Compare", exact: true }).click();
  await expect(compareTab).toContainText("2");
  await compareTab.click();
  await expect(page.getByRole("heading", { name: "Compare players" })).toBeVisible();
  const comparison = page.locator(".scouting-comparison-table-row").filter({ hasText: "xG" });
  await expect(comparison).toContainText("P80");
  await expect(comparison).toContainText("Incomplete");
  await expect(page.getByText("No clear leader", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("comparison-workflow-desktop.png") });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Athena North", exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: testInfo.outputPath("comparison-workflow-mobile.png") });
  await page.getByRole("button", { name: "Draft report", exact: true }).click();
  const draft = page.getByRole("dialog", { name: "Create scout report" });
  await expect(draft.getByRole("textbox", { name: "Report title" })).toHaveValue("Athena North vs Lena Vale");
  const evidence = draft.getByRole("region", { name: "Recorded comparison" });
  await expect(evidence).toContainText("2026");
  await expect(evidence).toContainText("P80");
  await expect(draft.getByLabel("Recommendation")).toHaveValue("pending");
  await draft.getByLabel("Assessment").fill("Watch next match");
  await page.screenshot({ path: testInfo.outputPath("comparison-draft-mobile.png") });
  await draft.getByRole("button", { name: "Close report builder" }).click();
  await expect(page.locator(".scouting-report-reader")).toHaveCount(0);
  await page.locator("[data-draft-scouting-comparison-report]").click();
  await expect(draft.getByLabel("Assessment")).toHaveValue("Watch next match");
  await draft.getByRole("button", { name: "Save report" }).click();
  const reader = page.locator(".scouting-report-reader").first();
  await reader.locator("summary").first().click();
  await expect(reader).toContainText("Not assessed");
  await expect(reader).toContainText("P80");
  await expect(reader).not.toContainText("3/5");
  await reader.getByRole("button", { name: "New revision" }).click();
  await expect(draft.getByLabel("Assessment")).toHaveValue("Watch next match");
  await draft.getByLabel("Next step").fill("Review");
  await draft.getByRole("button", { name: "Save revision" }).click();
  await expect(page.locator(".scouting-report-reader")).toHaveCount(2);
  await reader.locator("summary").first().click();
  await reader.getByRole("button", { name: "Reopen in Compare" }).click();
  await expect(comparison).toContainText("P80");
  const saveToList = page.locator("[data-save-comparison-list]");
  await saveToList.selectOption({ index: 1 });
  await expect(saveToList).toBeDisabled();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("football-scouting-v1")));
  expect(stored.lists[0].recordIds).toEqual(["qa-athena", "qa-lena"]);
  expect(stored.targets).toHaveLength(0);
  expect(stored.reports[0].revisionOf).toBe(stored.reports[1].id);
  expect(stored.reports[0].comparison.players[0].season).toBe("2026");
  await page.getByRole("tab", { name: "Database", exact: true }).click();
  for (const name of ["Ida West", "Noor East", "Evie South"]) {
    await page.getByLabel(`More actions for ${name}`, { exact: true }).click();
    await page.getByRole("button", { name: `Add ${name} to Compare`, exact: true }).click();
  }
  await expect(page.getByText("Compare is full. Remove a player to add another.")).toBeVisible();
  await page.getByRole("button", { name: "Open Compare", exact: true }).click();
  const selected = page.locator(".scouting-comparison-selected-player:not(.is-empty)");
  await expect(selected).toHaveCount(4);
  await expect(selected.filter({ hasText: "Evie South" })).toHaveCount(0);
  expect(legacyDownloads).toEqual([]);
  expect(boot.pageErrors).toEqual([]);
});

for (const [scenario, title] of [
  ["empty", "falls back once for an empty current squad"],
  ["club", "keeps a saved club and season on first load"],
  ["search", "keeps a restored home team search on one page"],
]) {
  test("Scouting " + title, async ({ page }) => {
    const requests = [];
    const preset = scenario === "club";
    const search = scenario === "search";
    const club = search ? "North Carolina Courage" : "Bay FC";
    const season = "2024";
    await page.route("**/api/scouting**", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const data = { ok: true, enabled: true, source: "api" };
      const options = { leagues: ["NWSL"], seasons: [season], teams: [club], positions: ["GK"] };
      if (params.get("action") === "status") return route.fulfill({ json: { ...data, dataset: { available: true, ready: true, readMode: "versioned" } } });
      if (params.get("action") !== "snapshot") return route.fulfill({ json: { ...data, options } });
      const team = params.get("team") || "";
      requests.push([team, params.get("season") || "", params.get("query") || "", params.get("limit")]);
      const records = team && team !== club ? [] : [["keeper", "Other keeper", club, club, "NWSL", season, "GK", 31, 20, 1338, "", "", "", "", {}]];
      return route.fulfill({ json: { ...data, options, metrics: [], records,
        page: { limit: Number(params.get("limit")), offset: 0, total: records.length, returned: records.length, hasMore: false } } });
    });
    const databaseFilters = search ? { query: club, season, metricIds: ["age"] } : preset ? { team: club, season } : {};
    await seedScoutingAccess(page, { activeTab: "database", databaseFilters });
    await bootApp(page);
    await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
    await openWorkspace(page, "scouting");
    await loadScoutingDatabase(page);
    await expect(page.locator("[data-scouting-record-grid]")).toContainText("Other keeper");
    await expect(page.locator("[data-scouting-team-filter]")).toHaveValue(preset ? club : "");
    await expect(page.locator('[data-scouting-filter="season"]')).toHaveValue(preset || search ? season : "all");
    await expect(page.locator("[data-scouting-database-search-input]")).toHaveValue(search ? club : "");
    if (search) expect(requests).toEqual([["", season, club, "50"]]);
    else if (preset) expect(requests).toEqual([[club, season, "", "50"]]);
    else expect(requests).toEqual([["North Carolina Courage", String(new Date().getFullYear()), "", "50"], ["", "", "", "20"]]);
  });
}

for (const mode of ["desktop", "mobile"]) {
  test.describe(`Scouting Database return on ${mode}`, () => {
    test.use(mode === "mobile" ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1418, height: 756 } });

    test("opens the current squad in one request and respects Clear all across tabs", async ({ page }, testInfo) => {
      const team = "North Carolina Courage";
      const season = String(new Date().getFullYear());
      const requests = [];
      let interruptRestore = false;
      const options = { leagues: ["NWSL"], seasons: [season], teams: [team, "Bay FC"], positions: ["GK"] };
      await page.route("**/api/scouting**", async (route) => {
        const params = new URL(route.request().url()).searchParams;
        const data = { ok: true, enabled: true, source: "api" };
        const action = params.get("action");
        if (action === "status") return route.fulfill({ json: { ...data, dataset: { available: true, ready: true, readMode: "versioned" } } });
        if (action !== "snapshot") return route.fulfill({ json: { ...data, options } });
        requests.push(Object.fromEntries(params));
        const scoped = Boolean(params.get("team"));
        if (interruptRestore && scoped) {
          interruptRestore = false;
          return route.fulfill({ json: { ...data, enabled: false } });
        }
        const club = scoped ? team : "Bay FC";
        const records = Array.from({ length: scoped ? 24 : 1 }, (_, i) =>
          [String(i), "Keeper " + i, club, club, "NWSL", season, "GK", 31, 20, 1338, "", "", "", "", {}]);
        return route.fulfill({ json: { ...data, records, options, metrics: [{ id: "age", label: "Age" }],
          page: { offset: 0, limit: Number(params.get("limit")), returned: records.length, total: records.length, hasMore: false } } });
      });
      await seedScoutingAccess(page);
      await bootApp(page);
      await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
      await openWorkspace(page, "scouting");
      await openScoutingDatabaseTab(page);
      await loadScoutingDatabase(page);
      expect(requests).toEqual([expect.objectContaining({ team, season, metricIds: "age", limit: "50" })]);
      expect(Number(requests[0].metricMin || 0)).toBe(0);
      const teamInput = page.locator("[data-scouting-team-filter]");
      await expect(teamInput).toHaveValue(team);
      await expect(page.locator('[data-scouting-filter="season"]')).toHaveValue(season);
      await expect(page.locator("[data-scouting-active-filter-bar]")).toContainText("Age");
      await expect(page.locator("[data-scouting-record-grid]")).toContainText("Keeper 23");
      await page.locator('[data-scouting-tab="shadow-xi"]').click();
      // Separate the in-browser interaction from Playwright's click and assertion polling.
      await page.evaluate(() => {
        document.addEventListener("click", (event) => {
          performance.mark("role-click", { startTime: event.timeStamp });
          const nextFrame = () => {
            const grid = document.querySelector("[data-scouting-record-grid]");
            if (grid?.textContent.includes("Keeper 23")) performance.mark("stale-squad");
            if (grid?.getClientRects().length && grid.innerText.includes("Bay FC")) {
              performance.measure("role-results", "role-click");
            } else {
              requestAnimationFrame(nextFrame);
            }
          };
          requestAnimationFrame(nextFrame);
        }, { capture: true, once: true });
      });
      const start = await page.evaluate(() => performance.now());
      await page.getByRole("button", { name: "Find targets for GK", exact: true }).click();
      await expect(page.locator("[data-scouting-record-grid]")).toContainText("Bay FC");
      console.log("[scouting-role-search]", mode, Math.round(await page.evaluate((t) => performance.now() - t, start)));
      await page.waitForFunction(() => performance.getEntriesByName("role-results").length > 0);
      expect(await page.evaluate(() => performance.getEntriesByName("stale-squad").length)).toBe(0);
      console.log("[scouting-role-click-to-results]", mode, await page.evaluate(() =>
        Math.round(performance.getEntriesByName("role-results")[0].duration)));
      expect(requests.at(-1).position).toBe("GK");
      expect(requests.at(-1).team || "").toBe("");
      expect(requests.at(-1).season).toBe(season);
      await expect(teamInput).toHaveValue("");
      const sort = page.getByRole("combobox", { name: "Sort by" });
      await sort.selectOption("matches");
      await expect(page.locator(".scouting-sort-fact").first()).toContainText("20");
      expect(requests.at(-1).sortMetricId).toBe("matches");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`role-search-${mode}.png`) });
      interruptRestore = mode === "desktop";
      await page.getByRole("button", { name: "Restore previous search" }).click();
      await expect(teamInput).toHaveValue(team);
      await expect(sort).toHaveValue("minutes");
      if (mode === "desktop") {
        const retry = page.getByRole("button", { name: "Retry search" });
        await expect(retry).toBeVisible();
        await expect(page.locator("[data-scouting-record-grid]")).not.toContainText("Bay FC");
        await retry.click();
      }
      await expect(page.locator("[data-scouting-record-grid]")).toContainText("Keeper 23");
      await page.locator("[data-scouting-clear-all-filters]").click();
      await expect(page.locator("[data-scouting-record-grid]")).toContainText("Bay FC");
      await page.locator('[data-scouting-tab="lists"]').click();
      await openScoutingDatabaseTab(page);
      await expect(teamInput).toHaveValue("");
      await expect(page.locator('[data-scouting-filter="season"]')).toHaveValue("all");
      expect(requests.at(-1).limit).toBe("20");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test("restores the same search, filter, page, row and focus", async ({ page }) => {
      // Trace capture spans several full mobile tables before the profile round trip.
      if (mode === "mobile") test.setTimeout(90_000);
      const snapshotRequests = [];
      const options = { leagues: ["NWSL"], seasons: ["2025", "2026"], teams: ["Test FC"], positions: ["CF"], countryTokens: ["united states", "mexico", "jamaica"] };
      const player = (i, season) => [`return-${i}`, `Maya Player ${i}`, "Test FC", "Test FC", "NWSL", season, "CF", 24, 20, 1600,
        i % 3 === 1 ? "Jamaica" : "", i % 3 === 0 ? "United States, Mexico" : "", "", "", {}];
      await page.route("**/api/scouting**", (route) => {
        const params = new URL(route.request().url()).searchParams;
        const action = params.get("action");
        const data = { ok: true, enabled: true, source: "api" };
        if (action === "status") return route.fulfill({ json: { ...data, dataset: { available: true, ready: true, readMode: "versioned" } } });
        if (action === "options") return route.fulfill({ json: { ...data, options } });
        if (action === "profile") {
          const index = Number(params.get("recordId")?.split("-").at(-1)) || 33;
          return route.fulfill({ json: { ...data, record: player(index, "2025"), seasons: [player(index, "2025")] } });
        }
        if (action !== "snapshot") return route.fulfill({ json: { ...data, records: [] } });
        const offset = Number(params.get("offset"));
        const season = params.get("season") || "2026";
        const countries = params.get("countries");
        const selectedCodes = (countries || "").split(",");
        snapshotRequests.push({ offset, season, query: params.get("query"), countries });
        const pool = Array.from({ length: 120 }, (_, i) => player(i, season))
          .filter((row) => !countries || (selectedCodes.includes("MX") || selectedCodes.includes("US")) && row[11] ||
            selectedCodes.includes("JM") && row[10]);
        const records = pool.slice(offset, offset + 20);
        const hasMore = offset + records.length < pool.length;
        return route.fulfill({ json: { ...data, options, records, metrics: [], page: {
          offset, limit: 20, returned: records.length, total: pool.length, hasMore, nextOffset: hasMore ? offset + 20 : null,
        } } });
      });
      await seedScoutingAccess(page, { activeTab: "database" });
      const boot = await bootApp(page);
      await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
      await openWorkspace(page, "scouting");
      const search = page.getByRole("searchbox", { name: "Search players", exact: true });
      await expect(page.locator('[data-scouting-record-row="return-0"]')).toBeVisible();
      await search.fill("Maya");
      // Exercise live search on touch screens and explicit submit on desktop.
      if (mode === "desktop") await search.press("Enter");
      await expect.poll(() => snapshotRequests.at(-1)?.query).toBe("Maya");
      await expect(page.locator('[data-scouting-clear-filter="query"]')).toContainText("Maya");
      const toolbar = page.getByRole("region", { name: "Player database controls" });
      await expect(toolbar.getByRole("searchbox", { name: "Search players", exact: true })).toBeVisible();
      await expect(page.locator("[data-scouting-database-search-form]")).toHaveCount(1);
      const flags = page.locator('[data-scouting-record-row="return-0"] .scouting-discovery-flag');
      await expect(flags).toHaveCount(2);
      await expect(flags.first()).toBeVisible();
      await expect(page.getByTitle("Passport: United States, Mexico").first()).toBeVisible();
      await expect(page.getByTitle("Birth country: Jamaica").first()).toBeVisible();
      await expect(page.locator('[data-scouting-record-row="return-2"] .scouting-discovery-country')).toHaveAttribute("title", "Country not recorded");
      await expect(page.locator("[data-scouting-paging-slot]")).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      const season = page.locator('[data-scouting-filter="season"]');
      await season.selectOption("2025");
      await expect(page.locator(".scouting-record-season").first()).toHaveText("2025");
      const next = toolbar.getByRole("button", { name: "Next", exact: true });
      await next.click();
      await expect.poll(() => snapshotRequests.at(-1)?.offset).toBe(20);
      const countryPicker = toolbar.locator("[data-scouting-country-picker]");
      const country = countryPicker.locator("summary");
      await country.click();
      const requestCountBeforeSelection = snapshotRequests.length;
      const countrySearch = countryPicker.getByRole("searchbox", { name: "Search countries" });
      for (const label of ["Mexico", "United States"]) {
        await countrySearch.fill(label);
        await countryPicker.getByRole("checkbox", { name: label, exact: true }).check();
      }
      expect(snapshotRequests).toHaveLength(requestCountBeforeSelection);
      await countryPicker.getByRole("button", { name: "Apply", exact: true }).click();
      await expect.poll(() => snapshotRequests.at(-1)).toEqual({ query: "Maya", season: "2025", offset: 0, countries: "MX,US" });
      await expect(page.locator('[data-scouting-record-row="return-0"]')).toHaveCount(1);
      await expect(page.locator('[data-scouting-record-row="return-1"]')).toHaveCount(0);
      await expect(country).toHaveText("2 selected");
      await expect(country).toBeFocused();
      await next.click();
      const row = page.locator('[data-scouting-record-row="return-96"]');
      const trigger = row.getByRole("button", { name: "Maya Player 96", exact: true });
      await trigger.scrollIntoViewIfNeeded();
      const before = await row.evaluate((element) => ({
        top: element.getBoundingClientRect().top,
        scroll: window.footballScienceOverlayStability.getBackgroundScroller().scrollTop,
      }));
      const searchCount = snapshotRequests.length;
      expect(before.scroll).toBeGreaterThan(300);
      expect(snapshotRequests.at(-1)).toEqual({ query: "Maya", season: "2025", offset: 20, countries: "MX,US" });

      if (mode === "mobile") await trigger.tap();
      else await trigger.press("Enter");
      const profile = page.getByRole("dialog", { name: "Maya Player 96" });
      await expect(profile).toBeVisible();
      await expect(profile).not.toHaveAttribute("aria-busy", "true");
      if (mode === "mobile") await profile.getByRole("button", { name: "Close scouting profile" }).tap();
      else {
        await profile.getByRole("button", { name: "Next", exact: true }).click();
        const nextProfile = page.getByRole("dialog", { name: "Maya Player 99" });
        await expect(nextProfile).toBeVisible();
        await expect(nextProfile).not.toHaveAttribute("aria-busy", "true");
        await nextProfile.getByRole("button", { name: "Back to database" }).click();
      }
      await expect(page.locator("[data-scouting-profile-modal]")).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(search).toHaveValue("Maya");
      await expect(season).toHaveValue("2025");
      await expect(country).toHaveText("2 selected");
      await expect.poll(() => row.evaluate((element) => ({
        top: element.getBoundingClientRect().top,
        scroll: window.footballScienceOverlayStability.getBackgroundScroller().scrollTop,
      }))).toEqual(before);
      expect(snapshotRequests).toHaveLength(searchCount);
      if (mode === "desktop") {
        await trigger.press("Enter");
        await expect(profile).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(profile).toBeHidden();
        await expect(trigger).toBeFocused();
      }
      expect(boot.pageErrors).toEqual([]);
    });
  });
}

test("Scouting Compare loads metric choices on demand before Database and distinguishes player seasons", async ({ page }, testInfo) => {
  const actions = [];
  const legacy = [];
  await page.context().route(/\/scouting-import-data\.js(?:\?|$)/, (route) => {
    legacy.push(route.request().url());
    return route.abort();
  });
  const metrics = [{ id: "xg", label: "xG" }, { id: "xa", label: "xA" }, { id: "press", label: "Pressures" }];
  const records = ["2026", "2025"].map((season, index) => [
    "test-" + season, "M. Smith", "Test Club", "Test Club", "NWSL", season, "RW", 23, 0, index ? 0 : 1315, "", "", "", "",
    { xg: 0.6, xa: 0.3, press: 15, "matches-played": { value: index ? 0 : 13 } }, null, null, season, null, season,
    { versionedBenchmarks: Object.fromEntries(metrics.map(({ id }) => [id, { p: [90, 70 + index * 10] }])) },
  ]);
  await page.route("**/api/scouting**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    const response = { ok: true, enabled: true, source: "api" };
    if (action === "status") return route.fulfill({ json: { ...response, dataset: { ready: true, available: true, readMode: "versioned" } } });
    if (action === "search") {
      actions.push(Object.fromEntries(params));
      return route.fulfill({ json: { ...response, records: params.get("query") ? records : [], metrics: params.get("includeMetrics") === "1" ? metrics : null } });
    }
    return route.fulfill({ json: response });
  });
  await seedScoutingAccess(page, { activeTab: "comparison" });
  const boot = await bootApp(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
  await openWorkspace(page, "scouting");
  await page.getByRole("tab", { name: "Compare", exact: true }).click();
  await page.locator("[data-scouting-comparison-metric-summary]").click();
  await expect(page.getByRole("checkbox", { name: "xG", exact: true })).toBeVisible();
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({ limit: "1", includeMetrics: "1", includeBenchmarks: "0" });
  await page.screenshot({ path: testInfo.outputPath("compare-metrics.png") });
  for (const metric of metrics) await page.getByRole("checkbox", { name: metric.label, exact: true }).check();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search player", exact: true });
  for (const season of ["2026", "2025"]) {
    await search.fill("Smith");
    const match = page.locator(`[data-add-scouting-comparison-player="test-${season}"]`);
    await expect(match).toContainText(season);
    await match.click();
  }
  await expect(page.getByRole("img", { name: "Comparison radar overlay" })).toBeVisible();
  await expect(page.locator(".scouting-comparison-radar-legend span")).toHaveText(["M. Smith · 2026", "M. Smith · 2025"]);
  await expect(page.locator(".scouting-compare-name strong")).toHaveText(["M. Smith · 2026", "M. Smith · 2025"]);
  await expect(page.locator(".scouting-comparison-evidence")).toContainText("6/6 data points");
  await expect(page.locator(".scouting-comparison-table-row").filter({ hasText: "Season" }).locator("[role=cell]")).toHaveText(["2026", "2025"]);
  await expect(page.locator(".scouting-comparison-table-row").filter({ hasText: "Matches" }).locator("[role=cell]")).toHaveText(["13", "0"]);
  await page.screenshot({ path: testInfo.outputPath("compare-scores.png") });
  expect(legacy).toEqual([]);
  expect(boot.pageErrors).toEqual([]);
});

test("Scouting server browsing reaches page three and Compare searches without a legacy download", async ({ page }) => {
  const requestedOffsets = [];
  const legacyRequests = [];
  await page.context().route(/\/scouting-import-data\.js(?:\?|$)/, (route) => {
    legacyRequests.push(route.request().url());
    return route.abort();
  });
  const createRecord = (id, name, rank) => [
    id, name, "Test FC", "Test FC", "NWSL", "2026", "CF", 25, 20, 1600, "", "", "", "",
    { xg: { value: 0.42, quality: "trusted" } }, null, null, id, null, id,
    { versionedBenchmarks: { xg: { p: [3515, rank], ls: [40, rank] } } },
  ];
  await page.route("**/api/scouting**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const action = params.get("action");
    const response = { ok: true, enabled: true, source: "api" };
    if (action === "status") {
      return route.fulfill({ json: { ...response, dataset: { available: true, ready: true, readMode: "versioned" } } });
    }
    if (action === "options") {
      return route.fulfill({ json: { ...response, options: { leagues: ["NWSL"], seasons: ["2026"], teams: ["Test FC"], positions: ["CF"] } } });
    }
    if (action === "search") {
      const isSheridan = params.get("query") === "Sheridan";
      const record = isSheridan ? createRecord("sheridan", "K. Sheridan", 97) : createRecord("candidate", "A. Candidate", 84);
      return route.fulfill({ json: { ...response, records: [record], metrics: [{ id: "xg", label: "xG", direction: "higher" }] } });
    }
    if (action === "profile") {
      const record = createRecord("record-40", "Player page 3", 96);
      const season = createRecord("record-2025", "Player page 3", 77);
      season[5] = "2025";
      record[20].versionedAverageBenchmarks = { xg: { p: [3515, 90] } };
      return route.fulfill({ json: { ...response, record, seasons: [record, season] } });
    }
    expect(action).toBe("snapshot");
    const offset = Number(params.get("offset"));
    requestedOffsets.push(offset);
    return route.fulfill({ json: {
      ...response,
      records: [createRecord(`record-${offset}`, `Player page ${offset / 20 + 1}`, 23)],
      metrics: [{ id: "xg", label: "xG", direction: "higher" }],
      page: { offset, limit: 20, returned: 1, total: offset === 0 ? 60 : null, hasMore: offset < 40, nextOffset: offset < 40 ? offset + 20 : null },
    } });
  });

  await seedScoutingAccess(page);
  await bootApp(page);
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "synthetic-scouting-qa-token"; });
  await openWorkspace(page, "scouting");
  await openScoutingDatabaseTab(page);
  await loadScoutingDatabase(page);
  const grid = page.locator("[data-scouting-record-grid]");
  const next = page.getByRole("region", { name: "Player database controls" }).getByRole("button", { name: "Next", exact: true });
  await expect(grid).toContainText("Player page 1");
  await next.click();
  await expect(grid).toContainText("Player page 2");
  await expect(next).toBeEnabled();
  await next.click();
  await expect(grid).toContainText("Player page 3");
  expect(requestedOffsets).toEqual([0, 20, 40]);

  const profileRequest = page.waitForResponse((response) => new URL(response.url()).searchParams.get("action") === "profile");
  await grid.locator('[data-open-scouting-record="record-40"]').first().click();
  await profileRequest;
  const modal = page.getByRole("dialog", { name: "Player page 3" });
  const seasonControl = modal.locator("[data-scouting-profile-spider-season]");
  await expect(seasonControl).toContainText("2025");
  await seasonControl.selectOption("average");
  await expect(seasonControl).toHaveValue("average");
  await modal.getByRole("button", { name: "Close scouting profile" }).click();

  await page.locator('.scouting-tab[data-scouting-tab="comparison"]').click();
  const playerSearch = page.locator("[data-scouting-comparison-player-search]");
  await playerSearch.fill("Sheridan");
  await page.getByText("K. Sheridan", { exact: true }).click();
  await playerSearch.fill("Candidate");
  await page.getByText("A. Candidate", { exact: true }).click();
  await page.locator("[data-scouting-comparison-metric-summary]").click();
  await page.locator('[data-scouting-comparison-metric-checkbox][value="xg"]').check();
  const row = page.locator(".scouting-comparison-table-row").filter({ has: page.getByText("xG", { exact: true }) });
  await expect(row).toContainText("P97");
  await expect(row).toContainText("P84");
  expect(legacyRequests).toEqual([]);
});

test("Scouting compare set hydrates saved players outside the current worker page", async ({ page }) => {
  test.setTimeout(180_000);
  const offPageRecord = getFallbackCompareRecordOutsideFirstPage();
  expect(offPageRecord.id).toBeTruthy();
  expect(offPageRecord.name).toBeTruthy();
  await seedScoutingAccess(page, {
    activeTab: "shadow-xi",
    compareRecordIds: [offPageRecord.id],
    databaseFilters: {
      offset: 0,
      sortMetricId: "minutes",
    },
  });
  await prepareScoutingDatabase(page);

  const advancedFiltersToggle = page.locator("[data-toggle-scouting-advanced-filters]").first();
  await expect(advancedFiltersToggle).toBeEnabled({ timeout: 15_000 });
  await advancedFiltersToggle.click();
  const modeToggle = page.locator(".scouting-database-advanced-filters [data-toggle-scouting-database-mode]").first();
  await expect(modeToggle).toBeEnabled({ timeout: 15_000 });
  await modeToggle.click();
  await expect(page.locator(".scouting-compare-set").first()).toContainText(offPageRecord.name, { timeout: 30_000 });
});

test("Scouting worker returns dual passports on either country without shipping all rows to the page", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const worker = new Worker("/scouting-database-worker.js");
    let id = 0;
    const query = (countries) => new Promise((resolve, reject) => {
      const requestId = ++id;
      const receive = ({ data }) => {
        if (data.requestId !== requestId) return;
        worker.removeEventListener("message", receive);
        if (data.type === "error") reject(new Error(data.message));
        else resolve(data.database);
      };
      worker.addEventListener("message", receive);
      worker.postMessage({
        type: "query", requestId, query: { query: "Ordonez", countries, limit: 20, includeOptions: "0", includeMetrics: "0" },
      });
    });
    try {
      const output = {};
      for (const countries of ["US", "MX", "CA", "MX,US"]) {
        const { records, page } = await query(countries);
        output[countries] = { names: records.map((record) => record[1]), limit: page.limit };
      }
      return output;
    } finally {
      worker.terminate();
    }
  });
  expect(result.US.names).toContain("D. Ordonez");
  expect(result.MX.names).toContain("D. Ordonez");
  expect(result.CA.names).not.toContain("D. Ordonez");
  expect(result["MX,US"].names.filter((name) => name === "D. Ordonez")).toEqual(["D. Ordonez"]);
  expect(result.MX.limit).toBe(20);
});

for (const width of [1470, 390]) {
  test(`Scouting empty position picker filters, cancels and places a player at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 758 });
    await seedScoutingAccess(page, { activeTab: "my-team" });
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({
      players: [{ id: "qa-keeper", name: "Maya Silva", position: "Goalkeeper", rosterType: "squad", status: "Available", number: "12", photoUrl: "https://external.invalid/player.png" }],
    })), playerProfilesKey);
    await page.goto("/?workspace=scouting");
    const role = page.locator(".scouting-my-team-drop-card").first();
    await expect(role).toBeEnabled();
    const portrait = page.locator('[data-select-scouting-my-team-player="qa-keeper"] .scouting-my-team-avatar');
    await expect(portrait).toHaveText("12");
    await expect(portrait.locator("img")).toHaveCount(0);
    const slot = await role.getAttribute("data-assign-scouting-my-team-slot");
    await expect(role).toHaveAccessibleName("Add player to GK");
    const selectKeeper = page.locator('[data-select-scouting-my-team-player="qa-keeper"] [data-scouting-select-unassigned]');
    await selectKeeper.press("Space");
    await expect(role).toHaveAccessibleName("Assign selected player to GK");
    await selectKeeper.press("Space");
    await expect(role).toHaveAccessibleName("Add player to GK");
    await role.press("Enter");
    const picker = page.getByRole("dialog", { name: /Add player to/ });
    const search = picker.getByRole("searchbox");
    await expect(search).toBeFocused();
    const player = picker.locator('[data-scouting-place-player="qa-keeper"]');
    const name = await player.locator("strong").innerText();
    await search.fill("no__such_player");
    await expect(picker.getByText("No matching players")).toBeVisible();
    await picker.getByRole("button", { name: "Cancel placement" }).click();
    await expect(picker).not.toBeVisible();
    await role.click();
    await expect(search).toHaveValue("");
    await search.fill(name);
    await page.screenshot({ path: testInfo.outputPath(`position-${width}.png`) });
    await player.click();
    await expect(picker).not.toBeVisible();
    await expect(page.locator(`[data-scouting-inspect-position="${slot}"]`)).toContainText(name);
  });
}

test("Scouting My Team formation and squad placement stay stable", async ({ page }) => {
  test.setTimeout(120_000);
  await seedScoutingAccess(page);
  await page.addInitScript(
    ({ key }) => {
      window.localStorage.setItem(
        key,
        JSON.stringify({
          selectedPlayerId: "",
          removedPlayerIds: [],
          players: [
            {
              id: "qa-my-team-gk",
              name: "QA My Team Keeper",
              position: "Goalkeeper",
              rosterType: "squad",
              status: "Available",
              rosterOrder: 1,
            },
            {
              id: "qa-my-team-defender",
              name: "QA My Team Defender",
              position: "Defender",
              rosterType: "squad",
              status: "Available",
              rosterOrder: 2,
            },
          ],
        })
      );
    },
    { key: playerProfilesKey }
  );
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);

  await openWorkspace(page, "scouting");
  const myTeamTab = page.locator('.scouting-tab[data-scouting-tab="my-team"]').first();
  await expect(myTeamTab).toBeVisible();
  await myTeamTab.click();
  await expect(myTeamTab).toHaveClass(/is-active/);

  const formationSelect = page.locator("[data-scouting-my-team-formation]").first();
  await expect(formationSelect).toBeEnabled({ timeout: 15_000 });
  await formationSelect.selectOption("3-5-2");
  await expect(formationSelect).toHaveValue("3-5-2");
  await expect(page.locator(".scouting-my-team-pitch").first()).toHaveAttribute("aria-label", /3-5-2/);

  const benchPlayer = page.locator(".scouting-my-team-player:not(.is-compact)").first();
  await expect(benchPlayer).toBeVisible({ timeout: 15_000 });
  const playerName = (await benchPlayer.locator("strong").first().innerText()).trim();
  const selectBenchPlayer = benchPlayer.getByRole("button", { name: playerName });
  await selectBenchPlayer.focus();
  await selectBenchPlayer.press("Space");
  await expect(benchPlayer).toHaveClass(/is-selected/);
  await expect(selectBenchPlayer).toHaveAttribute("aria-pressed", "true");

  const gkSlot = page.locator('[data-scouting-my-team-drop-slot="gk"]').first();
  await gkSlot.getByRole("button", { name: "Assign selected player to GK" }).press("Enter");
  await expect(gkSlot.locator(".scouting-my-team-player.is-compact")).toContainText(playerName);

  const nextBenchPlayer = page.locator(".scouting-my-team-player:not(.is-compact)").first();
  await expect(nextBenchPlayer).toBeVisible({ timeout: 15_000 });
  const draggedPlayerName = (await nextBenchPlayer.locator("strong").first().innerText()).trim();
  const rbSlot = page.locator('[data-scouting-my-team-drop-slot="rb"]').first();
  await nextBenchPlayer.dragTo(rbSlot);
  await expect(rbSlot.locator(".scouting-my-team-player.is-compact")).toContainText(draggedPlayerName);

  const assignToFilled = gkSlot.getByRole("button", { name: "Assign selected player to GK" });
  await expect(assignToFilled).toBeHidden();
  const unassigned = page.locator("[data-scouting-select-unassigned]").first();
  await unassigned.press("Space");
  await expect(assignToFilled).toBeVisible();
  await assignToFilled.press("Enter");
  await expect(assignToFilled).toBeHidden();

  await page.locator('.scouting-tab[data-scouting-tab="shadow-xi"]').first().click();
  await myTeamTab.click();
  await expect(page.locator("[data-scouting-my-team-formation]").first()).toHaveValue("3-5-2");
});

test("Scouting squad boards fit every formation and keep full depth accessible", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1418, height: 756 });
  const slots = ["gk", "rb", "rcb", "lcb", "lb", "dmf", "rcmf", "lcmf", "rw", "cf", "lw"];
  const groups = Object.fromEntries(slots.map((role) => [role, [1, 2, 3].map((rank) => `qa-${role}-${rank}`)]));
  await seedScoutingAccess(page, { activeTab: "my-team", myTeam: { slots: groups }, shadowXi: { slots: groups } });
  await page.addInitScript(({ key, groups }) => {
    const players = Object.values(groups).flat().map((id, rosterOrder) => ({
      id, name: `Alexandria ${id.split("-")[1].toUpperCase()} ${id.at(-1)}`, position: "Midfielder", rosterType: "squad", status: "Available", rosterOrder,
    }));
    localStorage.setItem(key, JSON.stringify({ players, removedPlayerIds: [] }));
  }, { key: playerProfilesKey, groups });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await openWorkspace(page, "scouting");

  const expectDesktopBoardGeometry = async ({ tabId, summarySelector, layoutSelector, formationSelector }) => {
    const tab = page.locator(`.scouting-tab[data-scouting-tab="${tabId}"]`).first();
    await tab.click();
    await expect(tab).toHaveClass(/is-active/);
    await expect(page.locator(summarySelector).first()).toBeVisible({ timeout: 15_000 });

    const formation = page.locator(formationSelector);
    const layout = page.locator(layoutSelector);
    await expect(layout.locator(".scouting-my-team-player.is-compact")).toHaveCount(11);
    for (const size of [{ width: 1470, height: 763 }, { width: 1418, height: 756 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
      await page.setViewportSize(size);
      for (const shape of ["4-3-3", "4-2-3-1", "3-4-3", "3-5-2", "4-4-2"]) {
        await formation.selectOption(shape);
        const geometry = await layout.evaluate((board, summaryQuery) => {
          const summary = board.querySelector(summaryQuery)?.getBoundingClientRect();
          const pitch = board.querySelector(".scouting-shadow-pitch");
          const pitchRect = pitch.getBoundingClientRect();
          const lines = pitch.querySelector(".scouting-field").getBoundingClientRect();
          const centre = pitch.querySelector(".scouting-centre-circle").getBoundingClientRect();
          const side = board.querySelector(".scouting-shadow-side").getBoundingClientRect();
          const roles = Array.from(pitch.querySelectorAll(".scouting-shadow-slot"), (slot) => ({
            id: slot.dataset.myTeamSlotRole || slot.dataset.shadowSlotRole,
            rect: slot.getBoundingClientRect(),
          }));
          const collisions = roles.flatMap(({ id, rect: a }, index) => roles.slice(index + 1).filter(({ rect: b }) =>
            a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1
          ).map((role) => `${id}:${role.id}`));
          return {
            documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            summaryAbovePitch: Boolean(summary && summary.bottom <= pitchRect.top),
            pitchBesideSquad: pitchRect.right <= side.left,
            wholePitchVisible: pitchRect.bottom <= window.innerHeight,
            roundCentre: centre.width > 0 && Math.abs(centre.width - centre.height) < 1,
            outsideTouchlines: roles.filter(({ rect }) => rect.left < lines.left || rect.right > lines.right ||
              rect.top < lines.top || rect.bottom > lines.bottom).map(({ id }) => id),
            clippedRoles: roles.filter(({ rect }) => rect.left < pitchRect.left - 1 || rect.right > pitchRect.right + 1 ||
              rect.top < pitchRect.top - 1 || rect.bottom > pitchRect.bottom + 1).map(({ id }) => id),
            collisions,
            clippedLabels: Array.from(pitch.querySelectorAll(".scouting-shadow-tile-role"))
              .filter((label) => label.scrollWidth > label.clientWidth + 1).map((label) => label.textContent),
          };
        }, summarySelector);

        expect(geometry, `${tabId} ${shape} at ${size.width}px`).toMatchObject({
          documentOverflow: 0,
          summaryAbovePitch: true,
          pitchBesideSquad: true,
          wholePitchVisible: true,
          roundCentre: true,
          outsideTouchlines: [],
          clippedRoles: [],
          collisions: [],
          clippedLabels: [],
        });
      }
    }
    await page.setViewportSize({ width: 1418, height: 756 });
    await formation.selectOption("4-3-3");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath(`${tabId}-pitch.png`) });
    if (tabId === "shadow-xi") {
      const slot = layout.locator('[data-shadow-slot-role="lcmf"]');
      await expect(slot.getByRole("button", { name: "Find targets for LCMF" })).toHaveText("LCMF");
      await slot.getByRole("button", { name: "LCMF: 3 targets, show depth" }).click();
      await expect(slot.locator(".scouting-shadow-player-row")).toHaveCount(3);
      await layout.getByRole("button", { name: "Pitch", exact: true }).click();
    }
    await layout.getByRole("button", { name: "Depth", exact: true }).click();
    await expect(layout.getByRole("button", { name: "Depth", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(layout.locator(".scouting-my-team-player.is-compact")).toHaveCount(33);
    await layout.getByRole("button", { name: "Pitch", exact: true }).click();
    await expect(layout.locator(".scouting-my-team-player.is-compact")).toHaveCount(11);
    if (tabId === "my-team") {
      const roleTrigger = layout.locator('[data-scouting-inspect-position="cf"]');
      const depth = layout.getByRole("region", { name: "CF 3 players" });
      const totals = layout.getByLabel("My Team overview").locator("dd");
      const unassigned = await layout.locator("[data-scouting-select-unassigned]").count();
      await expect(totals).toHaveText(["11/11", `33/${33 + unassigned}`]);
      await expect(roleTrigger).toHaveAccessibleName("CF: Alexandria CF 1, Alexandria CF 2, Alexandria CF 3, position depth");
      await expect(roleTrigger.locator(".scouting-lineup-next b")).toHaveText("+1");
      await roleTrigger.locator(".scouting-my-team-avatar").click();
      await expect(depth.getByRole("heading")).toBeFocused();
      await depth.getByRole("button", { name: "Back to squad" }).click();
      await expect(roleTrigger).toBeFocused();
      await expect(layout.locator(".scouting-my-team-pitch [data-scouting-my-team-spider-shell]")).toHaveCount(0);
      for (const width of [1418, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 756 });
        await roleTrigger.press("Enter");
        await expect(roleTrigger).toHaveAttribute("aria-expanded", "true");
        await expect(depth.getByRole("heading")).toBeFocused();
        await expect(depth.getByRole("listitem")).toHaveCount(3);
        await expect(depth.getByRole("listitem").first()).toContainText("Alexandria CF 1");
        await expect(depth.getByRole("listitem").last()).toContainText("Alexandria CF 3");
        await expect(depth.getByRole("listitem").last()).toBeInViewport({ ratio: 1 });
        await expect(layout.getByRole("button", { name: "Pitch", exact: true })).toHaveAttribute("aria-pressed", "true");
        await page.screenshot({ path: testInfo.outputPath(`position-inspector-${width}.png`) });
        const spider = depth.getByLabel("Open spider for Alexandria CF 1", { exact: true });
        await spider.click();
        await expect(depth.locator(".scouting-my-team-spider-panel")).toBeVisible();
        await spider.click();
        await depth.getByRole("button", { name: "Back to squad" }).click();
        await expect(depth).toBeHidden();
        await expect(roleTrigger).toBeFocused();
        await expect(roleTrigger).toHaveAttribute("aria-expanded", "false");
      }
      await page.setViewportSize({ width: 1418, height: 756 });
    }
  };

  await expectDesktopBoardGeometry({
    tabId: "my-team",
    summarySelector: ".scouting-my-team-summary",
    layoutSelector: ".scouting-my-team-layout",
    formationSelector: "[data-scouting-my-team-formation]",
  });
  await expectDesktopBoardGeometry({
    tabId: "shadow-xi",
    summarySelector: ".scouting-shadow-summary",
    layoutSelector: ".scouting-shadow-layout:not(.scouting-my-team-layout)",
    formationSelector: "[data-scouting-formation]",
  });
  expect(boot.pageErrors).toEqual([]);
});

test("Scouting Shadow XI opens a position search from the entire vacant role", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1418, height: 756 });
  await seedScoutingAccess(page, { activeTab: "shadow-xi", databaseFilters: { position: "CF" } });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await openWorkspace(page, "scouting");

  const pitch = page.locator(".scouting-shadow-tactical-board .scouting-shadow-pitch");
  await expect(pitch.getByRole("button", { name: /find targets for/i })).toHaveCount(11);
  await expect(pitch.getByText("Find target", { exact: true })).toHaveCount(0);
  await expect(page.locator(".scouting-shadow-summary-stats")).toContainText("0 / 11");
  await page.screenshot({ path: testInfo.outputPath("shadow-xi-vacant.png") });
  await expect(pitch).toBeInViewport({ ratio: 0.99 });
  const findGoalkeeper = pitch.getByRole("button", { name: "Find targets for GK", exact: true });
  await findGoalkeeper.focus();
  await findGoalkeeper.press("Enter");
  await expect(page.locator(".scouting-tab.is-active")).toHaveText("Database");
  await loadScoutingDatabase(page);
  await expect(page.getByRole("button", { name: "Remove Position filter: GK" })).toBeVisible();
  await expect(page.locator('[data-scouting-filter="position"]')).toHaveValue("GK");
  expect(boot.pageErrors).toEqual([]);
});

test("Scouting mobile squad boards stack without visual overflow", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await seedScoutingAccess(page, { activeTab: "my-team" });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await openWorkspace(page, "scouting");

  const navigationGeometry = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[data-workspace-view="scouting"].is-active .scouting-tab'));
    const tablist = document.querySelector('[data-workspace-view="scouting"].is-active .scouting-tabs');
    const activeContent = document.querySelector('[data-workspace-view="scouting"].is-active [data-scouting-active-content]');
    const tablistRect = tablist?.getBoundingClientRect();
    const contentRect = activeContent?.getBoundingClientRect();
    const rects = tabs.map((tab) => tab.getBoundingClientRect());
    return {
      count: tabs.length,
      rows: new Set(rects.map((rect) => Math.round(rect.top))).size,
      clipped: rects.filter((rect) => !tablistRect || rect.left < tablistRect.left - 1 || rect.right > tablistRect.right + 1).length,
      hidden: rects.filter((rect) => rect.width <= 0 || rect.height <= 0).length,
      overlapsContent: Boolean(tablistRect && contentRect && tablistRect.bottom > contentRect.top + 1),
    };
  });
  expect(navigationGeometry).toEqual({ count: 6, rows: 1, clipped: 0, hidden: 0, overlapsContent: false });

  const expectMobileBoardGeometry = async ({ tabId, pitchSelector, sideSelector }) => {
    const tab = page.locator(`.scouting-tab[data-scouting-tab="${tabId}"]`).first();
    await expect(tab).toBeVisible({ timeout: 15_000 });
    await tab.click();
    await expect(tab).toHaveClass(/is-active/);
    await expect(page.locator(pitchSelector).first()).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath(`${tabId}-mobile.png`) });

    const geometry = await page.evaluate(
      ({ pitchQuery, sideQuery }) => {
        const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const pitch = document.querySelector(pitchQuery);
        const side = document.querySelector(sideQuery);
        const slots = Array.from(pitch?.querySelectorAll(".scouting-shadow-slot") || []);
        const slotRects = slots.map((slot) => slot.getBoundingClientRect());
        const cardRects = slots.map((slot) => slot.querySelector(".scouting-my-team-slot-card")?.getBoundingClientRect());
        const collisions = [];
        for (let index = 0; index < slotRects.length; index += 1) {
          for (let candidate = index + 1; candidate < slotRects.length; candidate += 1) {
            if (overlaps(slotRects[index], slotRects[candidate])) collisions.push([index, candidate]);
          }
        }
        const pitchRect = pitch?.getBoundingClientRect();
        const sideRect = side?.getBoundingClientRect();
        return {
          documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          pitchSideOverlap: pitchRect && sideRect ? overlaps(pitchRect, sideRect) : true,
          slots: slots.length,
          columns: new Set(slotRects.map((rect) => Math.round(rect.left))).size,
          positions: slots.map((slot) => getComputedStyle(slot).position),
          collisions,
          clippedCards: slotRects.filter((rect, index) => cardRects[index] && rect.height + 1 < cardRects[index].height).length,
          minLeft: slotRects.length ? Math.min(...slotRects.map((rect) => rect.left)) : -1,
          maxRight: slotRects.length ? Math.max(...slotRects.map((rect) => rect.right)) : innerWidth + 1,
          viewportWidth: innerWidth,
        };
      },
      { pitchQuery: pitchSelector, sideQuery: sideSelector }
    );

    expect(geometry).toMatchObject({
      documentOverflow: 0,
      pitchSideOverlap: false,
      slots: 11,
      columns: 2,
      collisions: [],
      clippedCards: 0,
    });
    expect(new Set(geometry.positions)).toEqual(new Set(["relative"]));
    expect(geometry.minLeft).toBeGreaterThanOrEqual(0);
    expect(geometry.maxRight).toBeLessThanOrEqual(geometry.viewportWidth);
  };

  await expectMobileBoardGeometry({
    tabId: "my-team",
    pitchSelector: ".scouting-my-team-layout .scouting-my-team-pitch",
    sideSelector: ".scouting-my-team-side",
  });
  await expectMobileBoardGeometry({
    tabId: "shadow-xi",
    pitchSelector: ".scouting-shadow-layout:not(.scouting-my-team-layout) .scouting-shadow-pitch",
    sideSelector: ".scouting-shadow-layout:not(.scouting-my-team-layout) .scouting-shadow-side",
  });
});

test("Scouting mobile database, Lists creation, and profile remain unobstructed", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await seedScoutingAccess(page, { activeTab: "database" });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await openWorkspace(page, "scouting");

  await page.locator('.scouting-tab[data-scouting-tab="database"]').click();
  const firstPlayer = await loadScoutingDatabase(page);
  const playerCard = firstPlayer.locator("xpath=ancestor::article[contains(@class, 'scouting-record-card')]");
  await expect(playerCard).toHaveClass(/is-discovery-row/);
  await expect(playerCard.locator(".scouting-record-mobile-context")).toBeVisible();
  await expect(playerCard.locator(".scouting-record-position")).toBeVisible();
  await expect(playerCard.locator(".scouting-record-minutes")).toBeVisible();
  await expect(playerCard.locator(".scouting-record-mini-radar-popover")).toHaveCount(0);
  for (const filter of ["league", "team", "position", "season"]) {
    await expect(page.locator(`[data-scouting-filter="${filter}"]`)).toBeVisible();
  }
  await page.screenshot({ path: testInfo.outputPath("scouting-database-mobile.png") });

  await page.getByRole("button", { name: "Advanced filters", exact: true }).click();
  await page.locator("[data-toggle-scouting-database-mode]").click();
  await expect(playerCard).not.toHaveClass(/is-discovery-row/);
  const rowGeometry = await playerCard.evaluate((card) => {
    const role = card.querySelector(".scouting-record-best-role")?.getBoundingClientRect();
    const recommendation = card.querySelector(".scouting-record-card-recommendation")?.getBoundingClientRect();
    const popover = card.querySelector(".scouting-record-mini-radar-popover");
    return {
      roleRight: role?.right || 0,
      recommendationLeft: recommendation?.left || 0,
      popoverPointerEvents: popover ? getComputedStyle(popover).pointerEvents : "missing",
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(rowGeometry.documentOverflow).toBe(0);
  expect(rowGeometry.roleRight).toBeLessThanOrEqual(rowGeometry.recommendationLeft + 1);
  expect(rowGeometry.popoverPointerEvents).toBe("none");

  await firstPlayer.click();
  const profile = page.locator("[data-scouting-profile-modal]:visible");
  await expect(profile).toBeVisible();
  await expect(profile).toHaveAttribute("role", "dialog");
  await expect(profile).toHaveAttribute("aria-modal", "true");
  await expect(profile.getByRole("tab")).toHaveCount(7);
  await expect(profile.getByRole("tab", { selected: true })).toHaveCount(1);
  await expect(profile.locator('[role="tabpanel"]')).toHaveCount(1);
  await profile.getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(profile.getByRole("tab", { name: "Performance" })).toHaveAttribute("aria-selected", "true");
  await expect(profile.locator('[role="tabpanel"]')).toHaveAttribute("data-scouting-profile-active-panel", "performance");
  const profileGeometry = await profile.evaluate((modal) => {
    const tablist = modal.querySelector(".scouting-profile-tabs");
    const tablistRect = tablist?.getBoundingClientRect();
    const tabs = Array.from(tablist?.querySelectorAll("button") || []);
    const rects = tabs.map((tab) => tab.getBoundingClientRect());
    return {
      count: tabs.length,
      rows: new Set(rects.map((rect) => Math.round(rect.top))).size,
      clipped: rects.filter((rect) => !tablistRect || rect.left < tablistRect.left - 1 || rect.right > tablistRect.right + 1).length,
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(profileGeometry).toEqual({ count: 7, rows: 2, clipped: 0, documentOverflow: 0 });

  await page.locator(".scouting-profile-close").click();
  await page.locator('.scouting-tab[data-scouting-tab="lists"]').click();
  const createList = page.getByText("New list", { exact: true });
  await expect(page.getByLabel("List name", { exact: true })).toBeHidden();
  await createList.click();
  await expect(page.getByLabel("List name", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Create list", exact: true })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("Escape returns to the original player after the full Scouting profile replaces its preview", async ({ page }) => {
  await seedScoutingAccess(page, { activeTab: "database" });
  const boot = await bootApp(page);
  await openWorkspace(page, "scouting");
  const player = await loadScoutingDatabase(page);
  await player.press("Enter");
  const profile = page.locator("[data-scouting-profile-modal]");
  await expect(profile).toBeVisible();
  await expect(profile).not.toHaveAttribute("aria-busy", "true");
  await expect(profile).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(profile).toBeHidden();
  await expect(player).toBeFocused();
  expect(boot.pageErrors).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`Scouting profile keyboard focus survives deferred rendering at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await seedScoutingAccess(page, { activeTab: "database" });
    const boot = await bootApp(page);
    await openWorkspace(page, "scouting");
    const firstPlayer = await loadScoutingDatabase(page);
    const now = new Date();
    // Pause in the future of the installed clock, even under CI scheduling delays.
    await page.clock.install({ time: new Date(now.getTime() - 60_000) });
    await page.clock.pauseAt(now);
    await firstPlayer.click();

    const profile = page.locator("[data-scouting-profile-modal]:visible");
    const overview = profile.getByRole("tab", { name: "Overview", exact: true });
    await overview.focus();
    await expect(overview).toBeFocused();
    await page.clock.runFor(40);
    await expect(overview).toBeFocused();
    // Complete the lightweight overview's deferred replacement with a tab focused.
    await page.clock.runFor(700);
    await expect(overview).toBeFocused();
    await page.keyboard.press("ArrowRight");
    const performance = profile.getByRole("tab", { name: "Performance", exact: true });
    await expect(performance).toHaveAttribute("aria-selected", "true");
    await expect(performance).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(overview).toHaveAttribute("aria-selected", "true");
    await expect(overview).toBeFocused();
    expect(boot.pageErrors).toEqual([]);
  });
}

test("Scouting role model stays inside desktop and mobile viewports", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedScoutingAccess(page);
  await prepareScoutingDatabase(page);
  await page.locator('.scouting-tab[data-scouting-tab="reports"]').click();
  await page.getByRole("button", { name: "Manage role models" }).click();

  const modal = page.locator(".scouting-role-model-modal:visible");
  await expect(modal).toBeVisible();
  const desktopGeometry = await modal.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const sidebar = document.querySelector(".platform-sidebar")?.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      sidebarRight: sidebar?.right || 0,
      viewportWidth: window.innerWidth,
      overflow: node.scrollWidth - node.clientWidth,
    };
  });
  expect(desktopGeometry.left).toBeGreaterThanOrEqual(desktopGeometry.sidebarRight);
  expect(desktopGeometry.right).toBeLessThanOrEqual(desktopGeometry.viewportWidth);
  expect(desktopGeometry.overflow).toBe(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const mobileGeometry = await modal.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: window.innerWidth,
      modalOverflow: node.scrollWidth - node.clientWidth,
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(mobileGeometry.left).toBeGreaterThanOrEqual(0);
  expect(mobileGeometry.right).toBeLessThanOrEqual(mobileGeometry.viewportWidth);
  expect(mobileGeometry.modalOverflow).toBe(0);
  expect(mobileGeometry.documentOverflow).toBe(0);
});

test("Scouting dark profile keeps analysis surfaces readable", async ({ page }) => {
  await enableSelectablePlatformTheme(page);
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    window.localStorage.setItem("football-platform-theme-mode-v1", "dark");
  });
  await seedScoutingAccess(page, { activeTab: "database" });
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await expect(page.locator("body")).toHaveClass(/is-dark-mode/);
  await openWorkspace(page, "scouting");

  await page.locator('.scouting-tab[data-scouting-tab="database"]').click();
  const firstPlayer = await loadScoutingDatabase(page);
  await firstPlayer.click();
  const profile = page.locator("[data-scouting-profile-modal]:visible");
  await expect(profile).toBeVisible();

  const surfaces = await profile.evaluate((modal) => {
    const luminance = (value) => {
      const channels = (String(value).match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      if (channels.length !== 3) return 1;
      const linear = channels.map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    return [".scouting-radar-head", ".scouting-profile-spider-context"].map((selector) => {
      const element = modal.querySelector(selector);
      const style = element ? getComputedStyle(element) : null;
      return {
        selector,
        backgroundLuminance: luminance(style?.backgroundColor),
        textLuminance: luminance(style?.color),
      };
    });
  });

  for (const surface of surfaces) {
    expect(surface.backgroundLuminance, `${surface.selector} leaked a light surface`).toBeLessThan(0.2);
    expect(surface.textLuminance, `${surface.selector} text is too dark`).toBeGreaterThan(0.35);
  }
});
