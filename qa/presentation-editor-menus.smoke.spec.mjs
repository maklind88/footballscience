import { test, expect } from '@playwright/test';

async function open(page, viewport = { width: 1414, height: 763 }) {
  await page.setViewportSize(viewport);
  await page.route('**/editor-menu-harness', route => route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>' }));
  await page.goto('/editor-menu-harness');
  await page.evaluate(async () => {
    window.prompt = () => { throw new Error('prompt() is not supported.'); };
    const { createPresentationModeController, createPresentationModeRenderer } = await import('/src/modules/presentation-mode/index.mjs');
    window.controller = createPresentationModeController({ documentRef: document, win: window, renderer: createPresentationModeRenderer(), getTodayValue: () => '2026-12-03',
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key) || 'null') || fallback,
      writeJson: (key, value) => { if (window.failWrite) throw new Error('Storage unavailable'); localStorage.setItem(key, JSON.stringify(value)); },
      isEditableTarget: target => Boolean(target.closest('input,textarea,select,[contenteditable=true]')) });
    window.controller.bindInteractions(); window.controller.open('2026-12-03');
  });
}
async function choose(page, layout) {
  await page.getByLabel('Choose new slide layout', { exact: true }).click();
  await page.locator(`[data-presentation-add-info="${layout}"]`).click();
}
const name = page => page.getByRole('textbox', { name: 'Slide name', exact: true });
const create = page => page.getByRole('button', { name: 'Create slide', exact: true });
const slides = page => page.evaluate(() => window.controller.getDeckForDate().infoSlides);

test('New Slide works without browser prompts for every available layout and survives reopening and reload', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await open(page);
  const layouts = await page.locator('[data-presentation-add-info]').evaluateAll(items => items.map(item => item.dataset.presentationAddInfo));
  for (const layout of layouts) {
    const before = (await slides(page)).length;
    await choose(page, layout);
    if (!['set-piece', 'leaderboard'].includes(layout)) {
      await expect(name(page)).toBeFocused();
      await name(page).fill(`Meeting ${layout}`);
      await name(page).press('Enter');
    }
    expect(await slides(page)).toHaveLength(before + 1);
    await expect(page.locator('.presentation-slide-dialog')).toHaveCount(0);
    await expect(page.locator('.presentation-slide-tabs button').last()).toHaveClass(/is-active/);
  }
  const saved = await slides(page);
  await page.getByRole('button', { name: 'Close presentation', exact: true }).click();
  await page.evaluate(() => window.controller.open('2026-12-03'));
  expect(await slides(page)).toEqual(saved);
  await open(page);
  expect(await slides(page)).toEqual(saved);
  expect(errors).toEqual([]);
});

test('slide name survives background render and failed save; cancellation and Escape never create a slide', async ({ page }) => {
  await open(page);
  const before = await slides(page);
  await choose(page, 'text'); await name(page).fill('Keep this intention');
  await page.evaluate(() => { window.controller.render(); window.failWrite = true; });
  await expect(name(page)).toHaveValue('Keep this intention');
  await create(page).click();
  await expect(page.locator('.presentation-slide-dialog [role="alert"]')).toContainText('could not be saved');
  await expect(name(page)).toHaveValue('Keep this intention'); expect(await slides(page)).toEqual(before);
  await page.evaluate(() => { window.failWrite = false; }); await create(page).click();
  expect((await slides(page)).at(-1).title).toBe('Keep this intention');
  const saved = await slides(page);
  for (const action of ['cancel','escape']) {
    await choose(page, 'blank'); await name(page).fill('Do not create');
    if (action === 'cancel') await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    else await name(page).press('Escape');
    await expect(page.locator('.presentation-slide-dialog')).toHaveCount(0);
    await expect(page.locator('#presentationModeRoot')).toBeVisible();
    expect(await slides(page)).toEqual(saved);
  }
  await choose(page, 'text'); await name(page).fill('  '); await create(page).click();
  expect(await slides(page)).toEqual(saved);
  await name(page).fill('Valid title'); await create(page).click();
  expect((await slides(page)).at(-1).title).toBe('Valid title');
});

for (const width of [1414, 1024, 390]) {
  test(`all editor menus stay in viewport, are exclusive, and Escape returns focus at ${width}px`, async ({ page }) => {
    await open(page, { width, height: 844 });
    const menus = ['[data-presentation-insert-menu]', '[data-presentation-theme-menu]', '.presentation-new-slide-menu', '[data-presentation-shape-menu]', '[data-presentation-symbol-menu]', '[data-presentation-players-menu]', '[data-presentation-motion-menu]', '[data-presentation-color-menu]', '[data-presentation-style-menu]'];
    for (const selector of menus) {
      const summary = page.locator(`${selector} > summary`);
      await summary.click();
      const panel = page.locator(`${selector} > div`);
      await expect(panel).toBeVisible();
      const bounds = await panel.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await page.keyboard.press('Escape'); await expect(panel).not.toBeVisible(); await expect(summary).toBeFocused();
      await expect(page.locator('#presentationModeRoot')).toBeVisible();
    }
    await page.locator('[data-presentation-insert-menu] > summary').click();
    if (width < 700) await page.keyboard.press('Escape');
    await page.locator('[data-presentation-theme-menu] > summary').click();
    await expect(page.locator('.presentation-control-bar details[open]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Close Theme menu', exact: true }).click();
    await expect(page.locator('.presentation-control-bar details[open]')).toHaveCount(0);
    await page.locator('[data-presentation-insert-menu] > summary').click();
    await page.screenshot({ path: `/private/tmp/presentation-insert-${width}.png` });
  });
}

test('keyboard activation creates a slide and Insert symbols remain actual characters', async ({ page }) => {
  await open(page);
  const summary = page.getByLabel('Choose new slide layout', { exact: true });
  await summary.focus(); await summary.press('Space');
  const blank = page.locator('[data-presentation-add-info="blank"]');
  await expect(blank).toBeVisible(); await blank.focus(); await blank.press('Space');
  await expect(name(page)).toBeVisible({ timeout: 3000 });
  await name(page).fill('Keyboard meeting'); await name(page).press('Enter');
  await page.locator('[data-presentation-insert-menu] > summary').click();
  const symbol = page.locator('.presentation-insert-popover').getByRole('button', { name: 'Insert check', exact: true });
  await expect(symbol).toHaveText('✓'); await symbol.focus(); await symbol.press('Space');
  await expect(page.locator('[data-presentation-text-box-kind="symbol"]')).toContainText('✓');
  await expect(page.locator('.presentation-info-title')).toHaveValue('Keyboard meeting');
});
