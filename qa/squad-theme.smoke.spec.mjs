import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const injured = "qa-squad-theme-injured";
const available = "qa-squad-theme-available";
const managedGuest = "qa-squad-theme-managed-guest";
const internationalDuty = "qa-squad-theme-international-duty";
const cssRgb = (channels) => `${"rgb"}(${channels.join(", ")})`;

function colorRatio(fg, bg) {
  const luminance = (value) => {
    const channels = value?.match(/[\d.]+/g);
    if (!channels || channels.length < 3) return NaN;
    const scale = value.startsWith("color(srgb ") ? 1 : 255;
    return channels.slice(0, 3).map((v) => Number(v) / scale)
      .map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  };
  const values = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  if (!values.every(Number.isFinite)) return 0;
  return (values[0] + .05) / (values[1] + .05);
}

async function expectContrast(locator, surfaceSelector = null, pseudo = null) {
  await expect.poll(async () => {
    const [fg, bg] = await locator.evaluate((node, { surfaceSelector, pseudo }) => {
      const surface = surfaceSelector ? node.closest(surfaceSelector) : node;
      return node.isConnected && surface
        ? [getComputedStyle(node, pseudo).color, getComputedStyle(surface).backgroundColor]
        : [];
    }, { surfaceSelector, pseudo });
    return colorRatio(fg, bg);
  }, { message: "Expected 4.5:1 contrast in the rendered Squad view" }).toBeGreaterThanOrEqual(4.5);
}

async function openSquad(page, mode, width) {
  await page.setViewportSize({ width, height: 850 });
  await page.emulateMedia({ colorScheme: mode });
  await page.clock.setFixedTime(new Date("2026-09-15T16:00:00Z"));
  await page.addInitScript(({ injured, available, managedGuest, internationalDuty }) => {
    const players = [
      { id: injured, name: "Contrast QA Injured", primaryRole: "CB", secondaryRoles: ["LB", "6"] },
      { id: available, name: "Contrast QA Available", primaryRole: "CB" },
      { id: managedGuest, name: "Status QA Managed", primaryRole: "CB", status: "managed", rosterType: "guest", countsInSquad: false },
      { id: internationalDuty, name: "Status QA International", primaryRole: "CB", status: "national-team" },
    ].map((entry, rosterOrder) => ({
      position: "Defender", rosterType: "squad", countsInSquad: true,
      rosterOrder: rosterOrder + 1, status: "available", ...entry,
    }));
    localStorage.setItem("football-platform-theme-mode-v1", "auto");
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "qa-squad-theme", selectedPlayerId: injured,
      players, removedPlayerIds: [],
    }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      players,
      records: [{
        id: "qa-squad-theme-earlier-training", playerId: injured, date: "2026-09-10",
        activityType: "training", status: "available", participation: 100, actualParticipation: 100,
      }, {
        id: "qa-squad-theme-training", playerId: injured, date: "2026-09-14",
        activityType: "training", status: "unavailable", participation: 0, actualParticipation: 0,
      }, {
        id: "qa-squad-theme-guest-training", playerId: managedGuest, date: "2026-09-14",
        activityType: "training", status: "modified", participation: 75, actualParticipation: 75,
      }],
      selectedDate: "2026-09-15",
      injuryPlans: [{
        id: "qa-squad-theme-plan", playerId: injured, startDate: "2026-09-15", endDate: "2026-09-30",
        duration: 16, durationUnit: "days", status: "unavailable", participation: 0,
        rtpPhase: "medical-restriction", injuryType: "QA plan", createdAt: "2026-09-01T08:00:00Z",
      }, {
        id: "qa-squad-theme-expired-plan", playerId: available, startDate: "2026-08-20", endDate: "2026-09-01",
        duration: 13, durationUnit: "days", status: "unavailable", participation: 0,
        rtpPhase: "medical-restriction", injuryType: "Expired QA plan", createdAt: "2026-08-20T08:00:00Z",
      }],
    }));
  }, { injured, available, managedGuest, internationalDuty });
  await page.goto("/?workspace=player-profiles", { waitUntil: "domcontentloaded" });
  const view = page.locator(".platform-player-profiles-view.is-active");
  const search = view.getByRole("searchbox", { name: "Search squad" });
  await expect(view.locator(`[data-player-profile-select="${injured}"]`)).toBeVisible({ timeout: 45_000 });
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
  return { view, search };
}

