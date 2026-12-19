import { test, expect } from '@playwright/test';

async function open(page, viewport = { width: 1414, height: 763 }) {
  await page.setViewportSize(viewport);
  await page.route('**/editor-menu-harness', route => route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>' }));
  await page.goto('/editor-menu-harness');
  await page.evaluate(async () => {
    window.prompt = () => { throw new Error('prompt() is not supported.'); };
    const { createPresentationModeController, createPresentationModeRenderer } = await import('/src/modules/presentation-mode/index.mjs');
    const {createSetPiecePlay, normalizeSetPiecesState} = await import('/src/modules/set-pieces-room/state.mjs');
    const play = createSetPiecePlay({title: 'Near post'});
    play.variants.push({...structuredClone(play.variants[0]), id: 'far-option', title: 'Far post'});
    window.source = normalizeSetPiecesState({plays:[play]});
    window.controller = createPresentationModeController({ documentRef: document, win: window, renderer: createPresentationModeRenderer(), getTodayValue: () => '2026-12-03', getSetPiecesState: () => window.source, canViewLeaderboard: () => true,
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key) || 'null') || fallback,
      writeJson: (key, value) => { if (window.failWrite) throw new Error('Storage unavailable'); localStorage.setItem(key, JSON.stringify(value)); },
      isEditableTarget: target => Boolean(target.closest('input,textarea,select,[contenteditable=true]')) });
    window.controller.bindInteractions(); window.controller.open('2026-12-03');
  });
}
async function choose(page, layout) {
  await page.getByLabel('Choose new slide layout', { exact: true }).click();
  await page.locator(`[data-category="${["match-squad","starting-xi","lineups","build-up","set-piece","leaderboard"].includes(layout) ? "football" : "content"}"]`).click();
  await page.locator(`[data-presentation-add-info="${layout}"]`).click();
}
const name = page => page.getByRole('textbox', { name: 'Slide name', exact: true });
const create = page => page.getByRole('button', { name: 'Add slide', exact: false });
const slides = page => page.evaluate(() => window.controller.getDeckForDate().infoSlides);

test('Escape cancels a shape in progress before pointer release without saving it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  const saved = await page.evaluate(() => window.controller.getDeckForDate());
  await page.locator('[data-presentation-shape-menu] summary').click();
  await page.locator('[data-presentation-add-shape="circle"]').click();
  const slide = page.locator('.presentation-slide').first();
  await slide.hover({ position: { x: 70, y: 70 } });
  await page.mouse.down();
  const preview = slide.locator('.is-drawing-preview');
  await expect(preview).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await page.mouse.up();
  await expect(slide).toBeVisible();
  await expect(slide.locator('[data-presentation-shape]')).toHaveCount(0);
  expect(await page.evaluate(() => window.controller.getDeckForDate())).toEqual(saved);
  expect(errors).toEqual([]);
});

