import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const csp=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8')).headers.flatMap(h=>h.headers).find(h=>h.key==='Content-Security-Policy').value;

async function open(page, viewport = { width: 1414, height: 763 }) {
  await page.setViewportSize(viewport);
  await page.route('**/editor-menu-harness', route => route.fulfill({ contentType: 'text/html', headers:{'Content-Security-Policy':csp}, body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-room.css"><link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-board.css"><link rel="stylesheet" href="/src/modules/presentation-mode/presentation-mode-set-pieces.css"><link rel="stylesheet" href="/src/modules/presentation-mode/presentation-mode-leaderboard.css"></head><body></body></html>' }));
  await page.goto('/editor-menu-harness');
  await page.evaluate(async () => {
    window.showOpenFilePicker = undefined;
    const { createPresentationLocalMediaStore } = await import('/src/modules/presentation-mode/presentation-local-media-store.mjs');
    const mediaStore = createPresentationLocalMediaStore({win:window});
    window.prompt = () => { throw new Error('prompt() is not supported.'); };
    const { createPresentationModeController, createPresentationModeRenderer } = await import('/src/modules/presentation-mode/index.mjs');
    const {createSetPiecePlay, duplicateSetPiecePhase, normalizeSetPiecesState} = await import('/src/modules/set-pieces-room/state.mjs');
    const play = createSetPiecePlay({title: 'Near post'});
    play.variants[0].phases.push(duplicateSetPiecePhase(play.variants[0].phases[0],1));
    play.variants.push({...structuredClone(play.variants[0]), id: 'far-option', title: 'Far post'});
    window.source = normalizeSetPiecesState({plays:[play]});
    window.controller = createPresentationModeController({ documentRef: document, win: window, renderer: createPresentationModeRenderer(), localMediaStore: {
      resolve: mediaStore.resolve,
      save: async args => {
        if (window.failMedia) throw new Error('Quota exceeded');
        if (window.delayMedia) await new Promise(resolve => { window.finishMedia = resolve; });
        return mediaStore.save(args);
      },
    }, getTodayValue: () => '2026-12-03', getSetPiecesState: () => window.source, canViewLeaderboard: () => true,
      getAvailabilityItems: () => Array.from({length:12}, (_,i)=>({player:{id:`p${i+1}`,name:`Player ${i+1}`,number:i+1,position:i===0?'Goalkeeper':'Midfielder'},availabilityPercent:100})),
      getLeaderboardSnapshot: () => ({status:'ready',standings:[{playerId:'p1',name:'Player One',rank:1,points:12}],monthLabel:'December 2026'}),
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key) || 'null') || fallback,
      writeJson: (key, value) => { if (window.failWrite) throw new Error('Storage unavailable'); localStorage.setItem(key, JSON.stringify(value)); },
      isEditableTarget: target => Boolean(target.closest('input,textarea,select,[contenteditable=true]')) });
    window.controller.bindInteractions(); window.controller.open('2026-12-03');
  });
}

async function videoFile(page) {
  const bytes = await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#22c55e';ctx.fillRect(0,0,320,180);
    const stream=canvas.captureStream(10);const recorder=new MediaRecorder(stream,{mimeType:'video/webm'});
    const chunks=[];recorder.ondataavailable=e=>chunks.push(e.data);
    const done=new Promise(resolve=>recorder.onstop=resolve);
    recorder.start(); let frame=0; const timer=setInterval(()=>{ctx.fillStyle=frame++%2?'#22c55e':'#123456';ctx.fillRect(0,0,320,180);},80); await new Promise(resolve=>setTimeout(resolve,900));clearInterval(timer);recorder.stop();await done;
    stream.getTracks().forEach(track=>track.stop());
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
  });
  return {name:'training.webm',mimeType:'video/webm',buffer:Buffer.from(bytes)};
}


const layouts = ['title','title-subtitle','text','bullets','media','split','video','blank','match-squad','starting-xi','set-piece','leaderboard'];
const root = page => page.locator('#presentationModeRoot');
const deck = page => page.evaluate(()=>window.controller.getDeckForDate());
async function selectLayout(page,layout) {
  await page.locator(`[data-category="${['match-squad','starting-xi','set-piece','leaderboard'].includes(layout)?'football':'content'}"]`).click();
  await page.locator(`[data-presentation-add-info="${layout}"]`).click();
}
async function add(page,layout) {
  await page.getByLabel('Choose new slide layout',{exact:true}).click();
  await selectLayout(page,layout);
  if(layout==='set-piece') {
    await page.getByLabel('Routine',{exact:true}).selectOption({label:'Near post'});
    await page.getByLabel('Variant',{exact:true}).selectOption('far-option');
  } else await page.getByLabel('Slide name',{exact:true}).fill(`Review ${layout}`);
  await page.getByRole('button',{name:'Add slide',exact:true}).click();
}

