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

const panel = page => page.locator('.presentation-style-inspector');
const menu = page => page.locator('[data-presentation-style-menu]');
const saved = page => page.evaluate(()=>window.controller.getDeckForDate());

test('text sizes, size steps and Auto preserve text, stay open and survive undo and reload',async({page})=>{
  await open(page);
  const title=page.getByRole('textbox',{name:'Cover title',exact:true});
  await title.fill('Our plan');
  await page.getByLabel('Style',{exact:true}).click();
  await expect(panel(page).locator('[data-style-text]')).toBeVisible();
  await expect(panel(page).locator('[data-style-shape]')).toBeHidden();
  await panel(page).getByLabel('Text size',{exact:true}).selectOption('56');
  await expect(menu(page)).toHaveAttribute('open','');
  expect((await saved(page)).textFieldStyles.cover['cover.title'].fontSize).toBe('56');
  await panel(page).getByRole('button',{name:'Increase text size'}).click();
  expect((await saved(page)).textFieldStyles.cover['cover.title'].fontSize).toBe('60');
  await panel(page).getByRole('button',{name:'Decrease text size'}).click();
  expect((await saved(page)).textFieldStyles.cover['cover.title'].fontSize).toBe('56');
  await panel(page).getByRole('button',{name:'Use automatic text size'}).click();
  expect((await saved(page)).textFieldStyles.cover?.['cover.title']?.fontSize).toBeUndefined();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  expect((await saved(page)).textFieldStyles.cover['cover.title'].fontSize).toBe('56');
  await open(page);
  await expect(title).toHaveText('Our plan');
  await title.click(); await page.getByLabel('Style',{exact:true}).click();
  await expect(panel(page).getByLabel('Text size',{exact:true})).toHaveValue('56');
});

test('shape opacity supports presets and keyboard slider edits without losing selection',async({page})=>{
  await open(page); await page.getByLabel('Symbol',{exact:true}).click();
  await page.getByRole('group',{name:'Symbol tools',exact:true}).getByLabel('Insert Football',{exact:true}).click();
  await page.getByLabel('Style',{exact:true}).click();
  await expect(panel(page).locator('[data-style-text]')).toBeHidden();
  await panel(page).getByRole('button',{name:'50%',exact:true}).click();
  await expect(page.locator('[data-presentation-shape]')).toHaveCSS('opacity','0.5');
  const slider=panel(page).getByRole('slider',{name:'Shape opacity'});
  await slider.focus(); await slider.press('ArrowRight');
  await expect(slider).toHaveValue('55');
  await expect(panel(page).locator('output')).toHaveText('55%');
  await expect(menu(page)).toHaveAttribute('open','');
  await page.locator('[data-presentation-goto="1"]').click();
  await page.locator('[data-presentation-goto="0"]').click();
  await open(page);
  await expect(page.locator('[data-presentation-shape]')).toHaveCSS('opacity','0.55');
});

test('failed formatting is reported and can be retried without losing text',async({page})=>{
  await open(page); await page.getByRole('textbox',{name:'Cover title',exact:true}).click();
  await page.getByLabel('Style',{exact:true}).click();
  await page.evaluate(()=>window.failWrite=true);
  await panel(page).getByLabel('Text size',{exact:true}).selectOption('88');
  await expect(panel(page).getByRole('status')).toContainText('could not be saved');
  await page.evaluate(()=>window.failWrite=false);
  await panel(page).getByLabel('Text size',{exact:true}).selectOption('88');
  expect((await saved(page)).textFieldStyles.cover['cover.title'].fontSize).toBe('88');
  await expect(panel(page).locator('[data-style-status]')).toBeEmpty();
});

for(const width of [1418,390]) {
  test(`slide appearance and selected-text controls fit at ${width}px`,async({page})=>{
    await open(page,{width,height:754});
    await page.getByLabel('Style',{exact:true}).click();
    await expect(panel(page).locator('[data-style-text]')).toBeHidden();
    await expect(panel(page).locator('[data-style-shape]')).toBeHidden();
    await panel(page).getByLabel('Slide background color',{exact:true}).fill('#123456');
    await panel(page).getByLabel('Slide accent color',{exact:true}).fill('#ef4444');
    await expect(menu(page)).toHaveAttribute('open','');
    await expect(panel(page).locator('.presentation-style-slide-preview')).toHaveCSS('background-color','rgb(18, 52, 86)');
    await expect(panel(page).locator('[data-style-color-value="accentColor"]')).toHaveText('#EF4444');
    await page.screenshot({path:`/private/tmp/style-slide-${width}.png`});
    await page.keyboard.press('Escape');
    await page.getByRole('textbox',{name:'Cover title',exact:true}).click();
    await page.getByLabel('Style',{exact:true}).click();
    await panel(page).getByLabel('Text size',{exact:true}).selectOption('64');
    const bounds=await menu(page).getByRole('group',{name:'Style tools',exact:true}).boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y+bounds.height).toBeLessThanOrEqual(755);
    await page.screenshot({path:`/private/tmp/style-text-${width}.png`});
    expect((await saved(page)).slideStyles.cover).toMatchObject({backgroundColor:'#123456',accentColor:'#ef4444'});
  });
}

