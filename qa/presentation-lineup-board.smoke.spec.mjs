import { test, expect } from '@playwright/test';
import {lineupBoardFormations, remapLineupBoard} from '../src/modules/presentation-mode/presentation-lineup-formations.mjs';
import {normalizeLineupBoard} from '../src/modules/presentation-mode/presentation-lineup-board.mjs';
async function open(page, viewport = {width:1414,height:763}) {
  await page.setViewportSize(viewport);
  await page.route('**/lineup-harness', r => r.fulfill({contentType:'text/html',body:'<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>'}));
  await page.route('**/lineup-photo.svg', r => r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="220"><rect width="160" height="220" fill="#dde8ee"/><ellipse cx="80" cy="72" rx="32" ry="40" fill="#b88162"/><path d="M20 220v-50q60-60 120 0v50" fill="#203c65"/><path d="M48 60q-6-55 32-44q44-3 32 45q-15-22-30-25z" fill="#46382f"/></svg>'}));
  await page.goto('/lineup-harness');
  await page.evaluate(async () => {
    const {createPresentationModeController,createPresentationModeRenderer} = await import('/src/modules/presentation-mode/index.mjs');
    window.profiles = {players:Array.from({length:24}, (_,i)=>({id:`p${i+1}`, name:['Kailen Sheridan','Madison White','Molly Pritchard','Dani Weatherholt','Ella Hase','Feli Rauch','Ashley Sanchez','Denise O’Sullivan','Ryan Williams','Manaka Matsukubo','Jaedyn Shaw'][i%11]+(i>=11?' II':''),countsInSquad:true,rosterType:'squad',photoUrl:i===23?'':'/lineup-photo.svg'})).concat([{id:'guest',name:'Guest',countsInSquad:false,photoUrl:'/lineup-photo.svg'}])};
    window.controller=createPresentationModeController({documentRef:document,win:window,renderer:createPresentationModeRenderer(),getTodayValue:()=> '2026-11-06',getPlayerProfilesState:()=>window.profiles,
      readJson:(key,fallback)=>JSON.parse(localStorage.getItem(key)||'null')||fallback,writeJson:(key,value)=>{if(window.failWrite) throw new Error('Storage unavailable');localStorage.setItem(key,JSON.stringify(value));},isEditableTarget:e=>Boolean(e.closest('input,textarea,select,[contenteditable=true]'))});
    window.controller.bindInteractions();window.controller.open('2026-11-06');
    if (!window.controller.getDeckForDate().infoSlides.some(s=>s.id==='teams-test')) {
      window.controller.writeDeckForDate('2026-11-06',d=>({...d,infoSlides:[...d.infoSlides,{id:'teams-test',layout:'bullets',title:'Teams',body:''}],slideOrder:[...window.controller.buildModel().slides.map(s=>s.id),'teams-test']}));window.controller.render();
    }
  });
  await page.locator('[data-presentation-goto]').last().click();
}
async function insert(page, count=2) {
  await page.locator('[data-presentation-players-menu] > summary').click();
  await page.locator(`[data-lineup-insert="${count}"]`).click();
}
const board = page => page.locator('.presentation-lineup-board');
const assignments = page => page.evaluate(()=>window.controller.getDeckForDate().textBoxes['teams-test'].map(b=>b.lineup));
async function choose(page, id) { await page.locator(`[data-lineup-player="${id}"]`).click(); }

test('two lineups fill quickly, swap positions, retain references and persist through undo, slide navigation and reload',async({page})=>{
  await open(page);await insert(page);
  await expect(board(page)).toHaveCount(2);
  const heading=await page.locator('.presentation-info-title').boundingBox();
  expect((await board(page).first().boundingBox()).y).toBeGreaterThan(heading.y+heading.height);
  await expect(board(page).first().locator('[data-lineup-slot]')).toHaveCount(11);
  await board(page).first().locator('[data-lineup-slot="gk"]').click();
  await expect(page.locator('[data-lineup-player="guest"]')).toHaveCount(0);
  await page.screenshot({path:'/private/tmp/presentation-lineup-selection.png'});
  for(let i=1;i<=11;i++) await choose(page,`p${i}`);
  await expect(page.locator('[data-lineup-picker]')).toHaveCount(0);
  await board(page).nth(1).locator('[data-lineup-slot="gk"]').click();
  const pickerRect=await page.locator('[data-lineup-picker]').boundingBox();
  expect(pickerRect.x+pickerRect.width).toBeLessThan((await board(page).nth(1).boundingBox()).x);
  for(let i=12;i<=22;i++) await choose(page,`p${i}`);
  await expect(page.locator('[data-lineup-picker]')).toHaveCount(0);
  expect((await assignments(page)).map(x=>Object.keys(x).length)).toEqual([11,11]);
  const before = await assignments(page);
  await board(page).first().locator('[data-lineup-slot="gk"]').click();await choose(page,'p2');
  expect((await assignments(page))[0]).toMatchObject({gk:'p2',lb:'p1'});
  await page.keyboard.press('ControlOrMeta+z');
  expect(await assignments(page)).toEqual(before);
  await page.locator('[data-presentation-goto="0"]').click();await page.locator('[data-presentation-goto]').last().click();
  expect(await assignments(page)).toEqual(before);
  await open(page);expect(await assignments(page)).toEqual(before);
  await page.screenshot({path:'/private/tmp/presentation-two-lineups.png'});
  // Profile changes are read-only inputs; saved assignments keep their stable IDs.
  await page.evaluate(()=>{window.profiles.players[0].name='Updated name';window.controller.render();});
  await expect(board(page).first().locator('[data-lineup-slot="gk"]')).toHaveAttribute('title','Updated name');
  expect(await assignments(page)).toEqual(before);
  await page.locator('[data-presentation-start]').click();
  await expect(board(page).locator('button')).toHaveCount(0);
  expect(await assignments(page)).toEqual(before);
});

test('clear, missing photo, search, native text keys, deletion and undo keep other positions intact',async({page})=>{
  await open(page);await insert(page,1);
  await board(page).locator('[data-lineup-slot="gk"]').click();
  const search=page.locator('[data-lineup-search]');
  await search.fill('Kailen');await search.press('Backspace');
  await expect(board(page)).toHaveCount(1);
  await expect(page.locator('[data-lineup-player]:visible')).toHaveCount(3);
  await search.fill('unmatchable');await expect(page.locator('[data-lineup-no-results]')).toBeVisible();
  await search.fill('');await choose(page,'p24');
  await page.keyboard.press('Escape');
  await expect(board(page).locator('[data-lineup-slot="gk"] img')).toHaveCount(0);
  expect((await assignments(page))[0].gk).toBe('p24');
  await board(page).locator('[data-lineup-slot="gk"]').click();
  await page.locator('[data-lineup-clear]').click();await page.keyboard.press('Escape');
  expect((await assignments(page))[0]).toEqual({});
  await page.keyboard.press('ControlOrMeta+z');
  expect((await assignments(page))[0].gk).toBe('p24');
  await page.getByRole('button',{name:'Delete selected object',exact:true}).click();
  await expect(board(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(board(page)).toHaveCount(1);
  expect((await assignments(page))[0].gk).toBe('p24');
  await open(page);expect((await assignments(page))[0].gk).toBe('p24');
});

for(const viewport of [{width:1414,height:763},{width:1024,height:768},{width:390,height:844}]) {
  test(`lineups scale without overlapping circles or pitch bounds at ${viewport.width}px`,async({page})=>{
    await open(page,viewport);await insert(page);
    for (const formation of ['4-3-3','4-2-3-1','4-4-2','3-5-2','3-4-3','4-1-4-1']) {
    await board(page).first().getByLabel('Blue formation', {exact:true}).selectOption(formation);
    await board(page).nth(1).getByLabel('Red formation', {exact:true}).selectOption(formation);
    const geometry=await board(page).evaluateAll(boards=>boards.map(b=>{
      const rect=b.getBoundingClientRect();
      const slots=[...b.querySelectorAll('.presentation-lineup-board-avatar')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,radius:getComputedStyle(e).borderRadius};});
      return{x:rect.x,y:rect.y,w:rect.width,h:rect.height,slots};
    }));
    expect(geometry[0].x+geometry[0].w).toBeLessThan(geometry[1].x);
    for(const b of geometry) for(const [i,s] of b.slots.entries()) {
      expect(Math.abs(s.w-s.h)).toBeLessThan(1);expect(s.radius).toBe('50%');
      expect(s.x).toBeGreaterThanOrEqual(b.x);expect(s.x+s.w).toBeLessThanOrEqual(b.x+b.w+1);
      expect(s.y).toBeGreaterThanOrEqual(b.y);expect(s.y+s.h).toBeLessThanOrEqual(b.y+b.h+1);
      for(const t of b.slots.slice(i+1)) expect(s.x+s.w<=t.x||t.x+t.w<=s.x||s.y+s.h<=t.y||t.y+t.h<=s.y).toBe(true);
    }
    }
  });
}

test('a long squad picker has separated circular cards, and an individual portrait remains circular',async({page})=>{
  await open(page);await page.locator('[data-presentation-players-menu] > summary').click();
  const cards=page.locator('[data-presentation-insert-player]');
  await expect(cards).toHaveCount(24);
  const a=await cards.nth(0).boundingBox(), b=await cards.nth(3).boundingBox();
  expect(a.y+a.height).toBeLessThan(b.y);
  await expect(cards.first().locator('img')).toHaveCSS('border-radius','50%');
  await page.screenshot({path:'/private/tmp/presentation-lineup-picker.png'});
  await cards.first().click();
  const photo=page.locator('.is-player-portrait .presentation-local-media-box');
  const bounds=await photo.boundingBox();expect(Math.abs(bounds.width-bounds.height)).toBeLessThan(1);
  await expect(photo).toHaveCSS('border-radius','50%');
});

test('a failed save keeps the selected position open and announces failure before a successful retry',async({page})=>{
  await open(page);await insert(page,1);
  await board(page).locator('[data-lineup-slot="gk"]').click();
  await page.evaluate(()=>window.failWrite=true);
  await choose(page,'p1');
  await expect(page.locator('[data-lineup-save-status]')).toContainText('could not be saved');
  expect((await assignments(page))[0]).toEqual({});
  await expect(page.locator('[data-lineup-picker] h2')).toContainText('GK');
  await page.evaluate(()=>window.failWrite=false);await choose(page,'p1');
  expect((await assignments(page))[0].gk).toBe('p1');
  await page.keyboard.press('Escape');await open(page);
  expect((await assignments(page))[0].gk).toBe('p1');
});

test('lineup movement and proportional resize persist, and copies retain assignments and click animations',async({page})=>{
  await open(page);await insert(page,1);
  await board(page).locator('[data-lineup-slot="gk"]').click();await choose(page,'p1');await page.keyboard.press('Escape');
  const shell=page.locator('.presentation-free-text-box-shell.is-lineup');
  const before=await shell.boundingBox();
  const header=await board(page).locator('header').boundingBox();
  await page.mouse.move(header.x+header.width/2,header.y+header.height/2);await page.mouse.down();await page.mouse.move(header.x+header.width/2+35,header.y+header.height/2-20,{steps:4});await page.mouse.up();
  expect((await shell.boundingBox()).x).toBeGreaterThan(before.x+20);
  const handle=shell.locator('[data-presentation-resize-text-box][data-presentation-resize-axis="se"]');
  const h=await handle.boundingBox();
  await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(h.x-70,h.y-12,{steps:5});await page.mouse.up();
  const after=await shell.boundingBox();
  expect(after.width).toBeLessThan(before.width);expect(after.width/after.height).toBeCloseTo(before.width/before.height,1);
  await page.locator('[data-presentation-motion-menu] > summary').click();await page.locator('[data-motion-add="fade-in"]').click();
  await board(page).locator('header').click({button:'right'});await page.locator('[data-presentation-context-action="duplicate-object"]').click();
  await expect(board(page)).toHaveCount(2);
  const source=await page.evaluate(()=>window.controller.buildModel().slides[window.controller.buildModel().slideIndex]);
  expect(source.textBoxes.every(b=>b.lineup.gk==='p1')).toBe(true);
  const copied=await page.evaluate(()=>window.controller.copyActiveSlideToDate('2026-11-07'));
  expect(copied.ok).toBe(true);
  const saved=await page.evaluate(()=>window.controller.getDeckForDate());
  expect(saved.textBoxes[copied.copiedSlideId]).toEqual(source.textBoxes);
  expect(saved.textFieldStyles[copied.copiedSlideId]).toEqual(source.textFieldStyles);
  await page.locator('[data-presentation-start]').click();
  await expect(page.locator('.is-lineup').first()).toHaveCSS('opacity','0');
  await page.keyboard.press('ArrowRight');
  await expect.poll(()=>page.locator('.is-lineup').evaluateAll(els=>els.filter(e=>getComputedStyle(e).opacity==='1').length)).toBe(1);
  await page.keyboard.press('ArrowRight');
  await expect.poll(()=>page.locator('.is-lineup').evaluateAll(els=>els.filter(e=>getComputedStyle(e).opacity==='1').length)).toBe(2);
});

test('bib colors default to Blue and Red and persist independently with undo and save failure feedback',async({page})=>{
  await open(page);await insert(page);
  const colors=page.locator('[data-lineup-color]');
  await expect(colors.nth(0)).toHaveValue('Blue');await expect(colors.nth(1)).toHaveValue('Red');
  await colors.first().selectOption('Green');
  await expect(colors.first()).toHaveValue('Green');await expect(colors.nth(1)).toHaveValue('Red');
  await page.keyboard.press('ControlOrMeta+z');await expect(colors.first()).toHaveValue('Blue');
  await colors.first().selectOption('Yellow');
  await open(page);await expect(colors.first()).toHaveValue('Yellow');await expect(colors.nth(1)).toHaveValue('Red');
  await page.evaluate(()=>window.failWrite=true);await colors.first().selectOption('Orange');
  await expect(colors.first()).toHaveValue('Yellow');await expect(board(page).first().locator('[data-lineup-color-status]')).toContainText('could not be saved');
  await page.evaluate(()=>window.failWrite=false);await colors.first().selectOption('White');
  await board(page).first().locator('[data-lineup-slot="gk"]').click();await expect(page.locator('[data-lineup-picker] header')).toContainText('White');await page.keyboard.press('Escape');
  await page.locator('[data-presentation-start]').click();
  await expect(page.locator('[data-lineup-color]')).toHaveCount(0);
  await expect(board(page).first().locator('header')).toContainText('White');
  await expect(board(page).nth(1).locator('header')).toContainText('Red');
});

for (const width of [1414, 390]) {
  test(`Players library previews, portrait search and empty states work at ${width}px`, async ({page}) => {
    await open(page, {width, height: 844});
    await page.locator('[data-presentation-players-menu] > summary').click();
    const panel = page.getByRole('group', {name: 'Players tools', exact: true});
    await expect(panel.locator('[data-lineup-insert="2"] .pitch-player')).toHaveCount(22);
    await expect(panel.locator('[data-lineup-insert="1"] .pitch-player')).toHaveCount(11);
    const rect = await panel.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(845);
    await expect(panel.locator('[data-presentation-insert-player="guest"]')).toHaveCount(0);
    await expect(panel.locator('[data-presentation-insert-player="p24"]')).toBeDisabled();
    const search = panel.getByRole('searchbox', {name: 'Search players'});
    const icon = await panel.locator('.presentation-player-search-field > svg').boundingBox();
    const input = await search.boundingBox();
    expect(Math.abs((icon.y + icon.height / 2) - (input.y + input.height / 2))).toBeLessThan(2);
    await search.fill('  shéridan ');
    await expect(panel.locator('[data-presentation-insert-player]:visible')).toHaveCount(3);
    await expect(panel.locator('[data-player-result-count]')).toHaveText('3 players');
    await search.fill('no such player');
    await expect(panel.locator('[data-player-no-results]')).toBeVisible();
    await expect(panel.locator('[data-player-result-count]')).toHaveText('0 players');
    await search.fill('');
    await expect(panel.locator('[data-player-no-results]')).toBeHidden();
    await page.screenshot({path:`/private/tmp/players-library-${width}.png`});
    await panel.locator('[data-presentation-insert-player="p1"]').click();
    await expect(page.locator('.is-player-portrait')).toHaveCount(1);
    await open(page, {width, height: 844});
    await expect(page.locator('.is-player-portrait')).toHaveCount(1);
  });
}

test('formation choice drives previews and insertion; changes preserve eleven players, GK, undo and reload', async ({page}) => {
  await open(page);
  await page.locator('[data-presentation-players-menu] > summary').click();
  const picker = page.getByLabel('Lineup formation', {exact:true});
  await expect(picker).toHaveValue('4-3-3');
  await picker.selectOption('4-2-3-1');
  await expect(page.locator('[data-lineup-insert="1"] .pitch-player')).toHaveCount(11);
  const preview = await page.locator('[data-lineup-insert="1"] .pitch-player').evaluateAll(nodes => nodes.map(n => [n.getAttribute('cx'), n.getAttribute('cy')]));
  await page.locator('[data-lineup-insert="2"]').click();
  await expect(board(page).first()).toHaveAttribute('aria-label','Blue 4-2-3-1');
  const actual = await board(page).first().locator('[data-lineup-slot]').evaluateAll(nodes => nodes.map(n => [String(parseFloat(n.style.left)), String(parseFloat(n.style.top)+6)]));
  expect(actual).toEqual(preview);
  await board(page).first().locator('[data-lineup-slot="gk"]').click();
  for (let i=1; i<=11; i++) await choose(page,`p${i}`);
  const before = (await assignments(page))[0];
  for (const formation of ['3-5-2','3-4-3','4-4-2','4-1-4-1','4-3-3']) {
    await board(page).first().getByLabel('Blue formation',{exact:true}).selectOption(formation);
    await expect(board(page).first()).toHaveAttribute('aria-label',`Blue ${formation}`);
    await expect(board(page).nth(1)).toHaveAttribute('aria-label','Red 4-2-3-1');
    const next = (await assignments(page))[0];
    expect(Object.values(next).sort()).toEqual(Object.values(before).sort());
    expect(next.gk).toBe('p1');
    await expect(board(page).first().locator('[data-lineup-slot]')).toHaveCount(11);
  }
  await expect(board(page).first().locator('[data-lineup-slot="dm"]')).toHaveAttribute('style', /top:49%/);
  const final = (await assignments(page))[0];
  await page.keyboard.press('ControlOrMeta+z');
  await expect(board(page).first()).toHaveAttribute('aria-label','Blue 4-1-4-1');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(board(page).first()).toHaveAttribute('aria-label','Blue 4-3-3');
  expect((await assignments(page))[0]).toEqual(final);
  await open(page);
  await expect(board(page).first()).toHaveAttribute('aria-label','Blue 4-3-3');
  expect((await assignments(page))[0]).toEqual(final);
  await page.evaluate(() => window.failWrite = true);
  await board(page).first().getByLabel('Blue formation',{exact:true}).selectOption('3-5-2');
  await expect(board(page).first().getByLabel('Blue formation',{exact:true})).toHaveValue('4-3-3');
  await expect(board(page).first().locator('[data-lineup-color-status]')).toContainText('Formation could not be saved');
  expect((await assignments(page))[0]).toEqual(final);
  await page.evaluate(() => window.failWrite = false);
  await page.locator('[data-presentation-start]').click();
  await expect(page.locator('[data-lineup-formation]')).toHaveCount(0);
  await expect(board(page).first().locator('header')).toContainText('4-3-3');
});


test('every formation transition retains all players and legacy lineups default to 4-3-3', () => {
  expect(normalizeLineupBoard({gk:'keeper', dm:'six', lcm:'left-eight', rcm:'right-eight'})).toEqual({gk:'keeper',dm:'six',lcm:'left-eight',rcm:'right-eight'});
  for (const from of lineupBoardFormations) for (const to of lineupBoardFormations) {
    const before = Object.fromEntries(from.slots.map((slot,i) => [slot.id, `p${i}`]));
    const after = remapLineupBoard(before,from.id,to.id);
    expect(to.slots).toHaveLength(11);
    expect(to.id.split('-').reduce((sum,n) => sum+Number(n), 0)).toBe(10);
    expect(after.gk).toBe(before.gk);
    expect(Object.values(after).sort()).toEqual(Object.values(before).sort());
    expect(JSON.stringify(normalizeLineupBoard(after,to.id))).toBe(JSON.stringify(after));
  }
});

async function dragSlot(page, source, destination) {
  const a = await source.boundingBox(), b = await destination.boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:8});
  await page.mouse.up();
}