test('all twelve layouts support their intended content, persistence, deletion and restoration',async({page})=>{
  test.setTimeout(150000);
  await open(page);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const video=await videoFile(page);
  const image={name:'board.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#97c4b1"/><circle cx="300" cy="200" r="90" fill="#233c46"/></svg>')};
  for(const layout of layouts) {
    await page.getByLabel('Go to Cover',{exact:true}).click();
    const previousOrder = await page.evaluate(()=>window.controller.buildModel().slides.map(s=>s.id));
    await add(page,layout);
    const id=(await deck(page)).infoSlides.at(-1).id;
    expect(await page.evaluate(()=>window.controller.buildModel().slides.map(s=>s.id))).toEqual([...previousOrder,id]);
    const title=root(page).locator('.presentation-info-title');
    const body=root(page).locator('.presentation-info-body');
    if(layout==='blank') {
      await expect(title).toHaveCount(0);
      await page.getByLabel('Add text box',{exact:true}).click();
      await page.keyboard.type('Custom blank content');
    } else if(['title','title-subtitle','text','bullets','media','split','video'].includes(layout)) {
      await title.fill(`Edited ${layout}`);await title.blur();
      if(layout!=='title') {await body.fill('Keep this coaching detail');await body.blur();}
    } else if(layout==='match-squad') {
      await root(page).locator('.presentation-match-squad-option').first().click();
      await expect(root(page).locator('[data-presentation-match-squad-player]').first()).toBeChecked();
      await expect(root(page).locator('.presentation-match-squad-card')).toHaveCount(1);
    } else if(layout==='starting-xi') {
      const triangle=await page.evaluate(()=>window.controller.buildModel().slides.find(s=>s.id===window.controller.getDeckForDate().infoSlides.at(-1).id).lineup.slots);
      expect(triangle.find(s=>s.id==='cm').y).toBeGreaterThan(triangle.find(s=>s.id==='lcm').y);
      await expect(root(page).locator('.presentation-lineup-avatar').first()).toHaveCSS('border-radius','50%');
      await page.getByLabel('Choose formation',{exact:true}).selectOption({index:1});
      await root(page).locator('[data-presentation-lineup-player]').first().selectOption('p1');
      await expect(root(page).locator('.presentation-lineup-slot.has-player')).toHaveCount(1);
    } else if(layout==='set-piece') {
      await expect(root(page).locator('.presentation-slide-set-piece')).toBeVisible();
      await expect(root(page)).toContainText('Near post');
      await page.getByLabel('Next set piece phase',{exact:true}).click();
      await expect(root(page).locator('[data-presentation-set-piece-phase]').nth(1)).toHaveAttribute('aria-current','step');
      await page.getByLabel('Back to first phase',{exact:true}).click();
      await page.getByLabel('Play',{exact:true}).click();
      await expect(page.getByLabel('Pause',{exact:true})).toBeVisible();
      await page.getByLabel('Stop set piece playback',{exact:true}).click();
    } else {
      await expect(root(page).locator('.presentation-slide-leaderboard')).toBeVisible();
      await expect(root(page).locator('.presentation-slide-leaderboard')).toContainText('Player One');
    }
    if(['media','split','video'].includes(layout)) {
      const pending=page.waitForEvent('filechooser');
      await root(page).locator('[data-presentation-info-media-pick]').click();
      await (await pending).setFiles(layout==='video'?video:image);
      await expect(root(page).locator('.presentation-info-media-panel.has-media')).toBeVisible();
      if(layout!=='video') {
        const stage=root(page).locator('.presentation-info-media-stage'), picture=stage.locator('img');
        const stageRect=await stage.boundingBox(), imageRect=await picture.boundingBox();
        expect(imageRect.height).toBeLessThanOrEqual(stageRect.height+1);
        await expect(picture).toHaveCSS('object-fit','contain');
        await expect(stage).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      }
      if(layout==='video') {
        const player=root(page).locator('video');await expect(player).toHaveJSProperty('readyState',4);
        await player.evaluate(el=>el.play());await expect(player).toHaveJSProperty('paused',false);await player.evaluate(el=>el.pause());
      }
    }
    await page.screenshot({path:`/private/tmp/layout-${layout}.png`});
    await page.getByLabel('Go to Cover',{exact:true}).click();
    const saved=(await deck(page)).infoSlides.find(s=>s.id===id);
    await open(page);
    expect((await deck(page)).infoSlides.find(s=>s.id===id)).toEqual(saved);
    expect(await page.evaluate(()=>window.controller.buildModel().slides.map(s=>s.id))).toEqual([...previousOrder,id]);
    const index=await page.evaluate(id=>window.controller.buildModel().slides.findIndex(s=>s.id===id),id);
    await root(page).locator(`[data-presentation-goto="${index}"]`).click();
    if(['media','split','video'].includes(layout)) await expect(root(page).locator('.presentation-info-media-panel.has-media')).toBeVisible();
    await page.getByLabel('Slide actions',{exact:true}).click();
    await root(page).locator('[data-presentation-delete-slide]').click();
    expect((await deck(page)).infoSlides.some(s=>s.id===id)).toBe(false);
    await page.getByLabel('Undo',{exact:true}).click();
    expect((await deck(page)).infoSlides.find(s=>s.id===id)).toEqual(saved);
  }
  expect(errors).toEqual([]);
});

