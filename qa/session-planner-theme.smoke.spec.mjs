import { midnattColor } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const color = (...channels) => (channels.length === 3 ? "rgb" : "rgba") + `(${channels.join(", ")})`;
const date = "2026-12-01";

async function expectReadable(locator, pseudo) {
  await expect(locator).toBeVisible();
  const ratio = await locator.evaluate((element, pseudo) => {
    const parse = (value) => {
      const parts = value.match(/[\d.]+/g).map(Number);
      return value.startsWith("color(srgb ") ? [...parts.slice(0, 3).map((number) => 255 * number), parts[3]] : parts;
    };
    const mix = ([r, g, b, alpha = 1], behind) => [r, g, b].map((x, i) => alpha * x + (1 - alpha) * behind[i]);
    const luminance = (channels) => channels.reduce((total, value, index) => {
      const x = value / 255;
      return total + [0.2126, 0.7152, 0.0722][index] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    }, 0);
    const surfaces = [];
    for (let node = element; node; node = node.parentElement) {
      const fill = parse(getComputedStyle(node).backgroundColor);
      surfaces.unshift(fill);
      if ((fill[3] ?? 1) === 1) break;
    }
    const behind = surfaces.reduce((acc, fill) => mix(fill, acc), [255, 255, 255]);
    const ink = mix(parse(getComputedStyle(element, pseudo).color), behind);
    const [dark, light] = [luminance(ink), luminance(behind)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
  }, pseudo ?? null);
  expect(ratio, `Text contrast for ${locator}`).toBeGreaterThanOrEqual(4.5);
}

const availabilityFills = [
  [0, [254, 226, 226], [146, 39, 39, 0.24]],
  [10, [255, 241, 242], [190, 18, 60, 0.22]],
  [25, [255, 237, 213], [180, 83, 9, 0.2]],
  [50, [254, 249, 195], [161, 98, 7, 0.22]],
  [75, [236, 253, 245], [22, 101, 52, 0.24]],
  [100, [220, 252, 231], [21, 128, 61, 0.24]],
];

async function expectPeriodizationDay(overlay, exerciseTitle) {
  const panel = overlay.getByRole("complementary", { name: "Selected training day" });
  await expect(panel.getByRole("heading", { name: "Tuesday, December 1", exact: true })).toBeVisible();
  await expect(panel.locator("[data-periodization-adjacent], [data-periodization-history], [data-periodization-review]")).toHaveCount(0);
  const focus = panel.locator(".pv-priorities .pv-focus strong");
  await expect(focus).toHaveText("Build Up, Creating Phase");
  await expectReadable(focus);
  await expect(panel.locator(".pv-blocks h3 small")).toHaveText("35 min");
  const order = panel.locator(".pv-order");
  await expect(order.locator("strong")).toHaveText([exerciseTitle, "Small-sided game"]);
  await expect(order.locator("li > small")).toHaveText(["15 min", "20 min"]);
  await expect(order.locator("time")).toHaveCount(0);
  await expect(order.locator("li").first()).toHaveCSS("display", "grid");

  const video = panel.getByText("Breaking the first line and creating options behind it", { exact: true });
  await expect(video).toBeHidden();
  await panel.locator("summary").filter({ hasText: "Preparation" }).click();
  await expect(video).toBeVisible();
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
}

async function expectOverviewHeading(overview, minutes, matchDay = "") {
  const heading = overview.locator(".session-overview-heading");
  const badge = heading.locator(".session-matchday-chip");
  if (matchDay) await expect(badge).toHaveText(matchDay);
  else await expect(badge).toHaveCount(0);

  const time = overview.getByRole("group", { name: "Total training time", exact: true });
  await expect(time).toHaveText(`${minutes} min`);
  await expect(time).toHaveAttribute("title", "Total training time");
  await expect(time.locator('svg[aria-hidden="true"][focusable="false"]')).toBeVisible();
  await expectReadable(time.locator("b"));
  const timeBox = await time.boundingBox();
  const headingBox = await heading.boundingBox();
  expect(timeBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height);
  expect(timeBox.x).toBeCloseTo(headingBox.x, 0);
  if (matchDay) {
    const titleBox = await heading.getByRole("heading", { level: 2 }).boundingBox();
    const badgeBox = await badge.boundingBox();
    expect(titleBox.x).toBeCloseTo(headingBox.x, 0);
    const gap = badgeBox.x - (titleBox.x + titleBox.width);
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(12);
    expect(badgeBox.y + badgeBox.height / 2).toBeCloseTo(titleBox.y + titleBox.height / 2, 0);
    expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(headingBox.x + headingBox.width + 1);
  }
}

async function expectFlatControls(root) {
  const withShadows = await root.evaluate((element) => Array.from(element.querySelectorAll(
    "button, input, textarea, select, summary, [role=dialog], .session-card, .session-detail-card, .session-medical-bucket",
  )).filter((control) => control.getClientRects().length).filter((control) => {
    const style = getComputedStyle(control);
    return style.boxShadow !== "none" || style.textShadow !== "none";
  }).map((control) => control.className || control.tagName));
  expect(withShadows).toEqual([]);
}

async function expectDateHeaderFits(root, expectedDates) {
  await expect.poll(() => root.locator(".session-planner-hero").evaluate((header) => {
    const box = (selector) => header.querySelector(selector).getBoundingClientRect();
    const lockup = box(".session-planner-hero-lockup");
    const controls = box(".session-date-controls");
    const strip = box(".session-date-strip");
    const pills = [...header.querySelectorAll(".session-date-pill")].map((pill) => pill.getBoundingClientRect());
    const visible = pills.filter((pill) => pill.right > strip.left + 1 && pill.left < strip.right - 1);
    const fits = (pill) => pill.left >= strip.left - 1 && pill.right <= strip.right + 1
      && pill.top >= strip.top - 1 && pill.bottom <= strip.bottom + 1;
    return {
      separateLockup: lockup.right < controls.left || lockup.bottom < controls.top,
      visibleDates: visible.length,
      fullyVisibleDates: visible.filter(fits).length,
      selectedFits: fits(box(".session-date-pill.is-active")),
    };
  })).toEqual({ separateLockup: true, visibleDates: expectedDates, fullyVisibleDates: expectedDates, selectedFits: true });
}

async function expectPlayerBoardLayout(page, root, { compact, mode, exerciseTitle, screenshotPath }) {
  const panel = root.locator(".session-player-board-panel");
  const launch = panel.getByRole("button", { name: "Open Player Board", exact: true });
  const openLabel = launch.getByText("Open board", { exact: true });
  const availability = panel.locator(".session-player-board-meta");
  const warning = panel.locator(".session-player-board-warning-row.is-out > strong");
  await expectReadable(openLabel);
  await expectReadable(availability.locator(".session-player-board-available-count"));
  await expectReadable(warning);
  if (compact) {
    const markers = panel.locator(".session-player-board-preview-token");
    await expect(markers.first()).toBeVisible();
    for (const marker of await markers.all()) await expectReadable(marker);
  }
  expect(await panel.evaluate((card) => {
    const box = (selector) => card.querySelector(selector).getBoundingClientRect();
    const title = box(".session-tool-panel-head");
    const award = box("[data-session-open-leaderboard-award]");
    const context = box(".session-player-board-panel-heading .session-player-board-meta");
    const button = box(".session-player-board-launch");
    const pitch = box(".session-player-board-preview");
    const statuses = box(".session-player-board-warnings");
    return {
      titleAboveContext: title.bottom <= context.top + 1,
      awardBesideTitle: title.right <= award.left + 1 && award.top < title.bottom && title.top < award.bottom,
      pitchWithinButton: pitch.left >= button.left && pitch.right <= button.right,
      footerBelowPitch: statuses.top >= button.bottom - 1,
      noHorizontalOverflow: card.scrollWidth <= card.clientWidth + 1,
    };
  })).toEqual({
    titleAboveContext: true,
    awardBesideTitle: true,
    pitchWithinButton: true,
    footerBelowPitch: true,
    noHorizontalOverflow: true,
  });
  const pitchPreview = await panel.locator(".session-player-board-preview").boundingBox();
  const openText = await openLabel.boundingBox();
  expect(openText.y).toBeGreaterThanOrEqual(pitchPreview.y + pitchPreview.height - 1);
  await panel.screenshot({ path: screenshotPath(`${mode}-player-board-preview.png`), animations: "disabled" });
  await openLabel.click();
  const dialog = root.getByRole("dialog", { name: "Player Board", exact: true });
  const close = dialog.getByRole("button", { name: "Close Player Board" });
  const pitch = dialog.locator("[data-session-player-board]");
  const tokens = pitch.locator("[data-session-player-board-token]");
  const header = dialog.locator(".session-library-modal-head");
  const toolbar = dialog.locator(".session-player-board-boardbar");
  const teams = toolbar.getByRole("region", { name: "Teams", exact: true });
  await expect(header.getByRole("region", { name: "Teams", exact: true })).toHaveCount(0);
  const auto = teams.getByRole("button", { name: "Auto Select", exact: true });
  const assistant = teams.getByRole("button", { name: "Assistant", exact: true });
  await expect(teams).toBeInViewport();
  await expect(teams.getByRole("combobox", { name: "Number of teams" })).toBeVisible();
  await expect(teams.getByRole("combobox", { name: "Auto select mode" })).toBeVisible();
  const footer = dialog.locator(".session-player-board-footer-controls");
  const formation = footer.getByRole("region", { name: "Formation", exact: true });
  const formationInput = formation.getByRole("textbox", { name: "Set formation, for example 3-3-1" });
  const place = formation.getByRole("button", { name: "Place", exact: true });
  const prioritize = formation.getByRole("button", { name: "Prioritize", exact: true });
  await expect(formation).toBeInViewport();
  await expect(formationInput).toBeEditable();
  await expect(place).toBeDisabled();
  await expect(prioritize).toBeDisabled();
  const palette = footer.getByRole("region", { name: "Player board colours" });
  const swatches = palette.locator("[data-session-player-board-color]");
  const clear = palette.getByRole("button", { name: "Clear", exact: true });
  await expect(palette).toBeInViewport();
  await expect(clear).toBeDisabled();
  await expect(swatches.first()).toBeDisabled();
  const swatchFills = await swatches.evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor));
  expect(swatchFills.length).toBeGreaterThan(1);
  expect(new Set(swatchFills).size).toBe(swatchFills.length);
  const history = dialog.getByRole("group", { name: "Board history", exact: true });
  const undo = history.getByRole("button", { name: "Undo", exact: true });
  const redo = history.getByRole("button", { name: "Redo", exact: true });
  const reset = history.getByRole("button", { name: "Reset player board", exact: true });
  for (const [button, label] of [[undo, "Undo"], [redo, "Redo"], [reset, "Reset player board"]]) {
    await expect(button).toHaveText("");
    await expect(button).toHaveAttribute("title", label);
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(button.locator("svg")).toHaveCSS("stroke-width", "2px");
  }
  await expectReadable(dialog.getByRole("heading", { name: exerciseTitle, exact: true }));
  await expect(close).toBeInViewport();
  await expect(pitch).toBeVisible();
  await expect(dialog.locator(".session-player-board-warnings")).toHaveCount(0);
  expect(await dialog.evaluate((board, compact) => {
    const modal = board.getBoundingClientRect();
    const header = board.querySelector(".session-library-modal-head").getBoundingClientRect();
    const boardbar = board.querySelector(".session-player-board-boardbar").getBoundingClientRect();
    const selection = board.querySelector(".session-player-board-boardbar-left").getBoundingClientRect();
    const teams = board.querySelector('[aria-label="Teams"]').getBoundingClientRect();
    const copy = board.querySelector("[data-session-player-board-copy-form]").getBoundingClientRect();
    const centerX = (rect) => rect.left + rect.width / 2;
    const centerY = (rect) => rect.top + rect.height / 2;
    const pitch = board.querySelector("[data-session-player-board]").getBoundingClientRect();
    const footer = board.querySelector(".session-player-board-footer-controls").getBoundingClientRect();
    const colours = board.querySelector('[aria-label="Player board colours"]').getBoundingClientRect();
    const formation = board.querySelector('[aria-label="Formation"]').getBoundingClientRect();
    const controls = [...board.querySelectorAll("button, select, input")]
      .filter((control) => control.getClientRects().length)
      .map((control) => control.getBoundingClientRect());
    return {
      withinViewport: modal.left >= 0 && modal.right <= innerWidth + 1,
      controlsFit: controls.every((control) => control.left >= modal.left - 1 && control.right <= modal.right + 1),
      actionsBelowHeader: boardbar.top >= header.bottom - 1,
      pitchBelowActions: pitch.top >= boardbar.bottom - 1,
      teamsBetweenTools: compact
        ? selection.bottom <= teams.top + 1 && teams.bottom <= copy.top + 1
        : selection.right <= teams.left + 1 && teams.right <= copy.left + 1,
      teamsCenteredOnDesktop: compact || (
        Math.abs(centerX(teams) - centerX(boardbar)) < 1 &&
        Math.abs(centerY(teams) - centerY(selection)) < 1 &&
        Math.abs(centerY(teams) - centerY(copy)) < 1
      ),
      copyAtRightEdge: Math.abs(copy.right - boardbar.right) < 1,
      footerBelowPitch: Math.min(colours.top, formation.top) >= pitch.bottom - 1,
      formationAtLeftEdge: Math.abs(formation.left - footer.left) < 1,
      coloursAtRightEdge: Math.abs(colours.right - footer.right) < 1,
      groupsSideBySide: formation.right < colours.left && Math.abs(
        formation.top + formation.height / 2 - colours.top - colours.height / 2,
      ) < 1,
      groupsStacked: colours.top >= formation.bottom,
    };
  }, compact)).toEqual({
    withinViewport: true,
    controlsFit: true,
    actionsBelowHeader: true,
    pitchBelowActions: true,
    teamsBetweenTools: true,
    teamsCenteredOnDesktop: true,
    copyAtRightEdge: true,
    footerBelowPitch: true,
    formationAtLeftEdge: true,
    coloursAtRightEdge: true,
    groupsSideBySide: !compact,
    groupsStacked: compact,
  });

  const empty = pitch.getByText("No players available for this block", { exact: true });
  if (compact) {
    await expect(tokens.first()).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(auto).toBeEnabled();
    await assistant.click();
    const assistantDialog = page.getByRole("dialog", { name: "Selection Assistant", exact: true });
    await expect(assistantDialog).toBeVisible();
    await assistantDialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(assistantDialog).toHaveCount(0);
  } else {
    await expect(pitch).toBeInViewport();
    await expect(tokens).toHaveCount(0);
    await expect(auto).toBeDisabled();
    await expect(assistant).toBeDisabled();
    await expectReadable(empty);
    await expect(pitch.getByText(/\d+%/)).toBeVisible();
    const stage = await pitch.boundingBox();
    const message = await empty.boundingBox();
    const messageX = (message.x + message.width / 2 - stage.x) / stage.width;
    const messageY = (message.y + message.height / 2 - stage.y) / stage.height;
    expect(messageX).toBeCloseTo(0.5, 1);
    expect(messageY).toBeGreaterThan(0.28);
    expect(messageY).toBeLessThan(0.72);
  }
  await page.screenshot({ path: screenshotPath(`${mode}-player-board.png`), animations: "disabled" });
  if (compact) {
    await tokens.first().click();
    await expect(dialog.locator("[data-session-player-board-selected-count]")).toHaveText("1 selected");
    await expect(clear).toBeEnabled();
    await expect(swatches.first()).toBeEnabled();
    await swatches.first().click();
    await expect(tokens.first()).toHaveClass(/has-custom-color/);
    await undo.click();
    await expect(tokens.first()).not.toHaveClass(/has-custom-color/);
    await redo.click();
    await expect(tokens.first()).toHaveClass(/has-custom-color/);
    await reset.click();
    const confirmation = page.getByRole("dialog", { name: "Reset player board?", exact: true });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(tokens.first()).toHaveClass(/has-custom-color/);
    await clear.click();
    await expect(tokens.first()).not.toHaveClass(/has-custom-color/);
    await expect(place).toBeEnabled();
    await expect(prioritize).toBeEnabled();
    await formationInput.fill("1");
    await place.click();
    await expect(page.getByText("Formation 1 placed for 1 player.", { exact: true })).toBeVisible();
    await tokens.nth(1).click({ modifiers: ["Shift"] });
    await expect(dialog.locator("[data-session-player-board-selected-count]")).toHaveText("2 selected");
    await prioritize.click();
    await expect(page.getByText("Prioritized formation 1 placed for 1 player.", { exact: true })).toBeVisible();
  }
  await close.click();
  await expect(dialog).toHaveCount(0);
}