test('New Slide works without browser prompts for every available layout and survives reopening and reload', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.getByLabel('Choose new slide layout', { exact: true }).click();
  const layouts = await page.locator('[data-presentation-add-info]').evaluateAll(items => items.map(item => item.dataset.presentationAddInfo));
  await page.getByRole('button', {name:'Cancel',exact:true}).click();
  for (const layout of layouts) {
    const before = (await slides(page)).length;
    await choose(page, layout);
    if (layout !== 'set-piece') {
      await name(page).fill(`Meeting ${layout}`);
      await name(page).press('Enter');
    } else {
      await expect(create(page)).toBeDisabled();
      await page.getByLabel('Routine', {exact:true}).selectOption({label:'Near post'});
      await page.getByLabel('Variant', {exact:true}).selectOption('far-option');
      await create(page).click();
    }
    expect(await slides(page)).toHaveLength(before + 1);
    await expect(page.locator('.presentation-slide-dialog')).toHaveCount(0);
    await expect(page.locator('.presentation-slide-tabs button.is-active')).toContainText(layout === 'set-piece' ? 'Near post' : 'Meeting');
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
    const menus = ['[data-presentation-insert-menu]', '[data-presentation-theme-menu]', '[data-presentation-shape-menu]', '[data-presentation-symbol-menu]', '[data-presentation-players-menu]', '[data-presentation-motion-menu]', '[data-presentation-color-menu]', '[data-presentation-style-menu]', '[data-presentation-slide-actions-menu]'];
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

test('keyboard activation creates a slide and Symbol inserts actual characters', async ({ page }) => {
  await open(page);
  const summary = page.getByLabel('Choose new slide layout', { exact: true });
  await summary.focus(); await summary.press('Space');
  const blank = page.locator('[data-presentation-add-info="blank"]');
  await expect(blank).toBeVisible(); await blank.focus(); await blank.press('Space');
  await expect(name(page)).toBeVisible({ timeout: 3000 });
  await name(page).fill('Keyboard meeting'); await name(page).press('Enter');
  await page.getByLabel('Symbol', {exact:true}).click();
  const symbol = page.getByRole('group', {name:'Symbol tools',exact:true}).getByRole('button', { name: 'Insert check', exact: true });
  await expect(symbol).toContainText('✓'); await symbol.focus(); await symbol.press('Space');
  await expect(page.locator('[data-presentation-text-box-kind="symbol"]')).toContainText('✓');
  await expect(page.locator('.presentation-info-title')).toHaveCount(0);
  await expect(page.locator('.presentation-slide-tabs button.is-active')).toContainText('Keyboard meeting');
});

for (const width of [1414, 1024, 390]) {
  test(`chooser is usable at ${width}px with a contained dialog and reachable actions`, async ({page}) => {
    await open(page, {width, height:754});
    await page.getByLabel('Choose new slide layout', {exact:true}).click();
    const dialog = page.getByRole('dialog', {name:'New slide'});
    const bounds = await dialog.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(width); expect(bounds.y+bounds.height).toBeLessThanOrEqual(754);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const layout of ['title', 'blank', 'set-piece', 'split']) {
      await page.locator(`[data-category="${["match-squad","starting-xi","lineups","build-up","set-piece","leaderboard"].includes(layout) ? "football" : "content"}"]`).click();
      await page.locator(`[data-presentation-add-info="${layout}"]`).click();
      await expect(page.locator(`[data-presentation-add-info="${layout}"]`)).toHaveAttribute('aria-pressed','true');
    }
    await name(page).fill('Smaller screen');
    await page.screenshot({path:`/private/tmp/slide-chooser-${width}.png`});
    await create(page).click();
    expect((await slides(page)).at(-1)).toMatchObject({layout:'split', title:'Smaller screen'});
    await page.getByLabel('Choose new slide layout',{exact:true}).click();
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Choose new slide layout',{exact:true})).toBeFocused();
  });
}

test('new slides append to the deck; undo and redo restore the exact deck', async ({page}) => {
  await open(page);
  const initial = await page.evaluate(() => window.controller.getDeckForDate());
  const ids = await page.evaluate(() => window.controller.buildModel().slides.map(slide => slide.id));
  await choose(page, 'text'); await name(page).fill('At the end'); await create(page).click();
  const saved = await page.evaluate(() => window.controller.getDeckForDate());
  const id = saved.infoSlides.at(-1).id;
  expect(saved.slideOrder).toEqual([...ids,id]);
  await page.locator('[data-presentation-add-info-menu]').focus();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await slides(page)).toMatchObject(initial.infoSlides);
  expect((await slides(page)).map(slide=>slide.id)).toEqual(initial.infoSlides.map(slide=>slide.id));
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect((await page.evaluate(() => window.controller.getDeckForDate())).slideOrder).toEqual(saved.slideOrder);
});