test('drag swaps occupied positions with picker open, moves to empty positions, and supports undo and reload', async ({page}) => {
  await open(page); await insert(page,1);
  const slot = id => board(page).locator(`[data-lineup-slot="${id}"]`);
  await slot('gk').click(); await choose(page,'p1'); await choose(page,'p2');
  await expect(page.locator('[data-lineup-picker]')).toBeVisible();
  const bounds = await board(page).boundingBox();
  await dragSlot(page,slot('gk'),slot('lb'));
  expect((await assignments(page))[0]).toEqual({gk:'p2',lb:'p1'});
  await expect(page.locator('[data-lineup-picker]')).toHaveCount(0);
  expect(await board(page).boundingBox()).toEqual(bounds);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await assignments(page))[0]).toEqual({gk:'p1',lb:'p2'});
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect((await assignments(page))[0]).toEqual({gk:'p2',lb:'p1'});
  await dragSlot(page,slot('lb'),slot('st'));
  expect((await assignments(page))[0]).toEqual({gk:'p2',st:'p1'});
  await open(page);
  expect((await assignments(page))[0]).toEqual({gk:'p2',st:'p1'});
});

test('drag cancellation, outside drops, concurrent changes and failed saves never silently replace positions', async ({page}) => {
  await open(page); await insert(page);
  const slot = id => board(page).first().locator(`[data-lineup-slot="${id}"]`);
  await slot('gk').click(); await choose(page,'p1'); await page.keyboard.press('Escape');
  const before = await assignments(page);
  await dragSlot(page,slot('gk'),page.locator('.presentation-control-bar'));
  expect(await assignments(page)).toEqual(before);
  const a=await slot('gk').boundingBox(), b=await slot('st').boundingBox();
  async function start() {
    await page.mouse.move(a.x+a.width/2,a.y+a.height/2); await page.mouse.down();
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:6});
  }
  await start(); await page.keyboard.press('Escape'); await page.mouse.up();
  expect(await assignments(page)).toEqual(before);
  await expect(page.locator('.presentation-lineup-drag-ghost')).toHaveCount(0);
  await start(); await page.dispatchEvent('body','pointercancel',{pointerId:1}); await page.mouse.up();
  expect(await assignments(page)).toEqual(before);
  await start();
  await page.evaluate(() => { window.controller.writeDeckForDate('2026-11-06', d => ({...d, textBoxes:{...d.textBoxes,'teams-test':d.textBoxes['teams-test'].map((box,i)=> i ? box : {...box,lineup:{gk:'p3'}})}})); });
  await page.mouse.up();
  expect((await assignments(page))[0]).toEqual({gk:'p3'});
  await page.evaluate(() => window.controller.render());
  await page.evaluate(() => window.failWrite=true);
  await dragSlot(page,slot('gk'),slot('st'));
  expect((await assignments(page))[0]).toEqual({gk:'p3'});
  await expect(board(page).first().locator('[data-lineup-color-status]')).toContainText('Position change could not be saved');
  await expect(page.locator('.presentation-lineup-drag-ghost')).toHaveCount(0);
});