test("Squad shows Player Development status and opens the matching player's Clip Bank", async ({ page }) => {
  const playerName = "Contrast QA Injured";
  const profile = { player_id: injured, player_name: playerName, status: "active" };
  const focus = { id: "qa-current-focus", player_id: injured, title: "Receive under pressure", status: "Active" };
  const dashboard = [
    { profile, focus, overallStatus: "New Clips To Review", newClipCount: 1 },
    {
      profile: { player_id: available, player_name: "Contrast QA Available", status: "active" },
      focus: { ...focus, player_id: available },
      overallStatus: "Needs Evidence",
    },
  ];
  await page.route("**/api/idp?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("action") === "dashboard") return route.fulfill({ json: { players: dashboard } });
    if (query.get("action") === "player" && query.get("playerId") === injured) {
      return route.fulfill({ json: {
        profile, focuses: [focus],
        clipBank: [{ id: "qa-status-clip", playerId: injured, videoTitle: "Squad status training clip", status: "New" }],
      } });
    }
    return route.fulfill({ json: {} });
  });

  const { view, search } = await openSquad(page, "light", 1418);
  const cell = (id) => view.locator(`[data-player-profile-select="${id}"] .squad-table-idp`);
  await expect(cell(available)).toHaveText("Needs Observation");
  await search.fill(playerName);
  await expect(cell(available)).toHaveCount(0);
  const shortcut = cell(injured).getByRole("link", { name: `Clips to Review for ${playerName}. Open Clip Bank.` });
  await expect(shortcut).toBeVisible();
  await expect(shortcut).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await view.locator(`[data-player-profile-select="${injured}"]`).press("Tab");
  await expect(shortcut).toBeFocused();
  await expect(shortcut).toHaveCSS("outline-style", "solid");
  await shortcut.press("Enter");

  const idpView = page.locator('[data-workspace-view="idp"].is-active');
  await expect(idpView.getByRole("heading", { name: playerName, exact: true })).toBeVisible();
  const clipBank = idpView.getByRole("button", { name: "Clip Bank", exact: true });
  await expect(clipBank).toHaveAttribute("aria-pressed", "true");
  await expect(clipBank).toBeFocused();
  await expect(idpView.locator(".idp-clip-bank-row").filter({ hasText: "Squad status training clip" })).toBeVisible();
});

