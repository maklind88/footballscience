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

const panel = page => page.getByRole('group',{name:'Slide theme',exact:true});
const menu = page => page.locator('[data-presentation-theme-menu]');
const saved = page => page.evaluate(()=>window.controller.getDeckForDate());
const themeButton = (page,id) => panel(page).locator(`[data-presentation-theme-preset="${id}"]`);
async function openTheme(page) { await page.getByLabel('Open slide theme picker',{exact:true}).click(); }
async function select(page, theme) {
  await panel(page).getByRole('button',{name:theme.family === 'light' ? 'Light' : 'Dark',exact:true}).click();
  await themeButton(page,theme.value).click();
}
async function themes(page) { return page.evaluate(async()=>{
  const {presentationThemeOptions,getPresentationThemeFamily}=await import('/src/modules/presentation-mode/presentation-mode-themes.mjs');
  return presentationThemeOptions.filter(t=>t.value!=='custom').map(t=>({...t,family:getPresentationThemeFamily(t)}));
}); }
function contrast(a,b) {
  const luminance=hex=>hex.replace('#','').match(/../g).map(c=>parseInt(c,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
  const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}

test('Every preset matches its preview on cover, information and overview, stays open and persists after reload',async({page})=>{
  await open(page);const presets=await themes(page);expect(presets).toHaveLength(10);
  for (const slide of ['Cover','Team Information','Overview']) {
    await page.getByLabel(`Go to ${slide}`,{exact:true}).click();await openTheme(page);
    for(const theme of presets) {
      await select(page,theme);
      await expect(menu(page)).toHaveAttribute('open','');
      await expect(themeButton(page,theme.value)).toHaveAttribute('aria-pressed','true');
      await expect(panel(page).locator('.presentation-theme-current strong')).toHaveText(theme.label);
      const result=await page.locator('.presentation-slide').evaluate(el=>({paint:getComputedStyle(el).backgroundImage,text:getComputedStyle(el).getPropertyValue('--presentation-slide-text').trim(),bg:getComputedStyle(el).getPropertyValue('--presentation-slide-bg').trim(),tint:getComputedStyle(el).getPropertyValue('--presentation-slide-tint').trim()}));
      expect(contrast(result.bg,result.text)).toBeGreaterThanOrEqual(4.5);expect(contrast(result.tint,result.text)).toBeGreaterThanOrEqual(4.5);
      expect(await themeButton(page,theme.value).locator('.presentation-theme-sample').evaluate(el=>getComputedStyle(el).backgroundImage)).toBe(result.paint);
      expect(await themeButton(page,theme.value).locator('strong').evaluate(el=>getComputedStyle(el).color)).toBe('rgb(232, 240, 243)');
    }
    await page.keyboard.press('Escape');
  }
  const before=(await saved(page)).slideStyles;
  await page.getByLabel('Close presentation',{exact:true}).click();await page.evaluate(()=>window.controller.open('2026-12-03'));
  expect((await saved(page)).slideStyles).toEqual(before);
  await open(page);expect((await saved(page)).slideStyles).toEqual(before);
});

test('Custom colors validate HEX, apply as one undo step and explain adjusted text contrast',async({page})=>{
  await open(page);await openTheme(page);const preset=(await themes(page)).find(t=>t.value==='whiteboard');await select(page,preset);
  await panel(page).getByText('Customize colors',{exact:true}).click();
  const before=(await saved(page)).slideStyles;
  await panel(page).getByLabel('Background HEX',{exact:true}).fill('invalid');
  await panel(page).getByRole('button',{name:'Apply colors'}).click();
  await expect(panel(page).getByLabel('Background HEX',{exact:true})).toHaveAttribute('aria-invalid','true');expect((await saved(page)).slideStyles).toEqual(before);
  await panel(page).getByLabel('Background HEX',{exact:true}).fill('#fff');
  await panel(page).getByLabel('Text HEX',{exact:true}).fill('#fff');
  await panel(page).getByLabel('Accent HEX',{exact:true}).fill('#8844cc');
  await panel(page).getByLabel('Tint HEX',{exact:true}).fill('#ddeeff');
  expect((await saved(page)).slideStyles).toEqual(before);
  await expect(panel(page).getByLabel('Slide accent color',{exact:true})).toHaveValue('#8844cc');
  expect(await panel(page).locator('.presentation-theme-custom-preview .presentation-theme-sample').evaluate(el=>el.style.getPropertyValue('--sample-accent'))).toBe('#8844cc');
  await panel(page).getByLabel('Tint HEX',{exact:true}).press('Enter');
  await expect(panel(page).getByRole('status')).toContainText('adjusted');
  await expect(panel(page).locator('.presentation-theme-current strong')).toHaveText('Custom colors');
  await expect(panel(page).locator('[data-presentation-theme-preset][aria-pressed="true"]')).toHaveCount(0);
  const style=(await saved(page)).slideStyles.cover;expect(style).toMatchObject({theme:'custom',backgroundColor:'#ffffff',accentColor:'#8844cc',glowColor:'#ddeeff'});expect(style.textColor).not.toBe('#ffffff');
  await page.getByLabel('Undo',{exact:true}).click();expect((await saved(page)).slideStyles).toEqual(before);
  await page.getByLabel('Redo',{exact:true}).click();expect((await saved(page)).slideStyles.cover).toEqual(style);
  await open(page);expect((await saved(page)).slideStyles.cover).toEqual(style);
});

test('Pending text and red emphasis survive theme changes with readable ink, including after retry and reload',async({page})=>{
  await open(page);const title=page.getByRole('textbox',{name:'Cover title',exact:true});await title.fill('Keep our coaching message');
  await page.getByLabel('Color',{exact:true}).click();await page.getByRole('group',{name:'Color tools',exact:true}).getByLabel('HEX color',{exact:true}).fill('#ef4444');
  await page.getByLabel('Apply HEX color',{exact:true}).click();await page.keyboard.press('Escape');
  await openTheme(page);const dark=(await themes(page)).find(t=>t.value==='blueprint');
  await page.evaluate(()=>window.failWrite=true);await select(page,dark);await expect(panel(page).getByRole('status')).toContainText('could not be saved');
  await expect(title).toHaveText('Keep our coaching message');
  await page.evaluate(()=>window.failWrite=false);await select(page,dark);
  const ink=await title.evaluate(el=>getComputedStyle(el).color);
  const rgb=ink.match(/\d+/g).map(Number);
  expect(rgb[0]).toBeGreaterThan(rgb[1]+50);
  expect(contrast(dark.backgroundColor,'#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join(''))).toBeGreaterThanOrEqual(4.5);
  expect((await saved(page)).textFieldStyles.cover['cover.title'].textColor).toBe('#ef4444');
  await expect(title).toHaveText('Keep our coaching message');
  await expect(menu(page)).toHaveAttribute('open','');
  await open(page);await expect(title).toHaveText('Keep our coaching message');await expect(title).toHaveCSS('color',ink);
});

for(const width of [1418,390]) test(`Theme is usable at ${width}px with light/dark cards and custom colors`,async({page})=>{
  await open(page,{width,height:754});await openTheme(page);
  for(const family of ['light','dark']) {
    await panel(page).getByRole('button',{name:family==='light'?'Light':'Dark',exact:true}).click();
    const cards=panel(page).locator('[data-presentation-theme-preset]:visible');expect(await cards.count()).toBe(family==='light'?4:6);
    for(const card of await cards.all()) {
      const rect=await card.boundingBox();expect(rect.width).toBeGreaterThan(130);
      await expect(card).toBeVisible();
    }
    const close=await panel(page).getByLabel('Close Theme menu',{exact:true}).boundingBox();
    const panelRect=await panel(page).boundingBox();
    expect(close.x).toBeGreaterThan(panelRect.x+10);expect(close.y).toBeGreaterThan(panelRect.y+10);
    await page.screenshot({path:`/private/tmp/theme-${family}-${width}.png`});
  }
  await panel(page).getByText('Customize colors',{exact:true}).click();
  await panel(page).getByLabel('Slide accent color',{exact:true}).fill('#ff7755');
  await expect(menu(page)).toHaveAttribute('open','');
  expect((await saved(page)).slideStyles.cover.accentColor).toBe('#ff7755');
  await expect(panel(page).getByLabel('Accent HEX',{exact:true})).toHaveValue('#FF7755');
  const rect=await panel(page).boundingBox();expect(rect.x).toBeGreaterThanOrEqual(0);expect(rect.x+rect.width).toBeLessThanOrEqual(width);expect(rect.y+rect.height).toBeLessThanOrEqual(754);
  expect(await panel(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.screenshot({path:`/private/tmp/theme-custom-${width}.png`});
  await page.keyboard.press('Escape');await expect(panel(page)).toBeHidden();await expect(page.getByLabel('Open slide theme picker',{exact:true})).toBeFocused();
});