test('touch drag moves one player without moving the lineup board', async ({page}) => {
  await open(page,{width:390,height:844}); await insert(page,1);
  await board(page).locator('[data-lineup-slot="gk"]').click(); await choose(page,'p1'); await page.keyboard.press('Escape');
  const before=await board(page).boundingBox();
  const a=await board(page).locator('[data-lineup-slot="gk"]').boundingBox();
  const b=await board(page).locator('[data-lineup-slot="st"]').boundingBox();
  const session=await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:a.x+a.width/2,y:a.y+a.height/2}]});
  await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:b.x+b.width/2,y:b.y+b.height/2}]});
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  expect((await assignments(page))[0]).toEqual({st:'p1'});
  expect(await board(page).boundingBox()).toEqual(before);
  await session.detach();
});

test('drag between lineups moves to empty positions and swaps occupied positions atomically', async ({page}) => {
  await open(page); await insert(page);
  const slot = (n,id) => board(page).nth(n).locator(`[data-lineup-slot="${id}"]`);
  await slot(0,'gk').click(); await choose(page,'p1'); await choose(page,'p2'); await page.keyboard.press('Escape');
  await slot(1,'gk').click(); await choose(page,'p3'); await page.keyboard.press('Escape');
  await board(page).nth(1).getByLabel('Red formation',{exact:true}).selectOption('3-5-2');
  const before = await assignments(page);
  await dragSlot(page,slot(0,'gk'),slot(1,'gk'));
  expect(await assignments(page)).toEqual([{gk:'p3',lb:'p2'},{gk:'p1'}]);
  await page.keyboard.press('ControlOrMeta+z'); expect(await assignments(page)).toEqual(before);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await assignments(page)).toEqual([{gk:'p3',lb:'p2'},{gk:'p1'}]);
  await dragSlot(page,slot(0,'lb'),slot(1,'lwb'));
  expect(await assignments(page)).toEqual([{gk:'p3'},{gk:'p1',lwb:'p2'}]);
  await open(page);
  expect(await assignments(page)).toEqual([{gk:'p3'},{gk:'p1',lwb:'p2'}]);
  await page.evaluate(()=>window.failWrite=true);
  await dragSlot(page,slot(0,'gk'),slot(1,'lwb'));
  expect(await assignments(page)).toEqual([{gk:'p3'},{gk:'p1',lwb:'p2'}]);
  await expect(board(page).first().locator('[data-lineup-color-status]')).toContainText('could not be saved');
});