test('source selection is explicit, preserved through refresh and validated again before saving', async ({page}) => {
  await open(page);
  const before = await slides(page);
  await choose(page,'set-piece');
  await expect(create(page)).toBeDisabled();
  await page.getByLabel('Routine',{exact:true}).selectOption({label:'Near post'});
  await page.getByLabel('Variant',{exact:true}).selectOption('far-option');
  await page.evaluate(() => window.controller.render());
  await expect(page.getByLabel('Variant',{exact:true})).toHaveValue('far-option');
  await page.evaluate(() => { window.savedSource = window.source; window.source = {plays:[]}; });
  await create(page).click();
  expect(await slides(page)).toEqual(before);
  await expect(page.getByRole('alert')).toContainText('could not be saved');
  await page.evaluate(() => {window.source = window.savedSource;});
  await create(page).click();
  expect((await slides(page)).at(-1).setPieceVariantId).toBe('far-option');
  await page.evaluate(() => {window.source = {plays:[]};});
  await choose(page,'set-piece');
  await expect(create(page)).toBeDisabled();
  await expect(page.locator('[data-source-hint]')).toContainText('No saved routines');
});

for (const width of [1414, 1024, 390]) {
  test(`toolbar fits at ${width}px and keeps controls reachable`, async ({page}) => {
    await open(page, {width,height:754});
    const bar = page.locator('.presentation-control-bar');
    const box = await bar.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width).toBeLessThanOrEqual(width);
    if (width === 1414) expect(box.height).toBeLessThanOrEqual(76);
    if (width === 390) expect(box.height).toBeLessThanOrEqual(212);
    expect(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    for (const label of ['Undo','Redo','Add text box','Shape','Symbol','Players','Animate','Color','Style','Slide actions','Choose new slide layout','Start fullscreen']) {
      const target=page.getByLabel(label,{exact:true});
      await expect(target).toBeVisible();
      const rect=await target.boundingBox();
      expect(rect.x).toBeGreaterThanOrEqual(box.x);
      expect(rect.x+rect.width).toBeLessThanOrEqual(box.x+box.width+1);
    }
    await page.screenshot({path:`/private/tmp/presentation-toolbar-${width}.png`});
  });
}

test('editing tools keep readable labels and full hit areas across layout boundaries', async ({ page }) => {
  await open(page);
  const bar = page.locator('.presentation-control-bar');
  for (const width of [1470, 1320, 1301, 1300, 1201, 1200, 911, 910, 857, 819, 818, 761, 760, 501, 500, 390, 371, 320]) {
    await page.setViewportSize({ width, height: 763 });
    const metrics = await bar.evaluate(el => {
      const buttons = [...el.querySelectorAll('[data-presentation-text-toolbar] .presentation-keynote-tool, .presentation-pass-controls .presentation-command-icon, .presentation-control-actions button')];
      const bounds = el.getBoundingClientRect();
      const brand = el.querySelector('.presentation-control-brand').getBoundingClientRect();
      const invalid = buttons.filter(button => {
        const rect = button.getBoundingClientRect();
        const text = (button.lastElementChild || button).getBoundingClientRect();
        const overlaps = other => other.left < rect.right - 1 && other.right > rect.left + 1
          && other.top < rect.bottom - 1 && other.bottom > rect.top + 1;
        return rect.width < 43.9 || rect.height < 43.9 || text.height < 11
          || text.left < rect.left || text.right > rect.right || text.bottom > rect.bottom
          || rect.left < bounds.left || rect.right > bounds.right || overlaps(brand)
          || buttons.some(item => item !== button && overlaps(item.getBoundingClientRect()));
      });
      return { invalid: invalid.map(b => b.textContent.trim()), count: buttons.length, height: bounds.height };
    });
    expect(metrics.invalid, String(width)).toEqual([]);
    expect(metrics.count).toBe(17);
    if (width === 1470) expect(metrics.height).toBeLessThanOrEqual(68);
  }
});

