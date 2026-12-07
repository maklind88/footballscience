import { expect, test } from "@playwright/test";

const sessionKey = "football-session-planner-v3";
const date = "2026-11-28";
const nextDate = "2026-11-29";
const startingKeeper = "qa-gk-full";
const limitedKeeper = "qa-gk-limited";
const outfieldPlayer = "qa-outfield";
const manualKeeper = "player-board-person-qa-gk";
const manualCoach = "player-board-person-qa-coach";

async function seedSession(page, { secondKeeperParticipation = 50 } = {}) {
  await page.clock.setFixedTime(new Date("2026-11-28T17:00:00Z"));
  await page.addInitScript(({ sessionKey, date, nextDate, startingKeeper, limitedKeeper, outfieldPlayer, manualKeeper, manualCoach, secondKeeperParticipation }) => {
    const players = [
      { id: startingKeeper, name: "Full Keeper", position: "GK", participation: 100 },
      { id: limitedKeeper, name: "Limited Keeper", position: "GK", participation: secondKeeperParticipation },
      { id: outfieldPlayer, name: "Outfield Player", position: "CB", participation: 100 },
    ].map((player) => ({ ...player, primaryRole: player.position, rosterType: "squad", countsInSquad: true, status: "available" }));
    const makeBlocks = (sessionDate, count) => Array.from({ length: count }, (_, index) => ({
      id: `qa-gk-${sessionDate}-${index + 1}`,
      label: `Block ${index + 1}`,
      title: `Exercise ${index + 1}`,
      minutes: 15,
      diagram: "empty",
      tacticalElements: [],
      ...(index === 1 ? {
        playerBoardCustomPeople: [
          { id: manualKeeper, name: "Guest Keeper", kind: "player", role: "GK" },
          { id: manualCoach, name: "Guest Coach", kind: "staff", role: "Coach" },
        ],
      } : {}),
    }));
    const sessions = Object.fromEntries([date, nextDate].map((sessionDate) => {
      const blocks = makeBlocks(sessionDate, 4);
      return [sessionDate, { id: `session-${sessionDate}`, date: sessionDate, title: "Training", selectedBlockId: blocks[0].id, blocks }];
    }));
    localStorage.setItem(sessionKey, JSON.stringify({ selectedDate: date, sessions }));
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({ schemaVersion: 3, rosterVersion: "qa-keepers", players, removedPlayerIds: [] }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      rosterVersion: "qa-keepers",
      selectedDate: date,
      players,
      injuryPlans: [],
      records: [date, nextDate].flatMap((sessionDate) => players.map((player) => ({
        id: `medical-${sessionDate}-${player.id}`,
        playerId: player.id,
        date: sessionDate,
        status: player.participation === 100 ? "available" : "limited",
        participation: player.participation,
        createdAt: `${sessionDate}T08:00:00Z`,
      }))),
    }));
  }, { sessionKey, date, nextDate, startingKeeper, limitedKeeper, outfieldPlayer, manualKeeper, manualCoach, secondKeeperParticipation });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
}

function boardTools(page) {
  const dialog = page.getByRole("dialog", { name: "Player Board", exact: true });
  return {
    dialog,
    open: () => page.getByRole("button", { name: "Open Player Board", exact: true }).click(),
    close: () => dialog.getByRole("button", { name: "Close Player Board", exact: true }).click(),
    block: (blockNumber, sessionDate = date) => page.locator(`[data-session-block-id="qa-gk-${sessionDate}-${blockNumber}"]`).click(),
    token: (id) => dialog.locator(`[data-session-player-board-token="${id}"]`),
    selected: () => dialog.locator("[data-session-player-board-token].is-selected"),
  };
}

const readSavedState = (page) => page.evaluate((key) => localStorage.getItem(key), sessionKey);