test('object settings take priority while slide appearance stays editable across saves', async ({page}) => {
  await open(page);
  await page.getByRole('textbox',{name:'Cover title',exact:true}).click();
  await page.getByLabel('Style',{exact:true}).click();
  const appearance=panel(page).getByRole('button',{name:'Slide appearance',exact:true});
  await expect(appearance).toHaveAttribute('aria-expanded','false');
  await expect(panel(page).getByLabel('Slide background color',{exact:true})).toBeHidden();
  await expect(panel(page).getByLabel('Text size',{exact:true}).locator('option[value=""]')).toHaveText(/Auto · \d+ pt/);
  await appearance.press('Enter');
  await expect(appearance).toHaveAttribute('aria-expanded','true');
  await panel(page).getByLabel('Slide background color',{exact:true}).fill('#ddeeff');
  await expect(appearance).toHaveAttribute('aria-expanded','true');
  await panel(page).getByLabel('Text size',{exact:true}).selectOption('32');
  await expect(appearance).toHaveAttribute('aria-expanded','true');
  await expect(panel(page).getByLabel('Text size',{exact:true})).toHaveValue('32');
  await expect(page.getByRole('textbox',{name:'Cover title',exact:true})).toHaveCSS('font-size','32px');
  await appearance.press('Enter');
  await expect(appearance).toHaveAttribute('aria-expanded','false');
  await panel(page).getByRole('button',{name:'Increase text size',exact:true}).click();
  await expect(appearance).toHaveAttribute('aria-expanded','false');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  expect((await saved(page)).textFieldStyles.cover['cover.title'].fontSize).toBe('32');
  await open(page);
  expect((await saved(page)).slideStyles.cover.backgroundColor).toBe('#ddeeff');
});

test('a free text box renders the requested size instead of silently capping it', async ({page}) => {
  await open(page);
  await page.getByRole('button',{name:'Add text box',exact:true}).click();
  const text=page.getByRole('textbox',{name:'Text box',exact:true});
  await text.fill('Our focus');
  await page.getByLabel('Style',{exact:true}).click();
  await panel(page).getByLabel('Text size',{exact:true}).selectOption('88');
  await expect(text).toHaveCSS('font-size','88px');
  await expect(panel(page).locator('[data-style-overflow]')).toBeVisible();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(text).not.toHaveCSS('font-size','88px');
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await expect(text).toHaveCSS('font-size','88px');
  await open(page);
  await expect(text).toHaveCSS('font-size','88px');
  await expect(text).toHaveText('Our focus');
  await text.click(); await page.getByLabel('Style',{exact:true}).click();
  await panel(page).getByRole('button',{name:'Use automatic text size',exact:true}).click();
  await expect(text).not.toHaveCSS('font-size','88px');
  await expect(panel(page).locator('[data-style-overflow]')).toBeHidden();
});


test('text size, color and fit are one flow and survive undo, slide switching and reload', async ({page}) => {
  await open(page);
  await page.getByRole('button',{name:'Add text box',exact:true}).click();
  const text = page.getByRole('textbox',{name:'Text box',exact:true});
  await text.fill('Our training focus');
  await page.getByLabel('Style',{exact:true}).click();
  await panel(page).getByLabel('Text size',{exact:true}).selectOption('88');
  await panel(page).getByRole('button',{name:'Red text',exact:true}).click();
  await expect(text).toHaveCSS('font-size','88px');
  await expect(text).toHaveCSS('color','rgb(220, 38, 38)');
  await expect(text).toHaveText('Our training focus');
  await panel(page).getByRole('button',{name:'Fit box to text',exact:true}).click();
  await expect(panel(page).locator('[data-style-overflow]')).toBeHidden();
  await expect(text).toHaveCSS('font-size','88px');
  expect(await text.evaluate(el => el.scrollHeight <= el.clientHeight + 2)).toBe(true);
  await panel(page).getByLabel('Text color',{exact:true}).fill('#8844cc');
  await expect(text).toHaveCSS('color','rgb(136, 68, 204)');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(text).toHaveCSS('color','rgb(220, 38, 38)');
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await expect(text).toHaveCSS('color','rgb(136, 68, 204)');
  await page.getByRole('button',{name:'Go to Team Information',exact:true}).click();
  await page.getByRole('button',{name:'Go to Cover',exact:true}).click();
  await expect(text).toHaveCSS('font-size','88px');
  await open(page);
  await expect(text).toHaveText('Our training focus');
  await expect(text).toHaveCSS('color','rgb(136, 68, 204)');
  await expect(text).toHaveCSS('font-size','88px');
  expect(await text.evaluate(el => el.scrollHeight <= el.clientHeight + 2)).toBe(true);
});

test('resizing a formatted text box starts from its selected size', async ({page}) => {
  await open(page);
  await page.getByRole('button',{name:'Add text box',exact:true}).click();
  const text=page.getByRole('textbox',{name:'Text box',exact:true});
  await text.fill('Focus');
  await page.getByLabel('Style',{exact:true}).click();
  await panel(page).getByLabel('Text size',{exact:true}).selectOption('56');
  await page.getByRole('button',{name:'Close Style menu',exact:true}).click();
  const handle=page.locator('.presentation-free-text-box-shell.is-text [data-presentation-resize-axis="se"]');
  const box=await handle.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+30,box.y+box.height/2+20,{steps:5});
  await page.mouse.up();
  const size=await text.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThan(56);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(text).toHaveCSS('font-size','56px');
  await expect(text).toHaveText('Focus');
});
