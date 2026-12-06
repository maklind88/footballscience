import {test, expect} from '@playwright/test';

async function open(page, {width=1418,height=754,players=28,blocks=4,theme='whiteboard'}={}) {
  await page.setViewportSize({width,height});
  await page.route('**/overview-harness',route=>route.fulfill({contentType:'text/html',body:'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>'}));
  await page.goto('/overview-harness');
  await page.evaluate(async ({players,blocks})=>{
    const {createPresentationModeController,createPresentationModeRenderer}=await import('/src/modules/presentation-mode/index.mjs');
    const names=['Carly Wickenheiser','Alexandra Very Long Player Surname','Kailen Sheridan','Maycee Bell','Sydney Schmidt','Natalie Jacobs'];
    window.controller=createPresentationModeController({documentRef:document,win:window,renderer:createPresentationModeRenderer(),getTodayValue:()=> '2026-12-03',
      readJson:(key,fallback)=>JSON.parse(localStorage.getItem(key)||'null')||fallback,
      writeJson:(key,value)=>localStorage.setItem(key,JSON.stringify(value)),
      getAvailabilityItems:()=>Array.from({length:players},(_,i)=>({player:{id:`p${i}`,name:names[i%names.length]},participation:[0,50,75,100,null][i%5]})),
      getSessionForDate:()=>({blocks:Array.from({length:blocks},(_,i)=>({id:`b${i}`,label:`Block ${i+1}`,title:['Activation','Press-cover in block','Possession and transition','Finishing'][i%4]}))}),
      getPeriodizationDay:()=> blocks ? {physicalLoad:'High',pitchSize:'Full pitch',matchDay:'MD-3',matchPhases:['Out of Possession'],subPhases:['Block Defending'],preTrainingVideo:'Pressing cues',preTrainingNotes:'Read the trigger together.'} : {},
      isEditableTarget:target=>Boolean(target.closest('input,textarea,select,[contenteditable=true]'))});
    window.controller.bindInteractions();window.controller.open('2026-12-03');
  },{players,blocks});
  await page.getByRole('button',{name:'Go to Overview',exact:true}).click();
  if(theme!=='whiteboard') {
    await page.getByLabel('Open slide theme picker',{exact:true}).click();
    await page.getByRole('button',{name:'Dark',exact:true}).click();
    await page.locator(`[data-presentation-theme-preset="${theme}"]`).click();
    await page.getByLabel('Close Theme menu',{exact:true}).click();
  }
}

for(const configuration of [
  {width:1418,height:754,players:28,blocks:0},
  {width:1418,height:754,players:28,blocks:4},
  {width:1024,height:768,players:28,blocks:6},
  {width:1920,height:1080,players:30,blocks:4,theme:'stadium'},
]) test(`overview readable at ${configuration.width}px with ${configuration.blocks} blocks`,async({page})=>{
  await open(page,configuration);
  if(configuration.width===1920) await page.getByRole('button',{name:'Start fullscreen',exact:true}).click();
  await expect(page.locator('.presentation-medical-player')).toHaveCount(configuration.players);
  await page.screenshot({path:`/private/tmp/overview-${configuration.width}-${configuration.blocks}.png`});
  const geometry=await page.locator('.is-session-brief').evaluate(root=>{
    const slide=root.closest('.presentation-slide').getBoundingClientRect();
    const list=root.querySelector('.presentation-medical-list');const listRect=list.getBoundingClientRect();
    const inside=(a,b)=>a.left>=b.left-1&&a.top>=b.top-1&&a.right<=b.right+1&&a.bottom<=b.bottom+1;
    return {
      panelsFit:[...root.querySelectorAll('.presentation-overview-facts,.presentation-overview-plan,.presentation-medical-overview')].every(el=>inside(el.getBoundingClientRect(),slide)),
      namesFit:[...list.querySelectorAll('strong')].every(el=>{const range=document.createRange();range.selectNodeContents(el.firstChild);return inside(range.getBoundingClientRect(),el.closest('article').getBoundingClientRect());}),
      noNameBadgeOverlap:[...list.querySelectorAll('article')].every(row=>row.querySelector('strong').getBoundingClientRect().right<=row.lastElementChild.getBoundingClientRect().left),
      rowsFit:[...list.children].every(row=>inside(row.getBoundingClientRect(),listRect)),
      noHiddenPlayers:list.scrollHeight<=list.clientHeight+1,
    };
  });
  expect(geometry).toEqual({panelsFit:true,namesFit:true,noNameBadgeOverlap:true,rowsFit:true,noHiddenPlayers:true});
});

test('overview opens the chosen block and preserves editable notes after navigation and reload',async({page})=>{
  await open(page);
  const heading=page.getByLabel('Overview heading',{exact:true});
  await heading.fill('Our session today'); await heading.press('Tab');
  const player=page.locator('[data-presentation-text-field="medical.p0.name"]');
  await player.fill('Display name'); await player.press('Tab');
  await page.getByRole('button',{name:'Open Block 2',exact:true}).click();
  await expect(page.locator('.presentation-slide-block')).toContainText('Press-cover in block');
  await page.getByRole('button',{name:'Go to Overview',exact:true}).click();
  await expect(heading).toHaveText('Our session today');await expect(player).toHaveText('Display name');
  await open(page);
  await expect(heading).toHaveText('Our session today');await expect(player).toHaveText('Display name');
});

test('empty and unusually large rosters remain explicit and accessible',async({page})=>{
  await open(page,{players:0,blocks:0});
  await expect(page.locator('.presentation-medical-overview')).toContainText('No medical recommendations for this day.');
  await expect(page.locator('.presentation-block-flow')).toContainText('No blocks planned');
  await open(page,{players:60,blocks:8});
  await expect(page.locator('.presentation-medical-player')).toHaveCount(60);
  expect(await page.locator('.presentation-medical-list').evaluate(el=>getComputedStyle(el).overflowY)).toBe('auto');
  await page.locator('.presentation-medical-player').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.presentation-medical-player').last()).toBeInViewport();
});

test('missing participation stays distinct from an explicit zero and empty facts stay quiet',async({page})=>{
  await open(page,{players:5,blocks:0});
  await expect(page.locator('[data-presentation-text-field="medical.p0.participation.0"]')).toHaveText('0%');
  const missing=page.locator('.presentation-medical-player').filter({has:page.locator('[data-presentation-text-field="medical.p4.name"]')});
  await expect(missing).toHaveClass(/is-unset/);
  await expect(missing).toContainText('Not set');
  await expect(page.locator('.presentation-overview-facts .is-pitch-size')).toHaveCount(0);
  await expect(page.locator('.presentation-overview-facts .is-match-day')).toHaveCount(0);
  await expect(page.locator('.presentation-overview-plan .is-video')).toHaveCount(0);
  await expect(page.locator('.presentation-overview')).toHaveClass(/is-unplanned/);
  await open(page,{players:5,blocks:4});
  await expect(page.locator('.presentation-overview-facts .is-pitch-size')).toContainText('Full pitch');
  await expect(page.locator('.presentation-overview-plan .is-video')).toContainText('Pressing cues');
});
