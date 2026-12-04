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

for (const width of [1418, 390]) {
  test(`asset library search, categories and layout at ${width}px`, async ({page}) => {
    await open(page, {width,height:754});
    await page.getByLabel('Shape',{exact:true}).click();
    const panel=page.getByRole('group',{name:'Shape tools',exact:true});
    await expect(panel.locator('.presentation-menu-header p')).toHaveCount(0);
    await expect(panel.locator('[data-presentation-asset-item]')).toHaveCount(18);
    await panel.getByRole('button',{name:'Directions',exact:true}).click();
    await expect(panel.getByLabel('Draw Circle',{exact:true})).toBeHidden();
    await expect(panel.getByLabel('Draw Curved arrow',{exact:true})).toBeVisible();
    await page.getByLabel('Search shapes',{exact:true}).fill('not-a-shape');
    await expect(panel.getByRole('status')).toHaveText('No matches');
    await page.getByLabel('Search shapes',{exact:true}).fill('pass');
    await expect(panel.getByLabel('Draw Dashed arrow',{exact:true})).toBeVisible();
    await page.getByLabel('Search shapes',{exact:true}).fill('');
    await panel.getByRole('button',{name:'All',exact:true}).click();
    const box=await panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(width);
    expect(box.y+box.height).toBeLessThanOrEqual(754);
    await page.screenshot({path:`/private/tmp/asset-shapes-${width}.png`});
    await page.keyboard.press('Escape');
    await page.getByLabel('Symbol',{exact:true}).click();
    const symbols=page.getByRole('group',{name:'Symbol tools',exact:true});
    await expect(symbols.locator('[data-presentation-asset-item]')).toHaveCount(36);
    await symbols.getByRole('button',{name:'Football',exact:true}).click();
    await page.getByLabel('Search symbols',{exact:true}).fill('boll');
    await expect(symbols.locator('[data-presentation-asset-item]:visible')).toHaveCount(1);
    await expect(symbols.getByLabel('Insert Football',{exact:true})).toBeVisible();
    await page.getByLabel('Search symbols',{exact:true}).fill('');
    await page.screenshot({path:`/private/tmp/asset-symbols-${width}.png`});
  });
}

test('every new vector symbol saves its identity, renders and survives reopening', async ({page}) => {
  await open(page);
  const items = await page.evaluate(async () => (await import('/src/modules/presentation-mode/presentation-asset-catalog.mjs')).vectorSymbols.map(item => item.type));
  for (const type of items) {
    await page.getByLabel('Symbol',{exact:true}).click();
    await page.locator(`[data-presentation-symbol-menu] [data-presentation-insert-vector="${type}"]`).click();
    await expect(page.locator(`.presentation-slide-shape.is-${type} > svg`)).toHaveCount(1);
  }
  const before=await page.evaluate(()=>window.controller.getDeckForDate().shapes);
  expect(Object.values(before).flat()).toHaveLength(16);
  await open(page);
  expect(await page.evaluate(()=>window.controller.getDeckForDate().shapes)).toEqual(before);
  await expect(page.locator('.presentation-slide-shape.is-vector > svg')).toHaveCount(16);
});

test('all added drawing types survive normalization and reload', async ({page}) => {
  await open(page);
  const items=await page.evaluate(async()=> (await import('/src/modules/presentation-mode/presentation-asset-catalog.mjs')).shapeOptions.slice(7).map(item=>item.type));
  for (const [index, type] of items.entries()) {
    await page.getByLabel('Shape',{exact:true}).click();
    await page.locator(`[data-presentation-shape-menu] [data-presentation-add-shape="${type}"]`).click();
    const box=await page.locator('.presentation-slide').boundingBox();
    const x=box.x+box.width*(.05+(index%6)*.15), y=box.y+box.height*(.15+Math.floor(index/6)*.4);
    await page.mouse.move(x,y);
    await page.mouse.down(); await page.mouse.move(x+box.width*.09,y+box.height*.17); await page.mouse.up();
    await expect(page.locator(`.presentation-slide-shape.is-${type} > svg`)).toHaveCount(1);
  }
  const before=await page.evaluate(()=>window.controller.getDeckForDate().shapes);
  expect(Object.values(before).flat().map(item=>item.type)).toEqual(items);
  await open(page);
  expect(await page.evaluate(()=>window.controller.getDeckForDate().shapes)).toEqual(before);
});