for (const viewport of [
  { width: 1418, height: 767 }, { width: 1280, height: 800 }, { width: 1100, height: 800 },
  { width: 540, height: 844 }, { width: 390, height: 844 }, { width: 320, height: 740 },
]) {
  test(`Sessions is readable and fits both themes at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
    const clubName = viewport.width === 320 ? "Riverside and Westborough Football Club" : "Riverside FC";
    const logoUrl = "data:image/svg+xml," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#145" d="M0 0h10v10H0z"/></svg>',
    );
    const participation = viewport.width === 1418 ? [0, 0, 0, 10] :
      viewport.width === 540 ? [] : viewport.width === 320 ? [100] : availabilityFills.map(([level]) => level);
    const exerciseTitle = viewport.width === 1280
      ? "Passing under pressure with quick switches, third-player runs and finishing from wide areas"
      : "Passing under pressure";
    const sessionTitle = viewport.width === 320 ? "Training and individual development on the pitch" : "Training";
    await page.addInitScript(({ date, clubName, logoUrl, participation, exerciseTitle, sessionTitle }) => {
      const players = participation.map((_, index) => ({
        id: `theme-player-${index}`, name: `Theme player ${index}`,
        position: "Midfielder", rosterType: "squad", countsInSquad: true, status: "available",
      }));
      localStorage.setItem("football-player-profiles-v1", JSON.stringify({
        schemaVersion: 3, rosterVersion: "theme-qa", players, removedPlayerIds: [],
      }));
      localStorage.setItem("football-medical-team-v1", JSON.stringify({
        selectedDate: date, rosterVersion: "theme-qa", players, injuryPlans: [],
        records: players.map((player, index) => ({
          id: `availability-${player.id}`, playerId: player.id, date,
          participation: participation[index], createdAt: `${date}T08:00:00Z`,
        })),
      }));
      localStorage.setItem("football-platform-structure-v1", JSON.stringify({
        version: 1,
        activeClubId: "club-riverside",
        activeTeamId: "team-riverside-first",
        clubs: [{ id: "club-riverside", name: clubName, status: "active" }],
        teams: [{ id: "team-riverside-first", clubId: "club-riverside", name: clubName, shortName: "RFC", logoUrl, status: "active" }],
        memberships: [],
      }));
      localStorage.setItem("football-periodization-v2", JSON.stringify({
        selectedDate: date,
        importVersion: "ncc-2026-periodization-v1",
        days: {
          [date]: {
            sessionType: "Training",
            matchDay: "Match Day -1",
            preTrainingVideo: "Breaking the first line and creating options behind it",
            matchPhases: ["In Possession"],
            subPhases: ["Build Up", "Creating Phase"],
            physicalLoad: "Moderate",
            pitchSize: "BSG",
          },
        },
      }));
      localStorage.setItem("football-schedule-v1", JSON.stringify({
        events: [{ id: "theme-scheduled-training", date: "2026-11-30", type: "training", title: "Training" }],
      }));
      localStorage.setItem("football-session-planner-v3", JSON.stringify({
        selectedDate: date,
        sessions: {
          [date]: {
            id: "theme-session", date, title: sessionTitle, selectedBlockId: "theme-block-one",
            blocks: [
              { id: "theme-block-one", title: exerciseTitle, phase: "In Possession", minutes: 15, diagram: "half-pitch" },
              { id: "theme-block-two", title: "Small-sided game", minutes: 20, diagram: "half-pitch" },
            ],
          },
        },
      }));
    }, { date, clubName, logoUrl, participation, exerciseTitle, sessionTitle });
    await page.goto("/?workspace=session-planner");

    const root = page.locator("#sessionPlannerWorkspace");
    const profile = page.locator("#profileMenuButton");
    const theme = page.getByLabel("Theme mode", { exact: true });
    const print = root.locator("[data-session-open-print]");
    const add = root.getByRole("button", { name: "Add exercise", exact: true });
    const title = root.locator(".session-builder-title-input");
    const overview = root.locator(".session-blocks-card");
    const exercises = overview.getByRole("region", { name: "Exercises" });
    const periodization = overview.getByRole("button", { name: /Open periodization for/ });
    await expect(title).toHaveValue(exerciseTitle);
    const club = root.locator(".session-planner-hero");
    await expect(club.locator(".session-planner-club-name")).toHaveText(clubName);
    const mark = club.locator(".session-planner-club-mark.workspace-top-card__mark");
    const crest = mark.locator("img");
    await expect(crest).toHaveAttribute("src", logoUrl);
    await expect(mark).toHaveCSS("width", viewport.width > 540 ? "56px" : "44px");
    await expect.poll(() => crest.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);

    for (const mode of ["light", "dark"]) {
      const dark = mode === "dark";
      if (!(await theme.isVisible())) await profile.click();
      await theme.selectOption(mode);
      await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
      if (await theme.isVisible()) await profile.click();

      await expect(club).toHaveCSS("background-color", dark ? midnattColor("page") : color(245, 245, 247));
      await expect(root.locator(`[data-session-date="${date}"]`)).toHaveClass(/is-active/);
      await expectDateHeaderFits(root, 7);
      const selectedBackground = dark ? midnattColor("selected") : color(234, 244, 255);
      await expect(root.locator(".session-date-pill.is-active")).toHaveCSS("background-color", selectedBackground);
      const restDate = root.locator('[data-session-date="2026-12-02"]');
      const trainingDate = root.locator('[data-session-date="2026-11-30"]');
      const mutedDateColor = dark ? midnattColor("mutedText") : color(110, 110, 115);
      await expect(restDate).not.toHaveClass(/has-session/);
      for (const part of ["span", "strong", "em"]) {
        await expect(restDate.locator(part)).toHaveCSS("color", mutedDateColor);
        await expectReadable(restDate.locator(part));
      }
      await expect(trainingDate).toHaveClass(/has-session/);
      await expect(trainingDate.locator("strong")).not.toHaveCSS("color", mutedDateColor);
      expect(await trainingDate.evaluate((day) => getComputedStyle(day, "::after").content)).toBe('""');
      expect(await restDate.evaluate((day) => getComputedStyle(day, "::after").content)).toBe("none");
      await expect(root.locator(".session-block-button.is-active")).toHaveCSS("background-color", selectedBackground);
      await expect(exercises.locator(".session-block-button")).toHaveCount(2);
      await expect(overview.getByText("Tue 1 Dec", { exact: true })).toBeVisible();
      await expect(overview).toHaveCSS("box-shadow", "none");
      await expect(overview.getByRole("heading", { name: sessionTitle, level: 2 })).toBeVisible();
      await expectOverviewHeading(overview, 35, "MD-1");
      const periodizationDetails = periodization.locator(".periodization-day-detail:not(.is-empty)");
      await expect(periodizationDetails.locator("small:visible")).toHaveText(["Video", "Phase", "Load", "Pitch"]);
      await expect(periodizationDetails.locator("strong")).toHaveText([
        "Breaking the first line and creating options behind it",
        "In Possession · Build Up, Creating Phase",
        "Moderate",
        "BSG",
      ]);
      expect(await periodizationDetails.evaluateAll((details) => details.every((detail) => {
        const label = detail.querySelector("small").getBoundingClientRect();
        const value = detail.querySelector("strong");
        return label.bottom <= value.getBoundingClientRect().top && value.scrollWidth <= value.clientWidth + 1;
      }))).toBe(true);
      const [video, phaseSummary, load, pitch] = await periodizationDetails.evaluateAll((details) =>
        details.map((detail) => detail.getBoundingClientRect().toJSON()));
      expect(video.width).toBeCloseTo(phaseSummary.width, 0);
      expect(load.width).toBeGreaterThan(pitch.width);
      expect(load.y).toBeCloseTo(pitch.y, 0);
      expect(load.y).toBeGreaterThan(phaseSummary.bottom);
      expect(load.left).toBeCloseTo(phaseSummary.left, 0);
      expect(load.right).toBeLessThan(pitch.left);
      expect(pitch.right).toBeCloseTo(phaseSummary.right, 0);
      for (const metric of [".is-load", ".is-pitch"]) {
        await expect(periodizationDetails.and(periodization.locator(metric))).toHaveCSS("background-color", color(0, 0, 0, 0));
      }
      expect(await periodization.evaluate((card) => {
        const [meter, pitchIcon] = [".periodization-load-gauge", ".periodization-pitch-icon"]
          .map((selector) => card.querySelector(selector).getBoundingClientRect());
        const loadCaption = card.querySelector(".periodization-load-label").getBoundingClientRect();
        const pitchValue = card.querySelector(".periodization-day-detail.is-pitch strong");
        const pitchText = [...pitchValue.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        const range = document.createRange();
        range.selectNode(pitchText);
        const pitchCaption = range.getBoundingClientRect();
        const center = (rect) => rect.left + rect.width / 2;
        return meter.width >= 48 && Math.abs(meter.width - pitchIcon.width) < 1 &&
          meter.bottom < loadCaption.top && pitchIcon.bottom < pitchCaption.top &&
          Math.abs(center(meter) - center(loadCaption)) < 1 &&
          Math.abs(center(pitchIcon) - center(pitchCaption)) < 1;
      })).toBe(true);
      await expect(overview.locator(".session-medical-availability")).toHaveCSS("background-color", color(0, 0, 0, 0));
      expect(await overview.evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(1);
      await expect.poll(() => root.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      const block = exercises.locator(".session-block-row.is-active");
      const blockLayout = await block.evaluate((row) => {
        const name = row.querySelector(".session-block-button strong");
        const minutes = row.querySelector(".session-block-button small");
        const actions = row.querySelector(".session-block-actions");
        const arrows = [...actions.querySelectorAll(".session-block-order-controls button")];
        const remove = actions.querySelector(".session-block-delete-button");
        const bounds = row.getBoundingClientRect();
        const controls = [...arrows, remove].map((button) => button.getBoundingClientRect());
        const minutesText = document.createRange();
        minutesText.selectNodeContents(minutes);
        const minutesBounds = minutesText.getBoundingClientRect();
        return {
          titleFits: name.scrollHeight <= name.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1,
          titleAboveControls: name.getBoundingClientRect().bottom <= controls[0].top,
          minutesFit: minutesBounds.right <= controls[0].left,
          controlsFit: controls.every((rect) => rect.right <= bounds.right && rect.bottom <= bounds.bottom),
          controlsSeparate: controls.slice(1).every((rect, index) => rect.left >= controls[index].right),
        };
      });
      expect(blockLayout).toEqual({
        titleFits: true,
        titleAboveControls: true,
        minutesFit: true,
        controlsFit: true,
        controlsSeparate: true,
      });

      for (const selector of [
        "h1", ".session-planner-club-name", ".session-overview-title", ".session-date-pill.is-active em", ".session-block-button.is-active small",
        ".session-builder-title-input", ".session-builder-field > span",
        ".session-builder-action-button-save", ".session-builder-action-button-danger", ".periodization-load-label",
      ]) {
        await expectReadable(root.locator(selector).first());
      }
      const exerciseVisual = root.getByRole("region", { name: "Exercise visual", exact: true });
      const visualActions = exerciseVisual.getByRole("group", { name: "Exercise visual actions" });
      await expect(visualActions.getByRole("button")).toHaveCount(2);
      for (const name of ["Preview", "Edit"]) {
        const action = visualActions.getByRole("button", { name, exact: true });
        await expect(action).toHaveText("");
        await expect(action).toHaveAttribute("title", name);
        const icon = action.locator('svg[aria-hidden="true"]');
        await expect(icon).toBeVisible();
        await expect(icon).toHaveCSS("width", "14px");
        await expect(icon).toHaveCSS("height", "14px");
      }
      await expect(exerciseVisual.locator('input[type="file"]')).toHaveCount(0);
      const exercisePreview = exerciseVisual.locator(".session-media-preview");
      await expect(exercisePreview).toHaveCSS("border-top-width", "0px");
      await expect(exercisePreview).toHaveCSS("background-color", color(0, 0, 0, 0));
      const pitchLayout = await exercisePreview.evaluate((preview) => {
        const frame = preview.getBoundingClientRect();
        const panel = preview.closest(".session-tool-panel");
        const panelBounds = panel.getBoundingClientRect();
        const pitch = preview.querySelector(".session-pitch-diagram").getBoundingClientRect();
        const actions = [...panel.querySelectorAll(".session-media-toolbar button")]
          .map((button) => button.getBoundingClientRect());
        const [minus, plus, previewButton, editButton] = actions;
        const keeperButtons = [minus, plus];
        const visualButtons = [previewButton, editButton];
        const centerY = (rect) => rect.top + rect.height / 2;
        const goals = [...preview.querySelectorAll(".session-pitch-goal-photo")].map((goal) => goal.getBoundingClientRect());
        const topGoal = preview.querySelector(".session-pitch-goal-top").getBoundingClientRect();
        return {
          left: pitch.left - frame.left,
          right: frame.right - pitch.right,
          panelLeft: pitch.left - panelBounds.left,
          panelRight: panelBounds.right - pitch.right,
          topGoalGap: topGoal.top - panelBounds.top,
          actionsUsableSize: visualButtons.every((button) => button.width >= 36 && button.height >= 36),
          keeperControlsCompact: keeperButtons.every((button) =>
            button.width >= 24 && button.height >= 24 &&
            button.width < previewButton.width && button.height < previewButton.height),
          actionsBelowPitch: actions.every((button) => button.top >= frame.bottom),
          visualActionsSameSize: visualButtons.every((button) => Math.abs(button.width - button.height) < 1 &&
            button.width === previewButton.width && button.height === previewButton.height),
          actionsSideBySide: actions.every((button) => Math.abs(centerY(button) - centerY(previewButton)) < 1) &&
            plus.right < previewButton.left && previewButton.right < editButton.left,
          actionsFitWidth: actions.every((button) => button.left >= frame.left && button.right <= frame.right),
          visualActionsAtRightEdge: Math.abs(frame.right - editButton.right) < 1,
          goalsFit: goals.length === 2 && goals.every((goal) => goal.top >= frame.top && goal.bottom <= frame.bottom),
        };
      });
      expect(pitchLayout.left).toBeCloseTo(pitchLayout.right, 0);
      expect(pitchLayout.left).toBeLessThanOrEqual(3);
      expect(pitchLayout.panelLeft).toBeCloseTo(pitchLayout.panelRight, 0);
      expect(pitchLayout.panelLeft).toBeLessThanOrEqual(8);
      expect(pitchLayout.topGoalGap).toBeLessThanOrEqual(16);
      expect(pitchLayout).toMatchObject({
        goalsFit: true,
        actionsUsableSize: true,
        actionsBelowPitch: true,
        visualActionsSameSize: true,
        keeperControlsCompact: true,
        actionsSideBySide: true,
        actionsFitWidth: true,
        visualActionsAtRightEdge: true,
      });
      const playerBoardHeading = root.locator(".session-player-board-panel")
        .getByRole("heading", { name: "Player Board", exact: true, level: 3 });
      await expectReadable(playerBoardHeading);
      const reviewLocal = root.locator(".session-tools-card > .session-player-board-panel + [data-session-review-local]:last-child");
      await expect(root.getByRole("button", { name: "Review local saves", exact: true })).toHaveCount(1);
      await expect(reviewLocal).toBeVisible();
      const reviewRightGap = await reviewLocal.evaluate((button) => {
        const card = button.parentElement;
        const style = getComputedStyle(card);
        const contentEdge = card.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
        return contentEdge - button.getBoundingClientRect().right;
      });
      expect(reviewRightGap).toBeCloseTo(0, 0);
      await expectReadable(reviewLocal);
      await expect(reviewLocal).toHaveCSS("background-color", color(0, 0, 0, 0));
      await expect(reviewLocal).toHaveCSS("border-color", color(0, 0, 0, 0));
      expect(await reviewLocal.evaluate((button) => button.offsetWidth < button.parentElement.clientWidth)).toBe(true);
      await expectReadable(root.locator(".session-builder-focus-input"), "::placeholder");
      const builderActions = root.locator(".session-builder-action-row");
      await expect(builderActions.getByRole("button", { name: "Save", exact: true })).toHaveText("Save");
      for (const name of ["Library", "Delete"]) {
        const action = builderActions.getByRole("button", { name, exact: true });
        await expect(action).toHaveText("");
        await expect(action).toHaveAttribute("title", name === "Delete" ? "Delete exercise" : name);
        await expect(action.locator('svg[aria-hidden="true"]')).toBeVisible();
      }
      if (viewport.width === 1418) {
        const deleteExercise = builderActions.getByRole("button", { name: "Delete", exact: true });
        await page.mouse.move(0, 0);
        const idleBackground = await deleteExercise.evaluate((button) => getComputedStyle(button).backgroundColor);
        await deleteExercise.hover();
        await expect(deleteExercise).toHaveCSS("background-color", color(217, 45, 32));
        await expect(deleteExercise).toHaveCSS("color", color(255, 255, 255));
        await expectReadable(deleteExercise);
        await page.mouse.move(0, 0);
        await expect(deleteExercise).toHaveCSS("background-color", idleBackground);
        await deleteExercise.click();
        const confirmation = page.getByRole("alertdialog", { name: "Delete exercise?" });
        const confirmationLogo = confirmation.locator("[data-platform-confirm-logo]");
        await expect(confirmationLogo).toHaveAttribute("src", logoUrl);
        await expect.poll(() => confirmationLogo.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
        await expect(confirmation.locator("[data-platform-confirm-club-mark]")).toHaveAttribute("title", `${clubName} logo`);
        await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(confirmation).toHaveCount(0);
        await expect(title).toHaveValue(exerciseTitle);
      }
      const buckets = overview.locator(".session-medical-bucket");
      const levels = [...new Set(participation)];
      await expect(buckets.locator("strong")).toHaveText(levels.map((level) => `${level}%`));
      await expect(buckets.locator("small")).toHaveText(levels.map((level) => String(
        participation.filter((value) => value === level).length,
      )));
      await expect(overview.locator(".session-medical-summary")).toHaveCount(levels.length ? 1 : 0);
      for (const [level, light, darkFill] of availabilityFills) {
        if (!levels.includes(level)) continue;
        const bucket = buckets.and(overview.locator(`.is-availability-${level}`));
        await expect(bucket).toHaveCSS("background-color", color(...(dark ? darkFill : light)));
        await expectReadable(bucket.locator("strong"));
      }
      expect(await buckets.evaluateAll((tiles) => tiles.every((tile) => {
        const content = document.createRange();
        content.selectNodeContents(tile.querySelector("strong"));
        const label = content.getBoundingClientRect();
        const bounds = tile.getBoundingClientRect();
        return Math.abs(bounds.width - tiles[0].getBoundingClientRect().width) < 1
          && Math.abs(bounds.height - tiles[0].getBoundingClientRect().height) < 1
          && label.left >= bounds.left + 1
          && label.right <= bounds.right - 1;
      }))).toBe(true);

      await add.focus();
      await page.keyboard.press("Shift+Tab");
      await expect(print).toBeFocused();
      await expect(print).toHaveCSS("outline-color", dark ? midnattColor("action") : color(0, 102, 204));
      await expect(print).toHaveCSS("outline-style", "solid");
      if (dark) await expectFlatControls(root);
      await root.locator("h1").scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(`${mode}-planner.png`), animations: "disabled" });

      await add.click();
      const addMenu = overview.getByRole("menu");
      const menuOptions = addMenu.getByRole("button");
      await expect(addMenu.getByRole("group", { name: "Warm Up", exact: true }).getByRole("button"))
        .toHaveText(["New warm-up", "Warm Up Library"]);
      await expect(addMenu.getByRole("group", { name: "Exercises", exact: true }).getByRole("button"))
        .toHaveText(["New exercise", "Exercise Library", "Tacticalboard"]);
      expect(await menuOptions.evaluateAll((options) => {
        const first = options[0].getBoundingClientRect();
        return options.every((option) => {
          const row = option.getBoundingClientRect();
          const icon = option.querySelector(".session-add-menu-icon[aria-hidden='true'] svg")?.getBoundingClientRect();
          const label = option.querySelector(".session-add-menu-copy")?.getBoundingClientRect();
          return row.height === first.height && row.left === first.left && row.right === first.right &&
            icon?.width > 0 && icon.right < label?.left && label.right <= row.right;
        });
      })).toBe(true);
      const anchor = await add.boundingBox();
      const menuBounds = await addMenu.boundingBox();
      expect(menuBounds.y).toBeGreaterThan(anchor.y + anchor.height);
      expect(menuBounds.x).toBeGreaterThanOrEqual(0);
      expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(viewport.width);
      if (viewport.width > 1180) {
        expect(menuBounds.x).toBeCloseTo(anchor.x, 0);
      } else {
        expect(menuBounds.x + menuBounds.width).toBeCloseTo(anchor.x + anchor.width, 0);
      }
      if (viewport.width === 1418) {
        const menuCoversPhase = await addMenu.evaluate((menu) => {
          const phase = document.querySelector('[data-session-multiselect-toggle="phase"]');
          const menuRect = menu.getBoundingClientRect();
          const phaseRect = phase.getBoundingClientRect();
          const left = Math.max(menuRect.left, phaseRect.left);
          const right = Math.min(menuRect.right, phaseRect.right);
          const top = Math.max(menuRect.top, phaseRect.top);
          const bottom = Math.min(menuRect.bottom, phaseRect.bottom);
          return left < right && top < bottom &&
            menu.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
        });
        expect(menuCoversPhase).toBe(true);
      }
      if ([1418, 320].includes(viewport.width)) {
        await addMenu.screenshot({ path: testInfo.outputPath(`${mode}-add-menu.png`), animations: "disabled" });
      }
      for (const option of await menuOptions.all()) await option.click({ trial: true });
      await add.click();
      await periodization.click();
      const plan = root.locator("[data-session-periodization-overlay]");
      await expectPeriodizationDay(plan, exerciseTitle);
      await plan.locator("[data-periodization-close]").click();
      await expect(plan).toHaveCount(0);
      await expect(root.locator(`[data-session-date="${date}"]`)).toHaveClass(/is-active/);

      const phase = root.locator('[data-session-multiselect-toggle="phase"]');
      await phase.click();
      const menu = root.locator(".session-multiselect-menu");
      await expectReadable(menu.locator(".session-multiselect-clear"));
      if (dark) await expectFlatControls(menu);
      await phase.click();

      const notes = root.locator(".session-post-notes-card");
      const notesToggle = notes.locator("[data-session-post-notes-toggle]");
      await notesToggle.click();
      const reflection = notes.getByRole("textbox", { name: "Coach reflection" });
      const prompts = notes.getByRole("list", { name: "Reflection prompts" });
      await expect(prompts.getByRole("listitem")).toHaveCount(4);
      await expectReadable(prompts.getByRole("listitem").first());
      await expectReadable(notes.locator(".session-post-notes-field > span"));
      await expect(reflection).toHaveAccessibleDescription(/What worked well.*What is the focus next session/);
      const writingArea = await reflection.boundingBox();
      const promptArea = await prompts.boundingBox();
      expect(writingArea.height).toBeGreaterThanOrEqual(176);
      expect(writingArea.y + writingArea.height).toBeLessThan(promptArea.y);
      expect(await notes.evaluate((card) => card.scrollWidth - card.clientWidth)).toBeLessThanOrEqual(1);
      if (dark) await expectFlatControls(notes);
      if (!dark && [1418, 390].includes(viewport.width)) {
        await notes.evaluate((card) => card.scrollIntoView({ block: "center" }));
        await notes.screenshot({ path: testInfo.outputPath("post-session-notes.png"), animations: "disabled" });
      }
      await notesToggle.click();

      await expect(print).toHaveAccessibleName("Print");
      await expect(print).toHaveText("");
      await expect(print.locator('svg[aria-hidden="true"]')).toBeVisible();
      await print.click();
      const dialog = root.getByRole("dialog", { name: "Print session" });
      await expectReadable(dialog.getByRole("heading", { name: "Coach sheet" }));
      await expectReadable(dialog.getByRole("button", { name: "Print", exact: true }));
      const preview = dialog.getByRole("region", { name: "Coach sheet preview" });
      const paper = dialog.getByRole("combobox", { name: "Paper" });
      const pages = preview.locator(".session-print-page");
      const sections = dialog.getByRole("group", { name: "Include" });
      await expect(paper).toHaveValue("letter");
      await expect(sections.getByRole("checkbox")).toHaveCount(6);
      await expect(pages).toHaveCount(1);
      const sheetCrest = preview.locator(".sheet-mark img");
      await expect(sheetCrest).toHaveAttribute("src", logoUrl);
      await expect.poll(() => sheetCrest.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
      await expect(preview.locator(".sheet-heading h1")).toHaveText(clubName);
      const previewBox = await preview.boundingBox();
      const front = await pages.first().boundingBox();
      expect(front.width).toBeLessThanOrEqual(previewBox.width);
      expect(front.width / front.height).toBeCloseTo(11 / 8.5, 2);
      const modalBox = await dialog.boundingBox();
      expect(modalBox.x + modalBox.width).toBeLessThanOrEqual(viewport.width);
      expect(modalBox.y + modalBox.height).toBeLessThanOrEqual(viewport.height);
      await page.screenshot({ path: testInfo.outputPath(`${mode}-coach-sheet.png`), animations: "disabled" });
      const blockFlow = sections.getByRole("checkbox", { name: "Block flow" });
      await blockFlow.uncheck();
      await expect(preview.locator(".session-print-flow-card")).toHaveCount(0);
      await blockFlow.check();
      await expect(preview.locator(".session-print-flow-card")).toBeVisible();
      if (dark) await expectFlatControls(dialog);
      await dialog.getByRole("button", { name: "Close print preview" }).click();
      await expect(dialog).toHaveCount(0);

      if ([1418, 390].includes(viewport.width)) {
        await expectPlayerBoardLayout(page, root, {
          compact: viewport.width === 390,
          mode,
          exerciseTitle,
          screenshotPath: (name) => testInfo.outputPath(name),
        });
      }

      await restDate.click();
      await expect(restDate).toHaveCSS("background-color", selectedBackground);
      await expect(restDate.locator("strong")).not.toHaveCSS("color", mutedDateColor);
      await expect(root.locator(".session-builder-title-input")).toHaveCount(0);
      await expect(exercises.locator(".session-block-empty")).toHaveText(/No exercises planned/);
      await expectOverviewHeading(overview, 0);
      await expect.poll(() => root.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await root.locator(`[data-session-date="${date}"]`).click();
      await expect(title).toHaveValue(exerciseTitle);
    }
  });
}