test('cross-lineup drops retain both teams when duplicates or a concurrent destination edit prevent a swap', async ({page}) => {
  await open(page); await insert(page);
  const slot = (n,id) => board(page).nth(n).locator(`[data-lineup-slot="${id}"]`);
  await slot(0,'gk').click(); await choose(page,'p1'); await page.keyboard.press('Escape');
  await slot(1,'gk').click(); await choose(page,'p1'); await choose(page,'p2'); await page.keyboard.press('Escape');
  const before=await assignments(page);
  await dragSlot(page,slot(0,'gk'),slot(1,'lb'));
  expect(await assignments(page)).toEqual(before);
  await expect(board(page).first().locator('[data-lineup-color-status]')).toContainText('already has a position');
  const a=await slot(0,'gk').boundingBox(), b=await slot(1,'st').boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2); await page.mouse.down();
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:6});
  await page.evaluate(() => { window.controller.writeDeckForDate('2026-11-06', d => ({...d, textBoxes:{...d.textBoxes,'teams-test':d.textBoxes['teams-test'].map((box,i)=> i !== 1 ? box : {...box,lineup:{gk:'p3',lb:'p2'}})}})); });
  await page.mouse.up();
  expect(await assignments(page)).toEqual([{gk:'p1'},{gk:'p3',lb:'p2'}]);
});

