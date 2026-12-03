import { expect, test } from "@playwright/test";

for (const width of [1418, 390]) {
  test(`Player Board places warnings below the preview and editing controls below the expanded pitch at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/__player_count_harness__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head></head><body><main id="board"></main></body></html>' }));
    await page.goto('/__player_count_harness__');
    await page.evaluate(async () => {
      await Promise.all(['/styles.css', '/session-planner-overrides.css'].map(href => new Promise(resolve => {
        const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; link.onload = resolve; document.head.append(link);
      })));
      const { createSessionPlannerPlayerBoardRenderer } = await import('/src/modules/session-planner/session-planner-player-board-renderer.mjs');
      const { createSessionPlannerPlayerBoardProfileHelpers } = await import('/src/modules/session-planner/session-planner-player-board-profile-helpers.mjs');
      const { getSessionPlannerMedicalBlockRule } = await import('/src/modules/session-planner/session-planner-medical-block-rules.mjs');
      const players = Array.from({ length: 24 }, (_, i) => ({ player: { id: `p${i}`, name: `Player ${i}`, position: i < 3 ? ['GK', 'Goalkeeper', 'Keeper'][i] : 'CB' }, participation: 100 }));
      players.push({ player: { id: 'coach', name: 'Coach', playerBoardCustom: true }, participation: 100 });
      const renderer = createSessionPlannerPlayerBoardRenderer({
        getState: () => ({ playerBoardOpen: true, selectedPlayerIds: [], selectedDate: '2026-11-28' }),
        getPlayerBoardSummary: block => ({ boardPlayers: players, rule: getSessionPlannerMedicalBlockRule(block) }),
        getPlayerRoleProfile: createSessionPlannerPlayerBoardProfileHelpers().getPlayerRoleProfile,
        getPlayerBoardCustomPerson: () => ({ kind: 'staff' }),
        getPlayerBoardWarnings: block => ({ rule: getSessionPlannerMedicalBlockRule(block), available: players, unavailable: [1,2,3,4], belowLimit: [], unconfirmed: [], hasWarnings: true }),
        formatPlayerWarningNames: () => 'Unavailable players',
      });
      window.countRenderer = renderer;
      document.querySelector('#board').style.cssText = 'max-width:360px;margin:16px auto';
      document.querySelector('#board').innerHTML = renderer.renderPlayerBoard({ title: 'Passing' });
    });
    const meta = page.locator('.session-player-board-meta');
    const count = meta.locator('.session-player-board-available-count');
    await expect(meta).toHaveText('Block 1 (21 + 3)');
    await expect(count).toHaveAttribute('aria-label', '21 outfield players + 3 goalkeepers available');
    await page.evaluate(() => {
      document.querySelector('#board').innerHTML = window.countRenderer.renderPlayerBoard({ title: 'Activation', label: 'Warm Up' });
    });
    await expect(meta).toHaveText('Warm Up (21 + 3)');
    const out = page.locator('.session-player-board-warning-row.is-out');
    await expect(out.locator('strong')).toHaveText('4 Players out');
    const board = await page.locator('.session-player-board-launch').boundingBox();
    expect((await out.boundingBox()).y).toBeGreaterThanOrEqual(board.y + board.height);
    await page.evaluate(() => { document.querySelector('#board').innerHTML = window.countRenderer.renderPlayerBoardOverlay({ title: 'Passing' }); });
    const dialog = page.getByRole('dialog', { name: 'Player Board', exact: true });
    await expect(dialog.locator('.session-player-board-modal-count > span')).toHaveText(['Block 1', '25%+', '21 + 3']);
    await expect(out).toHaveCount(0);
    const largeBoard = await dialog.locator('[data-session-player-board]').boundingBox();
    for (const name of ['Player board colours', 'Formation']) {
      const controls = dialog.getByRole('region', { name, exact: true });
      await expect(controls).toBeVisible();
      expect((await controls.boundingBox()).y).toBeGreaterThanOrEqual(largeBoard.y + largeBoard.height);
    }
  });
}
