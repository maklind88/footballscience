import { expect, test } from "@playwright/test";

const clipsStatus = "New Clips To Review";
const clipsLabel = "Clips to Review";
const clipsShortcutName = "Clips to Review for Test Player. Open Clip Bank.";

for (const [width, expectedColumns, overallStatus] of [
  [1450, 4, "On Track"],
  [1000, 4, clipsStatus],
  [850, 2, "Review Due"],
  [390, 2, clipsStatus],
]) {
  test(`IDP background sync preserves DOM, focus and unaffected sections at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    let revision = "r1";
    let evidence = [];
    let syncReads = 0;
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const coachId = "6daab1ec-ac85-4f47-9307-b34b1fd620ed";
    const profile = { playerId: "p1", playerName: "Test Player", position: "Goalkeeper", role: "GK", ownerId: coachId };
    const dashboardRow = {
      profile,
      focus: { title: "Receive under pressure" },
      overallStatus,
      evidenceCount: 1,
      newClipCount: 2,
    };
    const comparisonRow = {
      ...dashboardRow,
      profile: { ...profile, playerId: "p2", playerName: "Another Player", ownerId: "" },
      overallStatus: overallStatus === "On Track" ? clipsStatus : "On Track",
    };
    await page.route("**/__idp-refresh-test", (route) => route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>',
    }));
    await page.route("**/api/idp?*", (route) => {
      const action = new URL(route.request().url()).searchParams.get("action");
      if (action === "sync") syncReads += 1;
      const clipBank = overallStatus === clipsStatus
        ? [{ id: "pending-clip", playerId: "p1", phase: "In Possession", videoTitle: "Test Player training clip", status: "New" }]
        : [];
      const payload = action === "dashboard" ? { players: [dashboardRow, comparisonRow] }
        : action === "player" ? { profile, evidence, focuses: [], clipBank } : {};
      return route.fulfill({ json: { ...payload, sync: { revision } } });
    });
    await page.goto("/__idp-refresh-test");
    await page.clock.install();
    await page.evaluate(async () => {
      const module = await import("/src/modules/idp/index.mjs");
      const root = document.getElementById("idpWorkspace");
      const context = {
        ui: { idpWorkspace: root }, win: window, canEdit: () => true,
        users: [],
      };
      root.addEventListener("click", module.handleClick);
      root.addEventListener("input", module.handleInput);
      window.idpTest = { module, context, root };
      module.render(context);
    });
    const row = page.locator('[data-idp-player="p1"]');
    const player = row.locator(".idp-overview-player");
    const playerButton = player.getByRole("button", { name: "Test Player", exact: true });
    const status = row.locator(":scope > .idp-overview-status:nth-child(2)");
    const focus = row.locator(".idp-overview-focus");
    const coach = row.locator(":scope > .idp-overview-coach:last-child");
    await expect(row).toBeVisible();
    await expect(coach.locator("strong")).toHaveText("—");
    await expect(row).not.toContainText(coachId);
    await expect(page.locator('[data-idp-player="p2"] .idp-overview-coach strong')).toHaveText("Unassigned");
    await page.evaluate((id) => {
      const { module, context } = window.idpTest;
      context.users = [{ id, name: "Test Coach", role: "coach" }];
      module.render(context);
    }, coachId);
    expect(await row.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(" ").length)).toBe(expectedColumns);
    await expect(page.locator(".idp-overview-row.is-header > span")).toHaveText([
      "Player", "Status", "Current Focus", "IDP Coach",
    ]);
    await expect(row).not.toContainText("Goalkeeper");
    await expect(player).not.toContainText("Test Coach");
    await expect(player.locator(".idp-status-pill")).toHaveCount(0);
    await expect(coach).toHaveCSS("text-align", "right");
    await expect(coach.locator("strong")).toHaveText("Test Coach");
    await expect(coach.locator("strong")).toBeInViewport({ ratio: 1 });
    const nameBox = await player.getByText("Test Player", { exact: true }).boundingBox();
    const badge = status.locator(".idp-status-pill");
    const comparisonBadge = page.locator('[data-idp-player="p2"] .idp-overview-status .idp-status-pill');
    const statusLabel = overallStatus === clipsStatus ? clipsLabel : overallStatus;
    await expect(badge).toHaveText(statusLabel);
    await expect(comparisonBadge).toHaveText(comparisonRow.overallStatus === clipsStatus ? clipsLabel : comparisonRow.overallStatus);
    await expect(badge).toBeInViewport({ ratio: 1 });
    const badgeBox = await badge.boundingBox();
    const comparisonBadgeBox = await comparisonBadge.boundingBox();
    expect(badgeBox.x).toBeCloseTo((await status.boundingBox()).x);
    expect(badgeBox.x).toBeCloseTo(comparisonBadgeBox.x);
    expect(badgeBox.width).not.toBeCloseTo(comparisonBadgeBox.width);
    const focusBox = await focus.boundingBox();
    const coachBox = await coach.boundingBox();
    const search = page.locator(".idp-toolbar > .idp-search-box");
    const coachFilter = page.locator('.idp-toolbar > [data-idp-filter-shell="owner"]');
    await expect(search).toBeVisible();
    await expect(coachFilter).toBeVisible();
    const searchBox = await search.boundingBox();
    const filterBox = await coachFilter.boundingBox();
    const searchInput = search.getByRole("textbox", { name: "Search by player, focus or coach" });
    const searchIcon = search.locator(".idp-search-icon");
    const filterButton = coachFilter.getByRole("button", { name: "Filter by IDP Coach" });
    await expect(search).toHaveText("");
    await expect(coachFilter).toHaveText("All IDP Coaches");
    const iconBox = await searchIcon.boundingBox();
    const inputBox = await searchInput.boundingBox();
    expect(iconBox.x + iconBox.width).toBeLessThan(inputBox.x);
    expect(badgeBox.x).toBeGreaterThan(nameBox.x + nameBox.width);
    expect(badgeBox.y).toBeLessThan(nameBox.y + nameBox.height);
    expect(nameBox.y).toBeLessThan(badgeBox.y + badgeBox.height);
    if (expectedColumns === 4) {
      const playerBox = await player.boundingBox();
      expect(searchBox.x).toBeCloseTo(playerBox.x);
      expect(searchBox.x + searchBox.width).toBeCloseTo(focusBox.x + focusBox.width);
      expect(filterBox.x).toBeCloseTo(coachBox.x);
      expect(filterBox.width).toBeCloseTo(coachBox.width);
      expect(focusBox.x).toBeGreaterThan(badgeBox.x + badgeBox.width);
      expect(coachBox.x).toBeGreaterThan(focusBox.x + focusBox.width);
      if (width === 1450) {
        expect(badgeBox.x - playerBox.x).toBeLessThan(searchBox.width * .22);
        expect(focusBox.width).toBeGreaterThan(searchBox.width * .6);
      }
      const headingBox = await page.locator(".idp-overview-status-heading").boundingBox();
      expect(headingBox.x).toBeCloseTo(badgeBox.x);
      const coachHeading = page.locator(".idp-overview-coach-heading");
      await expect(coachHeading).toHaveCSS("text-align", "right");
      const coachHeadingBox = await coachHeading.boundingBox();
      expect(coachHeadingBox.x + coachHeadingBox.width).toBeCloseTo(coachBox.x + coachBox.width);
    } else {
      expect(focusBox.y).toBeGreaterThan(badgeBox.y + badgeBox.height);
      expect(coachBox.y).toBeGreaterThan(badgeBox.y + badgeBox.height);
      expect(coachBox.x).toBeGreaterThan(focusBox.x + focusBox.width);
    }
    if (width <= 760) {
      expect(filterBox.y).toBeGreaterThan(searchBox.y + searchBox.height);
      expect(filterBox.width).toBeCloseTo(searchBox.width);
    } else {
      expect(filterBox.y).toBeCloseTo(searchBox.y);
    }
    const restingColor = await row.evaluate((element) => getComputedStyle(element).backgroundColor);
    await coach.hover();
    await expect(row).not.toHaveCSS("background-color", restingColor);
    await filterButton.hover();
    await expect(row).toHaveCSS("background-color", restingColor);
    await filterButton.press("Tab");
    await expect(playerButton).toBeFocused();
    await expect(row).toHaveCSS("outline-style", "solid");
    await expect(playerButton).toHaveCSS("outline-style", "none");
    if (overallStatus === clipsStatus) {
      await page.keyboard.press("Tab");
      await expect(badge).toBeFocused();
      await expect(badge).toHaveCSS("outline-style", "solid");
      await expect(row).toHaveCSS("outline-style", "none");
    }
    await search.click({ position: { x: 4, y: searchBox.height / 2 } });
    await expect(searchInput).toBeFocused();
    await searchInput.fill("No matching player");
    await expect(row).toHaveCount(0);
    await searchInput.fill("");
    await expect(row).toBeVisible();
    await filterButton.click();
    await page.getByRole("option", { name: /Unassigned/ }).click();
    await expect(row).toHaveCount(0);
    await filterButton.click();
    await page.getByRole("option", { name: /All IDP Coaches/ }).click();
    await expect(row).toBeVisible();
    const bankShortcut = row.getByRole("button", { name: clipsShortcutName, exact: true });
    const clipBankTab = page.getByRole("button", { name: "Clip Bank", exact: true });
    const clipSearch = page.getByRole("searchbox", { name: "Search clips" });
    const clip = page.getByRole("button", { name: "Play clip: No sub-phase, Test Player training clip", exact: true });
    if (overallStatus === clipsStatus) {
      if (width === 390) await bankShortcut.press("Enter");
      else await bankShortcut.click();
      await expect(clipBankTab).toHaveAttribute("aria-pressed", "true");
      await expect(clipBankTab).toBeFocused();
      await expect(clip).toBeVisible();
      await clipSearch.fill("No matching clip");
      await page.getByRole("button", { name: "Squad", exact: true }).click();
      await bankShortcut.click();
      await expect(clipSearch).toHaveValue("");
      await expect(clip).toBeVisible();
      await page.getByRole("button", { name: "Squad", exact: true }).click();
    } else {
      await expect(bankShortcut).toHaveCount(0);
    }
    if (width === 1450) await coach.click();
    else if (width === 390) await playerButton.press("Enter");
    else await playerButton.click();
    await expect(page.locator(".idp-profile-menu")).toBeVisible();
    await expect(page.getByRole("button", { name: "Player Profile", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".idp-notice.is-loading")).toHaveCount(0);
    const header = page.locator(".idp-header.is-player-context");
    await expect(header.getByRole("heading", { name: "Test Player" })).toBeVisible();
    const headerStatus = header.locator(".idp-profile-header-status");
    await expect(headerStatus).toHaveText(statusLabel);
    if (overallStatus === clipsStatus) {
      await header.getByRole("button", { name: clipsShortcutName, exact: true }).press("Space");
      await expect(clipBankTab).toHaveAttribute("aria-pressed", "true");
      await expect(clipBankTab).toBeFocused();
      await expect(clip).toBeVisible();
      await page.getByRole("button", { name: "Player Profile", exact: true }).click();
    }
    await expect(header.locator(".idp-profile-header-meta > span").first()).toHaveText("Goalkeeper");
    await expect(header.locator(".idp-profile-header-coach")).toHaveText("IDP Coach Test Coach");
    const assist = header.locator('summary[aria-label="Open Coach Assist"]');
    const actions = header.locator('summary[aria-label="Open quick actions"]');
    const assistPanel = header.getByRole("group", { name: "Coach assistance" });
    const actionsMenu = header.getByRole("menu", { name: "Quick actions" });
    await expect(assist).toBeInViewport({ ratio: 1 });
    await expect(actions).toBeInViewport({ ratio: 1 });
    await assist.click();
    await expect(assistPanel).toBeInViewport({ ratio: 1 });
    await expect(assistPanel.getByText("No focus set", { exact: true })).toBeVisible();
    await expect(assistPanel.getByRole("button")).toHaveCount(1);
    await assistPanel.getByRole("button", { name: "Create focus", exact: true }).click();
    const focusDialog = page.getByRole("dialog", { name: "Create focus", exact: true });
    await expect(focusDialog).toBeVisible();
    await focusDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await assist.click();
    await actions.click();
    await expect(assistPanel).toBeHidden();
    await expect(actionsMenu).toBeInViewport({ ratio: 1 });
    await expect(actionsMenu.getByRole("menuitem", { name: "New Goal" })).toBeVisible();
    await actions.click();
    await expect(actionsMenu).toBeHidden();
    await page.evaluate(() => {
      const test = window.idpTest;
      test.profile = document.querySelector(".idp-player-profile");
      test.menu = document.querySelector(".idp-profile-menu");
      test.focus = document.querySelector(".idp-development-board");
      test.button = test.menu.querySelector("button");
      test.button.focus();
      test.mutations = 0;
      test.observer = new MutationObserver((records) => { test.mutations += records.length; });
      test.observer.observe(test.root, { childList: true, subtree: true });
    });
    for (let tick = 1; tick <= 3; tick += 1) {
      await page.clock.fastForward(30000);
      await expect.poll(() => syncReads).toBe(tick);
      // Drain the response and its render callback before asserting DOM identity.
      await expect.poll(() => page.evaluate(() => window.idpTest.mutations)).toBe(0);
    }
    await page.evaluate(() => window.idpTest.module.render(window.idpTest.context));
    expect(await page.evaluate(() => ({
      mutations: window.idpTest.mutations,
      focused: document.activeElement === window.idpTest.button,
      sameProfile: window.idpTest.profile === document.querySelector(".idp-player-profile"),
    }))).toEqual({ mutations: 0, focused: true, sameProfile: true });

    revision = "r2";
    const nextStatus = overallStatus === "Review Due" ? "On Track" : "Review Due";
    dashboardRow.overallStatus = nextStatus;
    evidence = [{ id: "e1", playerId: "p1", note: "New coach observation", type: "Coach Note" }];
    await page.clock.fastForward(30000);
    await expect(page.locator(".idp-signal-stream-panel")).toContainText("New coach observation");
    await expect(headerStatus).toHaveText(nextStatus);
    expect(await page.evaluate(() => ({
      sameProfile: window.idpTest.profile === document.querySelector(".idp-player-profile"),
      sameMenu: window.idpTest.menu === document.querySelector(".idp-profile-menu"),
      sameFocus: window.idpTest.focus === document.querySelector(".idp-development-board"),
      focused: document.activeElement === window.idpTest.button,
    }))).toEqual({ sameProfile: true, sameMenu: true, sameFocus: true, focused: true });
    await expect(page.locator(".idp-notice.is-loading")).toHaveCount(0);
    await page.getByRole("button", { name: "Squad", exact: true }).click();
    await expect(row.locator(".idp-status-pill")).toHaveText(nextStatus);

    await page.evaluate(() => {
      window.idpTest.mutations = 0;
      window.idpTest.root.hidden = true;
    });
    const readsBeforeHidden = syncReads;
    await page.clock.fastForward(30000);
    expect(syncReads).toBe(readsBeforeHidden);
    expect(errors).toEqual([]);
  });
}
