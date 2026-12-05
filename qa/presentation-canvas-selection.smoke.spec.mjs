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

test('selection stays on one object and stays visually quiet while editing, moving and resizing', async ({page}) => {
  await open(page);
  const title=page.getByLabel('Cover title',{exact:true});
  await page.getByLabel('Symbol',{exact:true}).click();
  await page.locator('[data-presentation-insert-vector="eye"]').click();
  const shape=page.getByRole('button',{name:'Move and resize Eye shape',exact:true});
  await expect(shape).toHaveClass(/is-selected/);
  await title.click();
  await expect(shape).not.toHaveClass(/is-selected/);
  await expect(title).toHaveAttribute('data-presentation-active-text','true');
  const style=await title.evaluate(el=>{const s=getComputedStyle(el);return {background:s.backgroundColor,shadow:s.boxShadow,outline:s.outlineStyle,width:s.outlineWidth};});
  expect(style).toEqual({background:'rgba(0, 0, 0, 0)',shadow:'none',outline:'solid',width:'1px'});
  await shape.click();
  await expect(title).not.toHaveAttribute('data-presentation-active-text','true');
  await expect(shape).toHaveClass(/is-selected/);
  const original=await shape.boundingBox();
  await page.mouse.move(original.x+original.width/2,original.y+original.height/2);
  await page.mouse.down(); await page.mouse.move(original.x+original.width/2+120,original.y+original.height/2-70,{steps:8}); await page.mouse.up();
  const moved=await shape.boundingBox(); expect(moved.x).toBeGreaterThan(original.x+100);
  const corner=shape.locator('[data-presentation-resize-shape][data-presentation-resize-axis="se"]');
  const handle=await corner.boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2); await page.mouse.down();
  await page.mouse.move(handle.x+handle.width/2+35,handle.y+handle.height/2+25,{steps:8}); await page.mouse.up();
  expect((await shape.boundingBox()).width).toBeGreaterThan(moved.width+20);
  await page.mouse.move(30,500);
  expect(await shape.evaluate(el=>getComputedStyle(el).outlineStyle)).toBe('solid');
  expect(await corner.evaluate(el=>getComputedStyle(el,'::after').width)).toBe('6px');
  expect(await corner.evaluate(el=>getComputedStyle(el).boxShadow)).toBe('none');
  await page.screenshot({path:'/private/tmp/presentation-selection-symbol.png'});
  await title.click();
  await page.mouse.move(30,500);
  await page.screenshot({path:'/private/tmp/presentation-selection-text.png'});
  await shape.hover();
  expect(await corner.evaluate(el=>getComputedStyle(el).opacity)).toBe('0');
  await page.getByLabel('Add text box',{exact:true}).click();
  const box=page.locator('.presentation-free-text-box-shell.is-text');
  await expect(box).toHaveClass(/is-selected/);
  expect(await box.locator('.presentation-free-text-box').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await expect(shape).not.toHaveClass(/is-selected/);
});