test('meeting controls support keyboard navigation, typed dates and resizing an open calendar', async ({ page }) => {
  await open(page);
  const actions = page.getByRole('group', { name: 'Meeting controls' });
  const date = actions.getByRole('button', { name: 'Open calendar', exact: true });
  const present = actions.getByRole('button', { name: 'Start fullscreen', exact: true });
  const display = actions.getByRole('button', { name: 'Presenter Display', exact: true });
  await expect(present).toHaveText('Present');
  await expect(display).toHaveText('2 screens');
  await date.press('ArrowRight');
  await expect(present).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(display).toBeFocused();
  await page.keyboard.press('Home');
  await expect(date).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const calendar = page.getByRole('dialog', { name: 'Choose presentation date' });
  await expect(calendar).toBeVisible();
  await page.setViewportSize({ width: 320, height: 560 });
  await expect.poll(() => calendar.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight
      && el.scrollWidth <= el.clientWidth;
  })).toBe(true);
  const jump = calendar.getByLabel('Jump to date');
  await jump.fill('2026-09-30');
  await jump.press('Escape');
  await expect(date).toHaveText('Thu 3 Dec 2026');
  await date.locator('#presentationDateLabel').click();
  await jump.fill('2026-09-30');
  await jump.press('Enter');
  await expect(date).toHaveText(/Wed 30 Sept? 2026/);
  await expect(date).toBeFocused();
  await date.click();
  await page.keyboard.press('PageDown');
  await expect(calendar.locator('[data-calendar-day="2026-10-30"]')).toBeFocused();
  await calendar.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(date).toHaveText('Thu 3 Dec 2026');
});

test('slide finder matches the full title immediately after editing', async ({ page }) => {
  await open(page);
  await page.locator('[data-presentation-goto="1"]').click();
  const title = 'Breaking their press on the right';
  await page.getByLabel('Info slide title').fill(title);
  await page.locator('[data-slide-jump]').click();
  await page.getByRole('searchbox', { name: 'Find a slide' }).fill('on the right');
  const match = page.locator('.presentation-slide-results button:visible');
  await expect(match).toContainText(title);
  await match.click();
  await expect(page.getByLabel('Info slide title')).toHaveValue(title);
});

