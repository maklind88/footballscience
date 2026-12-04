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

const menu = page => page.locator('[data-presentation-color-menu]');
const color = page => page.locator('.presentation-color-library');
const saved = page => page.evaluate(()=>window.controller.getDeckForDate());

test('text palette preserves copy, stays open, supports HEX and survives undo and reload', async ({page})=>{
  await open(page);
  const title = page.getByRole('textbox',{name:'Cover title',exact:true});
  await title.fill('Important meeting');
  await page.getByLabel('Color',{exact:true}).click();
  await expect(color(page).locator('[data-color-channel="text"]')).toHaveAttribute('aria-pressed','true');
  await expect(color(page).locator('[data-color-channel="fill"]')).toBeHidden();
  await color(page).getByRole('button',{name:'Red #ef4444',exact:true}).click();
  await expect(menu(page)).toHaveAttribute('open','');
  await expect(title).toHaveText('Important meeting');
  expect((await saved(page)).textFieldStyles.cover['cover.title'].textColor).toBe('#ef4444');
  await color(page).getByLabel('HEX color',{exact:true}).fill('2563eb');
  await color(page).getByLabel('HEX color',{exact:true}).press('Enter');
  expect((await saved(page)).textFieldStyles.cover['cover.title'].textColor).toBe('#2563eb');
  await color(page).getByLabel('HEX color',{exact:true}).fill('xyz');
  await color(page).getByRole('button',{name:'Apply HEX color'}).click();
  await expect(color(page).getByRole('status')).toContainText('Enter a HEX color');
  expect((await saved(page)).textFieldStyles.cover['cover.title'].textColor).toBe('#2563eb');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  expect((await saved(page)).textFieldStyles.cover['cover.title'].textColor).toBe('#ef4444');
  await open(page);
  await expect(title).toHaveText('Important meeting');
  await expect(title).toHaveCSS('color','rgb(239, 68, 68)');
});

test('shape fill, outline and slide background target independent saved properties',async({page})=>{
  await open(page);
  await page.getByLabel('Symbol',{exact:true}).click();
  await page.getByRole('group',{name:'Symbol tools',exact:true}).getByLabel('Insert Football',{exact:true}).click();
  await page.getByLabel('Color',{exact:true}).click();
  await expect(color(page).locator('[data-color-channel="text"]')).toBeHidden();
  await color(page).getByRole('button',{name:'Blue #3b82f6',exact:true}).click();
  await color(page).locator('[data-color-channel="line"]').click();
  await color(page).getByRole('button',{name:'Black #000000',exact:true}).click();
  await color(page).locator('[data-color-channel="background"]').click();
  await color(page).getByRole('button',{name:'Mist #f1f5f9',exact:true}).click();
  const deck = await saved(page);
  expect(deck.shapes.cover[0]).toMatchObject({fillColor:'#3b82f6',strokeColor:'#000000'});
  expect(deck.slideStyles.cover.backgroundColor).toBe('#f1f5f9');
  await page.locator('[data-presentation-goto="1"]').click();
  await page.locator('[data-presentation-goto="0"]').click();
  await open(page);
  expect((await saved(page)).shapes.cover).toEqual(deck.shapes.cover);
  expect((await saved(page)).slideStyles.cover).toEqual(deck.slideStyles.cover);
});

test('failed color save reports failure and successful retry preserves the selected object',async({page})=>{
  await open(page);
  await page.getByRole('textbox',{name:'Cover title',exact:true}).click();
  await page.getByLabel('Color',{exact:true}).click();
  await page.evaluate(()=>window.failWrite=true);
  await color(page).getByRole('button',{name:'Blue #3b82f6',exact:true}).click();
  await expect(color(page).getByRole('status')).toContainText('could not be saved');
  await page.evaluate(()=>window.failWrite=false);
  await color(page).getByRole('button',{name:'Blue #3b82f6',exact:true}).click();
  await expect(color(page).locator('[data-color-status]')).toBeEmpty();
  expect((await saved(page)).textFieldStyles.cover['cover.title'].textColor).toBe('#3b82f6');
});

for(const width of [1418,390]) {
  test(`color palette fits and native picker works at ${width}px`,async({page})=>{
    await open(page,{width,height:754});
    await page.getByLabel('Color',{exact:true}).click();
    await expect(color(page).locator('[data-color-channel]:visible')).toHaveCount(1);
    await expect(color(page).locator('[data-color-choice]')).toHaveCount(36);
    await color(page).getByLabel('Slide background color',{exact:true}).fill('#123456');
    await expect(color(page).getByLabel('HEX color',{exact:true})).toHaveValue('#123456');
    await expect(menu(page)).toHaveAttribute('open','');
    const bounds = await menu(page).getByRole('group',{name:'Color tools',exact:true}).boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y+bounds.height).toBeLessThanOrEqual(755);
    const chip = await color(page).locator('[data-color-choice]').first().boundingBox();
    expect(chip.width).toBeGreaterThan(24);
    await page.screenshot({path:`/private/tmp/color-panel-${width}.png`});
    await page.keyboard.press('Escape');
    await expect(menu(page)).not.toHaveAttribute('open','');
  });
}