test("Squad IDP attention links open the matching player's form without saving", async ({ page }) => {
  const targets = [
    { id: injured, name: "Contrast QA Injured", status: "Needs Evidence", label: "Needs Observation", form: "Add observation" },
    { id: available, name: "Contrast QA Available", status: "Review Due", label: "Review Due", form: "Complete review" },
    { id: internationalDuty, name: "Status QA International", status: "No Active Focus", label: "No Active Focus", form: "Add development focus" },
  ];
  const guest = { id: managedGuest, name: "Status QA Managed", status: "On Track" };
  const fixtures = new Map([...targets, guest].map(({ id, name, status }) => {
    const profile = { player_id: id, player_name: name, status: "active" };
    const archived = status === "No Active Focus";
    const focus = { id: `focus-${id}`, player_id: id, title: `Focus for ${name}`, status: archived ? "Archived" : "Active" };
    return [id, { dashboard: { profile, focus: archived ? null : focus, overallStatus: status }, detail: { profile, focuses: [focus] } }];
  }));
  const writes = [];
  await page.route("**/api/idp**", (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      writes.push(request.method());
      return route.fulfill({ status: 400, json: {} });
    }
    const params = new URL(request.url()).searchParams;
    if (params.get("action") === "dashboard") {
      return route.fulfill({ json: { players: Array.from(fixtures.values(), (fixture) => fixture.dashboard) } });
    }
    const fixture = params.get("action") === "player" ? fixtures.get(params.get("playerId")) : null;
    return route.fulfill({ json: fixture?.detail || {} });
  });

  const { view } = await openSquad(page, "light", 1418);
  const idp = page.locator('[data-workspace-view="idp"].is-active');
  const cell = (id) => view.locator(`[data-player-profile-select="${id}"] .squad-table-idp`);
  await view.getByRole("button", { name: "Show 1", exact: true }).click();
  await expect(cell(guest.id)).toHaveText("On Track");
  await expect(cell(guest.id).getByRole("link")).toHaveCount(0);
  await expect(cell(guest.id).getByText("On Track", { exact: true })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  for (const [index, { id, name, label, form }] of targets.entries()) {
    if (index) await page.goto("/?workspace=player-profiles");
    const shortcut = cell(id).getByRole("link", { name: `${label} for ${name}. Open Player Development.` });
    await shortcut.click();
    const dialog = idp.getByRole("dialog", { name: form, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(name, { exact: true })).toBeVisible();
    if (form === "Add development focus") await expect(dialog.locator('input[name="title"]')).toHaveValue("");
    else await expect(dialog.locator(".idp-form-focus-title")).toContainText(`Focus for ${name}`);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(idp.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(idp.getByRole("button", { name: "Player Profile", exact: true })).toBeFocused();
  }

  const formerReview = fixtures.get(available);
  formerReview.dashboard.overallStatus = "On Track";
  await page.goto(`/?workspace=idp&idpPlayer=${available}&idpAttention=Review+Due`);
  await expect(idp.getByRole("heading", { name: formerReview.detail.profile.player_name, exact: true })).toBeVisible();
  await expect(idp.getByRole("button", { name: "Player Profile", exact: true })).toBeFocused();
  await expect(idp.getByRole("dialog")).toHaveCount(0);

  await page.route("**/__idp-attention-viewer?*", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><main id="idpWorkspace"></main>',
  }));
  await page.goto(`/__idp-attention-viewer?workspace=idp&idpPlayer=${injured}&idpAttention=Needs+Evidence`);
  await page.evaluate(async () => {
    const { render } = await import("/src/modules/idp/index.mjs");
    render({ ui: { idpWorkspace: document.getElementById("idpWorkspace") }, win: window, canEdit: () => false });
  });
  await expect(page.getByRole("button", { name: "Player Profile", exact: true })).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Squad keeps IDP shortcuts hidden when Player Development access is refused", async ({ page }) => {
  await page.route("**/api/idp?action=dashboard", (route) => route.fulfill({
    status: 403,
    json: { reason: "Access denied." },
  }));
  const denied = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/idp" && response.status() === 403);
  const { view } = await openSquad(page, "light", 390);
  await denied;
  const row = view.locator(`[data-player-profile-select="${injured}"]`);
  await expect(row.locator('[data-squad-idp-status=""]')).toBeVisible();
  await expect(view.locator("[data-squad-idp-link]")).toHaveCount(0);
});