test('vector objects can be moved, resized, recolored, deleted and restored', async ({page}) => {
  await open(page);
  await page.getByLabel('Symbol',{exact:true}).click();
  await page.locator('[data-presentation-symbol-menu] [data-presentation-insert-vector="football"]').click();
  const shape=page.locator('.presentation-slide-shape.is-football');
  const before=await shape.boundingBox();
  await page.mouse.move(before.x+before.width/2,before.y+before.height/2); await page.mouse.down();
  await page.mouse.move(before.x+before.width/2+65,before.y+before.height/2+25); await page.mouse.up();
  expect((await shape.boundingBox()).x).toBeGreaterThan(before.x+30);
  const handle=shape.locator('[data-presentation-resize-axis="se"]');
  const hb=await handle.boundingBox();
  await page.mouse.move(hb.x+hb.width/2,hb.y+hb.height/2); await page.mouse.down();
  await page.mouse.move(hb.x+hb.width/2+35,hb.y+hb.height/2+35); await page.mouse.up();
  expect((await shape.boundingBox()).width).toBeGreaterThan(before.width+20);
  await page.getByLabel('Color',{exact:true}).click();
  await page.locator('[data-presentation-active-shape-fill]').fill('#ef4444');
  await page.locator('[data-presentation-active-shape-fill]').dispatchEvent('input');
  await page.keyboard.press('Escape');
  const saved=await page.evaluate(()=>window.controller.getDeckForDate().shapes);
  expect(Object.values(saved).flat()[0].fillColor).toBe('#ef4444');
  await shape.click(); await page.keyboard.press('Delete');
  await expect(shape).toHaveCount(0);
  await page.getByLabel('Undo',{exact:true}).click(); await expect(shape).toHaveCount(1);
  await open(page);
  expect(await page.evaluate(()=>window.controller.getDeckForDate().shapes)).toEqual(saved);
});

test('vector symbols support click builds and destination movement after reload', async ({page}) => {
  await open(page);
  await page.getByLabel('Symbol',{exact:true}).click();
  await page.locator('[data-presentation-symbol-menu] [data-presentation-insert-vector="football"]').click();
  const shape=page.locator('.presentation-slide-shape.is-football');
  await page.getByLabel('Animate',{exact:true}).click();
  await page.locator('[data-motion-add="fade-in"]').click();
  await page.getByLabel('Animate',{exact:true}).click();
  await page.locator('[data-motion-add="move"]').click();
  const box=await shape.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2); await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+100,box.y+box.height/2); await page.mouse.up();
  await page.getByLabel('Animate',{exact:true}).click();
  await page.locator('[data-motion-add="fade-out"]').click();
  const saved=await page.evaluate(()=>window.controller.getDeckForDate());
  expect(Object.values(saved.textFieldStyles).flatMap(styles=>Object.values(styles)).flatMap(style=>style.motion||[]).map(s=>s.effect)).toEqual(['fade-in','move','fade-out']);
  await shape.click({button:'right'});
  await page.locator('[data-presentation-context-action="duplicate-object"]').click();
  await expect(shape).toHaveCount(2);
  expect(await page.evaluate(()=>Object.values(window.controller.getDeckForDate().textFieldStyles).flatMap(styles=>Object.values(styles)).filter(style=>style.motion?.length).length)).toBe(2);
  await page.getByLabel('Undo',{exact:true}).click();
  await expect(shape).toHaveCount(1);
  await shape.click(); await page.getByLabel('Delete selected object',{exact:true}).click();
  await expect(shape).toHaveCount(0);
  expect(await page.evaluate(()=>Object.values(window.controller.getDeckForDate().textFieldStyles).flatMap(styles=>Object.values(styles)).flatMap(style=>style.motion||[]))).toHaveLength(0);
  await page.getByLabel('Undo',{exact:true}).click();
  await open(page);
  expect(await page.evaluate(()=>window.controller.getDeckForDate().textFieldStyles)).toEqual(saved.textFieldStyles);
  await page.getByLabel('Start fullscreen',{exact:true}).click();
  await expect(shape).toBeHidden();
  await page.keyboard.press('ArrowRight'); await expect(shape).toBeVisible();
  const start=await shape.boundingBox();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async()=> (await shape.boundingBox()).x).toBeGreaterThan(start.x+50);
  await page.keyboard.press('ArrowRight'); await expect(shape).toBeHidden();
});