test("Player Board Cmd+A selects the players on the pitch while preserving text editing", async ({ page }) => {
  await seedSession(page);
  const board = boardTools(page);
  await board.block(2);
  const before = await readSavedState(page);

  await board.open();
  await expect(board.dialog).toBeFocused();
  await page.keyboard.press("Meta+a");
  for (const id of [startingKeeper, limitedKeeper, outfieldPlayer, manualKeeper]) {
    await expect(board.token(id)).toHaveClass(/\bis-selected\b/);
  }
  await expect(board.token(manualCoach)).toBeVisible();
  await expect(board.token(manualCoach)).not.toHaveClass(/\bis-selected\b/);
  await expect(board.dialog.locator("[data-session-player-board-selected-count]")).toHaveText("4 selected");
  await expect(board.dialog.getByRole("button", { name: "Smart align selected players" })).toBeEnabled();

  const pitch = board.dialog.locator("[data-session-player-board]");
  await pitch.click({ position: { x: 16, y: 30 } });
  await expect(board.selected()).toHaveCount(0);
  const formation = board.dialog.locator("[data-session-player-board-formation-input]");
  await formation.fill("4-3-3");
  await formation.press("ControlOrMeta+a");
  expect(await formation.evaluate((field) => [field.selectionStart, field.selectionEnd])).toEqual([0, 5]);
  await expect(board.selected()).toHaveCount(0);
  await pitch.click({ position: { x: 16, y: 30 } });
  await page.keyboard.press("Control+a");
  await expect(board.selected()).toHaveCount(4);
  await board.close();
  expect(await readSavedState(page)).toBe(before);

  await board.block(3);
  await board.open();
  await page.keyboard.press("Meta+a");
  await expect(board.token(limitedKeeper)).toHaveCount(0);
  await expect(board.selected()).toHaveCount(2);
});

test("Player Board carries the complete goalkeeper selection to later eligible blocks without saving", async ({ page }) => {
  await seedSession(page);
  const board = boardTools(page);
  const before = await readSavedState(page);

  await board.block(2);
  await board.open();
  await expect(board.token(manualKeeper)).toBeVisible();
  await board.token(startingKeeper).click();
  await board.close();
  await board.block(3);
  await board.open();
  await expect(board.selected()).toHaveCount(0);
  await board.close();

  await board.block(2);
  await board.open();
  await board.token(startingKeeper).click();
  await board.token(limitedKeeper).click({ modifiers: ["Shift"] });
  await expect(board.selected()).toHaveCount(2);
  await board.close();

  await board.block(1);
  await board.open();
  await expect(board.selected()).toHaveCount(0);
  await board.close();

  await board.block(3);
  await board.open();
  await expect(board.token(startingKeeper)).toHaveClass(/\bis-selected\b/);
  await expect(board.token(limitedKeeper)).toHaveCount(0);
  await expect(board.selected()).toHaveCount(1);
  await board.token(outfieldPlayer).click();
  await board.close();
  await board.open();
  await expect(board.selected()).toHaveCount(0);
  await board.close();

  await board.block(4);
  await board.open();
  await expect(board.token(startingKeeper)).toHaveClass(/\bis-selected\b/);
  await expect(board.selected()).toHaveCount(1);
  await board.close();

  await page.locator(`[data-session-date="${nextDate}"]`).click();
  await board.block(3, nextDate);
  await board.open();
  await expect(board.token(startingKeeper)).toBeVisible();
  await expect(board.selected()).toHaveCount(0);
  expect(await readSavedState(page)).toBe(before);
});

test("Player Board Auto Select uses the full eligible roster with untouched carried goalkeepers", async ({ page }) => {
  await seedSession(page, { secondKeeperParticipation: 100 });
  const board = boardTools(page);
  await board.block(2);
  await board.open();
  await board.token(startingKeeper).click();
  await board.token(limitedKeeper).click({ modifiers: ["Shift"] });
  await board.close();

  await board.block(3);
  await board.open();
  await expect(board.token(startingKeeper)).toHaveClass(/\bis-selected\b/);
  await expect(board.token(limitedKeeper)).toHaveClass(/\bis-selected\b/);
  await expect(board.selected()).toHaveCount(2);
  await board.dialog.locator("[data-session-player-board-formation-input]").fill("1-1-1");
  await board.dialog.getByRole("button", { name: "Auto Select", exact: true }).click();

  await expect.poll(async () => {
    const saved = JSON.parse(await readSavedState(page));
    return saved.sessions[date].blocks[2].playerBoardColors?.[outfieldPlayer];
  }).toBeTruthy();

  await board.token(limitedKeeper).click({ modifiers: ["Shift"] });
  await board.close();
  await board.open();
  await expect(board.token(startingKeeper)).toHaveClass(/\bis-selected\b/);
  await expect(board.selected()).toHaveCount(1);
});