test('preview uses the real layout and name, blank is empty, and image differs from split',async({page})=>{
  await open(page);
  await page.getByLabel('Choose new slide layout',{exact:true}).click();
  for(const layout of layouts) {
    await selectLayout(page,layout);
    if(layout==='set-piece') await page.getByLabel('Routine',{exact:true}).selectOption({label:'Near post'});
    const frame=page.frameLocator('iframe[title="Slide preview"]');
    await expect(frame.locator('.presentation-slide')).toBeVisible();
    if(layout==='blank') await expect(frame.locator('.presentation-info-title')).toHaveCount(0);
    else if(['title','title-subtitle','text','bullets','media','split','video'].includes(layout)) {
      await page.getByLabel('Slide name',{exact:true}).fill(`Preview ${layout}`);
      await expect(frame.locator('.presentation-info-title')).toHaveValue(`Preview ${layout}`);
    }
    await expect(page.locator('[data-preview-loading]')).toBeHidden();
    if(layout==='set-piece') await expect(frame.locator('.spr-pitch-base')).toHaveCSS('fill','rgb(255, 255, 255)');
    if(['media','split'].includes(layout)) {
      const bounds=await frame.locator('.presentation-info-media-panel').evaluate(el=>({width:el.getBoundingClientRect().width}));
      expect(bounds.width).toBeGreaterThan(layout==='media'?900:300);
      if(layout==='split') expect(bounds.width).toBeLessThan(600);
    }
  }
});

test('layout-specific names survive switching and whitespace validation does not poison the next layout',async({page})=>{
  await open(page);await page.getByLabel('Choose new slide layout',{exact:true}).click();
  const name=page.getByLabel('Slide name',{exact:true});
  await selectLayout(page,'text');await name.fill('My own notes');
  await selectLayout(page,'title');await expect(name).toHaveValue('Title');
  await selectLayout(page,'text');await expect(name).toHaveValue('My own notes');
  await name.fill('  ');await page.getByRole('button',{name:'Add slide',exact:true}).click();
  await selectLayout(page,'bullets');await page.getByRole('button',{name:'Add slide',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'New slide'})).toHaveCount(0);
});

test('new slide inherits the current palette, preview matches, and older blank content remains editable',async({page})=>{
  await open(page);
  await page.getByLabel('Open slide theme picker',{exact:true}).click();
  await page.getByRole('button',{name:'Dark',exact:true}).click();
  await page.getByLabel('Use Blueprint theme',{exact:true}).click();
  await page.getByLabel('Close Theme menu',{exact:true}).click();
  const style=await root(page).locator('.presentation-slide').getAttribute('style');
  await page.getByLabel('Choose new slide layout',{exact:true}).click();
  await selectLayout(page,'text');
  const preview=page.frameLocator('iframe[title="Slide preview"]').locator('.presentation-slide');
  await expect(preview).toHaveAttribute('style',style);
  await page.getByRole('button',{name:'Add slide',exact:true}).click();
  await expect(root(page).locator('.presentation-slide')).toHaveAttribute('style',style);
  await open(page);
  const id=(await deck(page)).infoSlides.at(-1).id;
  expect((await deck(page)).slideStyles[id].theme).toBe('blueprint');
  // Existing blank slides predate canvasOnly and may contain intentional text.
  await page.evaluate(()=>{
    window.controller.writeDeckForDate('2026-12-03',d=>({...d,infoSlides:[...d.infoSlides,{id:'old-blank',layout:'blank',title:'Saved headline',body:'Saved coaching note'}]}));window.controller.render();
  });
  await page.getByLabel('Go to Saved headline',{exact:true}).click();
  await expect(root(page).locator('.presentation-info-title')).toHaveValue('Saved headline');
  await expect(root(page).locator('.presentation-info-body')).toHaveValue('Saved coaching note');
});