test('selecting a player supports keyboard swaps and touch-friendly two-click moves on either pitch', async ({page}) => {
  await open(page); await insert(page);
  const slot = (index, id) => board(page).nth(index).locator(`[data-lineup-slot="${id}"]`);
  const count = index => board(page).nth(index).locator('.presentation-lineup-count');
  await expect(count(0)).toHaveText('0/11');
  await slot(0, 'gk').click(); await choose(page, 'p1'); await choose(page, 'p2'); await page.keyboard.press('Escape');
  await slot(1, 'gk').click(); await choose(page, 'p3'); await page.keyboard.press('Escape');
  await expect(count(0)).toHaveText('2/11');
  await slot(0, 'gk').press('Enter');
  await expect(slot(0, 'gk')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Tab');
  await expect(slot(0, 'lb')).toBeFocused();
  await page.keyboard.press('Space');
  expect(await assignments(page)).toEqual([{gk:'p2',lb:'p1'},{gk:'p3'}]);
  await expect(slot(0, 'lb')).toBeFocused();
  await slot(0, 'lb').click(); await slot(1, 'gk').click();
  expect(await assignments(page)).toEqual([{gk:'p2',lb:'p3'},{gk:'p1'}]);
  await expect(page.locator('.presentation-lineup-notice')).toContainText('↔');
  await page.setViewportSize({width:390,height:844});
  await slot(0, 'lb').click(); await slot(1, 'rb').click();
  await expect(count(0)).toHaveText('1/11'); await expect(count(1)).toHaveText('2/11');
  await slot(1,'rb').click(); await page.locator('[data-lineup-expand]').click();
  await expect(page.locator('[data-lineup-search]')).toBeVisible();
  await page.keyboard.press('Escape');
  await open(page);
  expect(await assignments(page)).toEqual([{gk:'p2'},{gk:'p1',rb:'p3'}]);
});

test('two-click transfers can be cancelled and cannot overwrite a concurrent destination edit', async ({page}) => {
  await open(page); await insert(page);
  const source = board(page).first().locator('[data-lineup-slot="gk"]');
  const destination = board(page).last().locator('[data-lineup-slot="rb"]');
  await source.click(); await choose(page, 'p1'); await page.keyboard.press('Escape');
  await source.click(); await page.keyboard.press('Escape');
  await expect(source).toHaveAttribute('aria-pressed','false');
  await source.click();
  await page.evaluate(() => window.controller.writeDeckForDate('2026-11-06', deck => ({
    ...deck, textBoxes: { ...deck.textBoxes, 'teams-test': deck.textBoxes['teams-test'].map((box,i) => i ? {...box,lineup:{rb:'p2'}} : box) }
  })));
  await destination.click();
  await expect(page.locator('.presentation-lineup-notice')).toContainText('Lineup changed');
  expect(await assignments(page)).toEqual([{gk:'p1'},{rb:'p2'}]);
  await source.click(); await page.evaluate(() => window.failWrite=true);
  await destination.click();
  await expect(board(page).first().locator('[data-lineup-color-status]')).toContainText('could not be saved');
  expect(await assignments(page)).toEqual([{gk:'p1'},{rb:'p2'}]);
  await page.evaluate(() => window.failWrite=false); await destination.click();
  expect(await assignments(page)).toEqual([{gk:'p2'},{rb:'p1'}]);
});

test('visible players swap and move with three overlapping boards and repeated bib colors', async ({page}) => {
  await open(page); await insert(page);
  await page.evaluate(() => {
    window.controller.writeDeckForDate('2026-11-06', d => {
      const boards=d.textBoxes['teams-test'];
      return {...d,textBoxes:{...d.textBoxes,'teams-test':[
        {...boards[0],id:'background-lineup',text:'Red',x:22,y:4,width:60,height:84,lineup:{gk:'p4'}},
        {...boards[0],text:'Red',lineup:{gk:'p1',rcb:'p2'}},
        {...boards[1],text:'Blue',lineup:{gk:'p3'}},
      ]}};
    }); window.controller.render();
  });
  const slot=(n,id)=>board(page).nth(n).locator(`[data-lineup-slot="${id}"]`);
  await dragSlot(page,slot(1,'gk'),slot(1,'rcb'));
  expect(await assignments(page)).toEqual([{gk:'p4'},{gk:'p2',rcb:'p1'},{gk:'p3'}]);
  await dragSlot(page,slot(1,'gk'),slot(2,'gk'));
  expect(await assignments(page)).toEqual([{gk:'p4'},{gk:'p3',rcb:'p1'},{gk:'p2'}]);
  await dragSlot(page,slot(1,'rcb'),slot(2,'st'));
  expect(await assignments(page)).toEqual([{gk:'p4'},{gk:'p3'},{gk:'p2',st:'p1'}]);
});