test("Squad uses one availability column for the selected dates on desktop and mobile", async ({ page }) => {
  const { view } = await openSquad(page, "light", 1418);
  const squad = view.locator('[data-squad-roster-section="squad"]');
  const headers = squad.getByRole("columnheader");
  const playerRow = (id) => view.locator(`[data-player-profile-select="${id}"]`);
  const playerAvailability = (id) => playerRow(id).locator(".squad-table-availability .squad-availability-cell");
  const recorded = playerAvailability(injured);
  const missing = playerAvailability(available);
  const guest = playerAvailability(managedGuest);
  const periodControl = view.locator("[data-squad-availability-trigger]");
  const periodHeading = periodControl.getByText("Availability", { exact: true });
  const periodLabel = periodControl.locator("[data-squad-availability-summary]");
  const periodPopover = view.locator("[data-squad-availability-popover]");
  const periodForm = periodPopover.locator("[data-squad-availability-form]");
  const startDate = periodForm.locator('[name="startDate"]');
  const endDate = periodForm.locator('[name="endDate"]');
  const apply = periodForm.getByRole("button", { name: "Apply", exact: true });

  const availabilityHeader = squad.getByRole("columnheader", { name: "Availability", exact: true });
  await expect(headers).toHaveCount(6);
  await expect(availabilityHeader.locator("[data-squad-availability-trigger]")).toBeVisible();
  await expect(view.locator(".squad-command-tools [data-squad-availability-trigger]")).toHaveCount(0);
  await expect(squad.locator("[data-squad-availability-form]")).toHaveCount(0);
  await expect(periodLabel).toHaveText("Season");
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");
  await view.getByRole("button", { name: "Show 1", exact: true }).click();
  await expect(periodControl).toHaveCount(1);
  const rowOffset = () => page.evaluate(() => {
    const section = document.querySelector('[data-squad-roster-section="squad"]');
    const row = section?.querySelector(".squad-player-row");
    return row ? row.getBoundingClientRect().top - section.getBoundingClientRect().top : null;
  });
  const closedRowOffset = await rowOffset();

  await periodHeading.click();
  await expect(periodPopover).toBeVisible();
  await expect.poll(rowOffset).toBeCloseTo(closedRowOffset, 0);
  await page.keyboard.press("Escape");
  await expect(periodPopover).toBeHidden();
  await expect(periodControl).toBeFocused();

  await periodControl.press("Enter");
  await startDate.fill("2026-09-15");
  await endDate.fill("2026-09-14");
  await apply.click();
  await expect(periodForm.getByRole("alert")).toContainText("with the start on or before the end");
  await expect(periodPopover).toBeVisible();
  await expect(periodLabel).toHaveText("Season");

  await startDate.fill("2025-09-10");
  await apply.click();
  await expect(periodPopover).toBeHidden();
  await expect(periodControl).toBeFocused();
  await expect(periodLabel).toHaveText(/10 Sept? 2025 – 14 Sept? 2026/);
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");
  await expect(guest).toHaveAttribute("title", "75% - 1 training");

  await expect(periodControl).toHaveAttribute("title", /10 Sept? 2025 – 14 Sept? 2026/);
  for (const [width, maxFraction] of [[1418, .20], [1180, .22]]) {
    await page.setViewportSize({ width, height: 754 });
    const desktopGeometry = await recorded.evaluate((metric) => {
      const table = metric.closest("table");
      const header = table.querySelector(".squad-availability-heading-cell");
      const column = header.getBoundingClientRect();
      const control = header.querySelector("[data-squad-availability-trigger]");
      const button = control.getBoundingClientRect();
      const heading = control.querySelector(".squad-availability-heading-label").getBoundingClientRect();
      const period = control.querySelector("[data-squad-availability-summary]");
      const track = metric.querySelector(".squad-availability-track").getBoundingClientRect();
      return {
        fraction: column.width / table.getBoundingClientRect().width,
        buttonFillsColumn: Math.abs(button.width - column.width) <= 2,
        periodFits: heading.bottom <= period.getBoundingClientRect().top && period.scrollWidth <= period.clientWidth + 1,
        trackRightGap: column.right - track.right,
      };
    });
    expect(desktopGeometry.fraction).toBeLessThanOrEqual(maxFraction);
    expect(desktopGeometry.buttonFillsColumn).toBe(true);
    expect(desktopGeometry.periodFits).toBe(true);
    expect(desktopGeometry.trackRightGap).toBeGreaterThanOrEqual(0);
    expect(desktopGeometry.trackRightGap).toBeLessThanOrEqual(16);
  }

  await page.setViewportSize({ width: 320, height: 850 });
  await expect(periodControl).toBeVisible();
  const mobileControl = await periodControl.boundingBox();
  const mobileTable = await squad.locator(".squad-table").boundingBox();
  expect(mobileControl.height).toBeGreaterThanOrEqual(44);
  expect(mobileControl.width).toBeGreaterThanOrEqual(mobileTable.width - 4);
  await expect(playerRow(injured).locator("td.squad-table-availability")).toHaveAttribute("data-label", "Availability");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const mobileClosedRowOffset = await rowOffset();
  await periodControl.click();
  await expect(periodPopover).toBeVisible();
  await expect.poll(rowOffset).toBeCloseTo(mobileClosedRowOffset, 0);
  const mobilePopover = await periodPopover.boundingBox();
  expect(mobilePopover.x).toBeGreaterThanOrEqual(0);
  expect(mobilePopover.x + mobilePopover.width).toBeLessThanOrEqual(321);
  await expect(startDate).toHaveValue("2025-09-10");
  await expect(endDate).toHaveValue("2026-09-14");
  await startDate.fill("2026-09-14");
  await apply.click();
  await expect(periodLabel).toHaveText(/14 Sept? 2026/);
  await expect(recorded).toHaveAttribute("title", "0% - 1 training");
  await expect(recorded.locator("small")).toHaveText("1 training");
  await expect(missing.locator("small")).toHaveText("No training data");
  await expect(missing.locator("strong")).toHaveText("-");
  await expect(missing.locator(".squad-availability-track")).toHaveCount(0);
  await expect(recorded.locator(".squad-availability-track")).toBeVisible();
  await expect(guest).toHaveAttribute("title", "75% - 1 training");
  await expect(playerRow(injured).locator(".squad-return-date")).toContainText("Expected back");

  await periodControl.click();
  await periodForm.locator("[data-squad-availability-recent]").click();
  await expect(periodPopover).toBeHidden();
  await expect(periodLabel).toHaveText(/2 Sept? – 15 Sept? 2026/);
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");

  await periodControl.click();
  await periodForm.locator("[data-squad-availability-reset]").click();
  await expect(periodPopover).toBeHidden();
  await expect(periodLabel).toHaveText("Season");
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");
});