for(const width of [1418,390]) test(`preview and all creation controls are reachable at ${width}px`,async({page})=>{
  await open(page,{width,height:754});
  await page.getByLabel('Choose new slide layout',{exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'New slide'});
  for(const layout of ['media','starting-xi','set-piece']) {
    await selectLayout(page,layout);
    if(layout==='set-piece') await page.getByLabel('Routine',{exact:true}).selectOption({label:'Near post'});
    await expect(page.frameLocator('iframe[title="Slide preview"]').locator('.presentation-slide')).toBeVisible();
    const action=await page.getByRole('button',{name:'Add slide',exact:true}).boundingBox();
    expect(action.y+action.height).toBeLessThan(754);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    if(width>700 && layout!=='set-piece') {
      const name=await page.getByLabel('Slide name',{exact:true}).boundingBox();
      expect(name.y+name.height).toBeLessThan(action.y);
    }
    await expect(page.locator('[data-preview-loading]')).toBeHidden();
    await page.screenshot({path:`/private/tmp/chooser-${layout}-${width}.png`});
  }
});

test('opt-in blank canvas scales editable text and runs with the slide and retains them after reopening', async ({page}) => {
  await open(page);
  await page.getByLabel('Choose new slide layout',{exact:true}).click();
  await selectLayout(page,'blank');
  const option = page.getByLabel('Scale text boxes with the slide');
  await option.check();
  await selectLayout(page,'bullets');
  await expect(option).toBeHidden();
  await selectLayout(page,'blank');
  await page.getByRole('button',{name:'Add slide',exact:true}).click();
  const canvas = page.locator('.presentation-stage > .is-precision-canvas');
  await expect(canvas).toHaveCount(1);
  const id = await canvas.getAttribute('data-presentation-slide-id');
  await page.evaluate(id => {
    controller.writeDeckForDate('2026-12-03', deck => ({...deck,
      textBoxes: { [id]: [{ id: 'sample', kind: 'text', x: 5, y: 30, width: 90, height: 16, text: 'First second' }] },
      textFieldStyles: { [id]: { 'textbox.sample.text': {fontSize:'40', runs:[{start:0,end:5,fontSize:'60'}]} } },
      shapes: { [id]: [{id:'rule',type:'rect',x:0,y:60,width:100,height:0.2,strokeWidth:0}] }
    }));
    controller.close();
    controller.open('2026-12-03','team',{ slideId:id });
  }, id);
  const box = canvas.getByRole('textbox',{name:'Text box',exact:true});
  await expect(box).toHaveText('First second');
  await expect(canvas.locator('[data-presentation-shape]')).toHaveCSS('border-top-width','0px');
  for (const [width,height] of [[1418,756],[900,600]]) {
    await page.setViewportSize({width,height});
    await expect.poll(() => box.evaluate(el => {
      const ratio = el.closest('.presentation-slide').clientWidth / 1280;
      return [el,el.querySelector('[data-presentation-run]')].map(node=>Math.round(parseFloat(getComputedStyle(node).fontSize)/ratio));
    })).toEqual([40,60]);
  }
  await box.fill('Rewritten');
  await page.getByRole('button',{name:'Delete selected object'}).click();
  await expect(box).toHaveCount(0);
  await page.locator('[data-presentation-undo]').click();
  await expect(box).toHaveText('Rewritten');
});

test('new slides append to a custom order when created from its middle',async({page})=>{
  await open(page);
  const order=await page.evaluate(()=>window.controller.buildModel().slides.map(s=>s.id).reverse());
  await page.evaluate(order=>{
    window.controller.writeDeckForDate('2026-12-03',d=>({...d,slideOrder:order}));
    window.controller.render();
  },order);
  await root(page).locator('[data-presentation-goto="1"]').click();
  await add(page,'text');
  const id=(await deck(page)).infoSlides.at(-1).id;
  expect(await page.evaluate(()=>window.controller.buildModel().slides.map(s=>s.id))).toEqual([...order,id]);
  await expect(root(page).locator('.presentation-info-title')).toHaveValue('Review text');
  await open(page);
  expect(await page.evaluate(()=>window.controller.buildModel().slides.map(s=>s.id))).toEqual([...order,id]);
});