test('editing keys skip disabled history, respect search input and keep the active tool distinct', async ({ page }) => {
  await open(page);
  const toolbar = page.locator('[data-presentation-text-toolbar]');
  const tool = label => toolbar.getByLabel(label, { exact: true });
  const shape = tool('Shape');
  const color = () => shape.evaluate(el => getComputedStyle(el).backgroundColor);
  const original = await color();
  await tool('Add text box').press('ArrowLeft');
  await expect(tool('Style')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tool('Add text box')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(shape).toBeFocused();
  await shape.hover();
  await page.keyboard.press('ArrowDown');
  const search = toolbar.locator('[data-presentation-shape-menu] [data-presentation-asset-search]');
  await expect(search).toBeFocused();
  await expect.poll(color).toBe('rgb(28, 60, 52)');
  await search.fill('rect');
  await search.press('ArrowLeft');
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(shape).toBeFocused();
  await shape.press('Enter');
  await toolbar.locator('[data-presentation-shape-menu] [data-presentation-add-shape]').first().click();
  await expect.poll(color).toBe('rgb(28, 60, 52)');
  await page.keyboard.press('Escape');
  await expect.poll(color).toBe(original);
  await expect(page.locator('.presentation-slide-cover')).toBeVisible();
});

test('slide commands navigate together and reflect the theme without losing a pending note', async ({ page }) => {
  await open(page);
  await page.locator('[data-presentation-goto="1"]').click();
  const note = 'Keep the back line compact';
  const body = page.locator('.presentation-info-body');
  await body.fill(note);
  const group = page.getByRole('group', { name: 'Slide commands', exact: true });
  const commands = group.locator('.presentation-command-icon');
  await expect(commands).toHaveText(['Insert', 'Theme', 'New slide', 'More']);
  await commands.first().press('ArrowDown');
  await expect(group.getByRole('button', { name: 'Text', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowRight');
  const theme = commands.nth(1);
  await expect(theme).toBeFocused();
  const sample = () => theme.evaluate(el => el.style.getPropertyValue('--sample-bg'));
  const original = await sample();
  await theme.press('ArrowDown');
  await group.getByRole('button', { name: 'Dark', exact: true }).click();
  await group.locator('[data-presentation-theme-preset]:visible').first().click();
  expect(await sample()).not.toBe(original);
  expect(await sample()).toBe(await page.locator('.presentation-slide').evaluate(el => el.style.getPropertyValue('--presentation-slide-bg')));
  await page.keyboard.press('Escape');
  await page.keyboard.press('End');
  await expect(commands.last()).toBeFocused();
  await page.locator('[data-presentation-goto="0"]').click();
  await page.locator('[data-presentation-goto="1"]').click();
  await expect(body).toHaveValue(note);
});

test('canceling New slide returns to the visible control that launched it', async ({page}) => {
  await open(page);
  const more = page.getByLabel('Slide actions', { exact: true });
  const create = page.getByLabel('Choose new slide layout', { exact: true });
  const dialog = page.getByRole('dialog', { name: 'New slide' });
  await more.press('Enter');
  await page.getByRole('group', { name: 'Slide tools' }).getByRole('button', { name: 'New slide' }).press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await create.click();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(create).toBeFocused();
});

test('slide actions duplicate the current slide without requiring a text selection; visible history restores deletion', async ({page}) => {
  await open(page);
  await page.locator('[data-presentation-goto="1"]').click();
  const before = await slides(page);
  await page.getByLabel('Slide actions',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Duplicate slide',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Duplicate slide',exact:true}).click();
  const duplicate=(await slides(page)).at(-1);
  expect(duplicate.title).toBe('Team Information Copy');
  expect(duplicate.body).toBe(before[0].body);
  const order=await page.evaluate(()=>window.controller.getDeckForDate().slideOrder);
  expect(order[order.indexOf(before[0].id)+1]).toBe(duplicate.id);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  expect((await slides(page)).map(slide=>slide.id)).toEqual(before.map(slide=>slide.id));
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  expect((await slides(page)).at(-1).id).toBe(duplicate.id);
  await page.getByLabel('Slide actions',{exact:true}).click();
  await page.locator('[data-presentation-delete-slide]').click();
  expect((await slides(page)).map(slide=>slide.id)).not.toContain(duplicate.id);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  expect((await slides(page)).map(slide=>slide.id)).toContain(duplicate.id);
});

test('history buttons commit pending text before undo and preserve an unsaved draft if commit fails', async ({page}) => {
  await open(page);
  await page.locator('[data-presentation-goto="1"]').click();
  const body=page.locator('.presentation-info-body');
  const original=await body.inputValue();
  await body.fill('Keep the whole change');
  await expect(page.getByRole('button',{name:'Undo',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(body).toHaveValue(original);
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await expect(body).toHaveValue('Keep the whole change');
  await body.fill('Recover this draft');
  await page.evaluate(()=>{window.failWrite=true;});
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(body).toHaveValue('Recover this draft');
  await expect(page.locator('[data-presentation-recovered-text]')).toHaveValue('Recover this draft');
});

for (const width of [1418, 390]) {
  test(`Slide tools explain fixed slides and keep custom actions usable at ${width}px`, async ({page}) => {
    await open(page, {width, height:754});
    await page.getByLabel('Slide actions',{exact:true}).click();
    const panel=page.getByRole('group',{name:'Slide tools',exact:true});
    await expect(panel.locator('.presentation-slide-identity')).toHaveCount(0);
    await expect(panel).toContainText('generated from the meeting');
    await expect(panel.getByRole('button',{name:'Duplicate slide',exact:true})).toHaveCount(0);
    await expect(panel.getByRole('button',{name:'Delete slide',exact:true})).toHaveCount(0);
    await panel.getByRole('button',{name:'New slide',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'New slide'})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.locator('[data-presentation-goto="1"]').click();
    await page.getByLabel('Slide actions',{exact:true}).click();
    await expect(panel.locator('.presentation-slide-identity')).toHaveCount(0);
    await expect(panel.getByRole('button',{name:'Duplicate slide',exact:true})).toBeEnabled();
    await expect(panel.getByRole('button',{name:'Delete slide',exact:true})).toBeEnabled();
    const bounds=await panel.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y+bounds.height).toBeLessThanOrEqual(754);
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await page.screenshot({path:`/private/tmp/slide-tools-${width}.png`});
  });
}

test('Slide copy retains destination, validates dates and recovers after a failed write without losing the original', async ({page}) => {
  await open(page);
  await page.locator('[data-presentation-goto="1"]').click();
  await page.locator('.presentation-info-body').fill('Original coaching note');
  await page.getByLabel('Slide actions',{exact:true}).click();
  const date=page.getByLabel('Destination date',{exact:true});
  const copy=page.getByRole('button',{name:'Copy and open meeting',exact:true});
  await date.fill('2026-12-03'); await copy.click();
  expect(await date.evaluate(el=>el.validationMessage)).toContain('different date');
  await date.fill('2026-12-07');
  expect(await date.evaluate(el=>el.validity.valid)).toBe(true);
  await page.evaluate(()=>window.controller.render());
  await page.getByLabel('Slide actions',{exact:true}).click();
  await expect(date).toHaveValue('2026-12-07');
  await page.evaluate(()=>{window.failWrite=true;});
  await copy.click();
  await expect(page.locator('[data-presentation-slide-action-error]')).toContainText('could not be saved');
  await expect(date).toHaveValue('2026-12-07');
  expect((await slides(page))[0].body).toBe('Original coaching note');
  await page.evaluate(()=>{window.failWrite=false;});
  await copy.click();
  await expect(page.locator('.presentation-info-body')).toHaveValue('Original coaching note');
  const source=await page.evaluate(()=>window.controller.getDeckForDate('2026-12-03'));
  const target=await page.evaluate(()=>window.controller.getDeckForDate('2026-12-07'));
  expect(source.infoSlides[0].body).toBe('Original coaching note');
  const copied=target.infoSlides.find(slide=>slide.body==='Original coaching note');
  expect(copied.id).not.toBe(source.infoSlides[0].id);
  await page.locator('.presentation-info-body').fill('Independent target note');
  await page.getByLabel('Slide actions',{exact:true}).click();
  expect((await page.evaluate(()=>window.controller.getDeckForDate('2026-12-03'))).infoSlides[0].body).toBe('Original coaching note');
  await open(page);
  await page.evaluate(()=>window.controller.open('2026-12-07'));
  expect((await slides(page)).find(slide=>slide.id===copied.id).body).toBe('Independent target note');
});

test('failed duplicate and delete actions keep the source and offer a visible retry', async ({page}) => {
  await open(page);
  await page.locator('[data-presentation-goto="1"]').click();
  const before=await slides(page);
  await page.getByLabel('Slide actions',{exact:true}).click();
  await page.evaluate(()=>{window.failWrite=true;});
  for (const label of ['Duplicate slide','Delete slide']) {
    await page.getByRole('button',{name:label,exact:true}).click();
    await expect(page.locator('[data-presentation-slide-action-error]')).toContainText('could not be saved');
    expect(await slides(page)).toEqual(before);
  }
  await page.evaluate(()=>{window.failWrite=false;});
  await page.getByRole('button',{name:'Duplicate slide',exact:true}).click();
  expect(await slides(page)).toHaveLength(before.length+1);
});