test("Squad status filters use the displayed restriction and expected return date across both sections", async ({ page }) => {
  const { view, search } = await openSquad(page, "light", 390);
  const row = (id) => view.locator(`[data-player-profile-select="${id}"]`);
  const statusFilter = view.getByLabel("Filter by status");
  const roleFilter = view.getByLabel("Filter by role group");
  const rosterFilter = view.getByLabel("Filter by roster type");
  await expect(statusFilter).toHaveValue("all");
  await view.getByRole("button", { name: "Show 1", exact: true }).click();
  await expect(row(managedGuest)).toBeVisible();
  await expect(row(internationalDuty)).toBeVisible();

  await statusFilter.focus();
  await statusFilter.selectOption("limited");
  await expect(statusFilter).toBeFocused();
  await expect(row(injured)).toBeVisible();
  await expect(row(managedGuest)).toContainText("Managed load");
  await expect(row(available)).toHaveCount(0);
  await expect(row(internationalDuty)).toHaveCount(0);

  await statusFilter.selectOption("return-date");
  await expect(row(injured).locator(".squad-return-date")).toContainText("Expected back");
  await expect(row(managedGuest)).toHaveCount(0);
  await expect(row(available)).toHaveCount(0);
  await roleFilter.selectOption("forward");
  await expect(view.getByText("No players found. Adjust the search or filters.")).toBeVisible();
  await expect(statusFilter).toHaveValue("return-date");
  await roleFilter.selectOption("all");
  await expect(row(injured)).toBeVisible();

  await statusFilter.selectOption("limited");
  await search.fill("Status QA Managed");
  await expect(row(managedGuest)).toBeVisible();
  await expect(row(injured)).toHaveCount(0);
  await rosterFilter.selectOption("squad");
  await expect(row(managedGuest)).toHaveCount(0);
  await rosterFilter.selectOption("all");
  await expect(row(managedGuest)).toBeVisible();

  await search.clear();
  await statusFilter.selectOption("all");
  await expect(row(available)).toBeVisible();
  await expect(row(internationalDuty)).toBeVisible();
});

for (const width of [1440, 1024, 390, 320]) {
  for (const mode of ["light", "dark"]) {
    test(`Squad theme keeps controls readable and return dates contained at ${width}px in ${mode}`, async ({ page }, testInfo) => {
      test.setTimeout(90_000);
      const dark = mode === "dark";
      const mobile = width <= 820;
      const { view, search } = await openSquad(page, mode, width);
      const heading = view.locator(".squad-command-title h1");
      const topline = view.locator(".squad-command-bar");
      const add = view.getByRole("button", { name: "Add player", exact: true });
      const panel = cssRgb(dark ? [36, 39, 45] : [255, 255, 255]);
      const focus = cssRgb(dark ? [120, 181, 255] : [0, 102, 204]);
      await expect(topline).toHaveCSS("background-color", panel);
      await expectContrast(heading, ".squad-command-bar");
      await expectContrast(search, null, "::placeholder");
      const searchIcon = view.locator(".squad-search-icon");
      await expect(searchIcon).toBeVisible();
      await expect(searchIcon).toHaveAttribute("aria-hidden", "true");
      await expect.poll(async () => {
        const sample = await searchIcon.evaluate((icon) => {
          const input = icon.parentElement?.querySelector("input");
          if (!icon.isConnected || !input) return null;
          const inputStyle = getComputedStyle(input);
          const textStart = input.getBoundingClientRect().left + parseFloat(inputStyle.paddingLeft);
          return {
            foreground: getComputedStyle(icon).color,
            background: inputStyle.backgroundColor,
            clearsText: icon.getBoundingClientRect().right < textStart,
          };
        });
        return sample && {
          hasContrast: colorRatio(sample.foreground, sample.background) >= 3,
          clearsText: sample.clearsText,
        };
      }).toEqual({ hasContrast: true, clearsText: true });
      await expectContrast(add);
      if (!mobile) {
        // Availability hydration can replace the roster between locating headers and reading their styles.
        await expect(async () => {
          const headerColors = await view.locator('[data-squad-roster-section="squad"] .squad-table th:visible').evaluateAll((headers) => headers.map((header) => {
            const { color, backgroundColor } = getComputedStyle(header);
            return [color, backgroundColor];
          }));
          expect(headerColors).toHaveLength(6);
          expect(Math.min(...headerColors.map(([fg, bg]) => colorRatio(fg, bg)))).toBeGreaterThanOrEqual(4.5);
        }).toPass({ timeout: 10_000 });
      }
      const day = view.locator(`[data-player-profile-select="${injured}"]`);
      const badge = day.locator(".squad-return-date");
      const correct = view.locator(`[data-player-profile-select="${available}"] .squad-status-pill`);
      await expect(badge).toContainText("Expected back");
      await expect(day.locator(".squad-status-pill")).toHaveText("Injured");
      await expect(correct).toHaveText("Available");
      await expectContrast(day.locator(".squad-status-pill"), ".squad-player-row");
      await expectContrast(badge, ".squad-player-row");
      const bounds = await badge.evaluate((badge) => {
        const box = badge.getBoundingClientRect();
        const cell = badge.closest("td").getBoundingClientRect();
        const next = badge.closest("tr").querySelector(".squad-table-idp").getBoundingClientRect();
        return { contained: box.left >= cell.left - 1 && box.right <= cell.right + 1,
          idpRight: box.right <= next.left + 1, idpBelow: box.bottom <= next.top + 1 };
      });
      expect(bounds.contained).toBe(true);
      expect(mobile ? bounds.idpBelow : bounds.idpRight).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

      await search.press("Tab");
      const roleFilter = view.getByLabel("Filter by role group");
      await expect(roleFilter).toBeFocused();
      await expect(roleFilter).toHaveCSS("outline-color", focus);
      await expect(roleFilter).toHaveCSS("outline-style", "solid");
      await expect(roleFilter).toHaveCSS("box-shadow", "none");
      await add.hover();
      if (dark) await expect(add).toHaveCSS("box-shadow", "none");
      await search.fill("Contrast QA");
      await expect(view.locator(".squad-table tbody .squad-player-row")).toHaveCount(2);
      await page.screenshot({ path: testInfo.outputPath("roster.png"), animations: "disabled" });

      await day.press("Enter");
      const dialog = view.locator(".squad-profile-modal[role=dialog]");
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS("background-color", panel);
      const activeTab = dialog.locator(".squad-profile-tabs [aria-current=true]");
      await expect(activeTab).toHaveText("Overview");
      await expect(activeTab).toHaveCSS("background-color", cssRgb(dark ? [38, 62, 91] : [234, 244, 255]));
      await expectContrast(activeTab);
      const primaryRole = dialog.getByRole("combobox", { name: "Primary role", exact: true });
      await expect(primaryRole).toHaveCSS("height", await dialog.getByLabel("Position", { exact: true }).evaluate(
        (control) => getComputedStyle(control).height,
      ));
      const selectedRole = dialog.locator(".squad-secondary-role-option > input:checked + .squad-secondary-role-chip").first();
      await expect(selectedRole).toHaveText("LB");
      await expectContrast(selectedRole);
      const roleLegend = dialog.locator(".squad-secondary-role-field > legend");
      await expectContrast(roleLegend, ".squad-editor-section");
      const rolePicker = dialog.locator(".squad-secondary-role-picker");
      for (const group of ["Goalkeeper", "Defenders", "Midfielders", "Forwards"]) {
        await expect(rolePicker.getByText(group, { exact: true })).toBeVisible();
      }
      const roleInputs = rolePicker.locator('input[type="checkbox"][name="secondaryRoles"]');
      expect(await roleInputs.evaluateAll((inputs) => inputs.map((input) => input.value)))
        .toEqual(["GK", "LB", "CB", "RB", "LWB", "RWB", "6", "8", "10", "LW", "RW", "ST"]);
      if (mobile) {
        expect(await rolePicker.evaluate((picker) => picker.scrollWidth - picker.clientWidth)).toBeLessThanOrEqual(1);
      }
      if (dark) await expect(dialog.locator(".squad-profile-modal-close")).toHaveCSS("box-shadow", "none");
      if (width === 1440 || width === 390) {
        await page.screenshot({ path: testInfo.outputPath("profile.png"), animations: "disabled" });
      }
      await dialog.locator(".squad-profile-modal-close").click();
      await expect(dialog).toBeHidden();
    });
  }
}
