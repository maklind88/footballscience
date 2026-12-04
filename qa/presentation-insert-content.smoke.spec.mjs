import { test, expect } from '@playwright/test';

async function open(page, viewport = { width: 1414, height: 763 }) {
  await page.setViewportSize(viewport);
  await page.route('**/editor-menu-harness', route => route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"></head><body></body></html>' }));
  await page.goto('/editor-menu-harness');
  await page.evaluate(async () => {
    window.showOpenFilePicker = undefined;
    const { createPresentationLocalMediaStore } = await import('/src/modules/presentation-mode/presentation-local-media-store.mjs');
    const mediaStore = createPresentationLocalMediaStore({win:window});
    window.prompt = () => { throw new Error('prompt() is not supported.'); };
    const { createPresentationModeController, createPresentationModeRenderer } = await import('/src/modules/presentation-mode/index.mjs');
    const {createSetPiecePlay, normalizeSetPiecesState} = await import('/src/modules/set-pieces-room/state.mjs');
    const play = createSetPiecePlay({title: 'Near post'});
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
      readJson: (key, fallback) => JSON.parse(localStorage.getItem(key) || 'null') || fallback,
      writeJson: (key, value) => { if (window.failWrite) throw new Error('Storage unavailable'); localStorage.setItem(key, JSON.stringify(value)); },
      isEditableTarget: target => Boolean(target.closest('input,textarea,select,[contenteditable=true]')) });
    window.controller.bindInteractions(); window.controller.open('2026-12-03');
  });
}

const group = page => page.getByRole('group',{name:'Insert content',exact:true});
const boxes = page => page.locator('[data-presentation-text-box-shell]');
const saved = page => page.evaluate(()=>window.controller.getDeckForDate());
const image = { name:'board.svg', mimeType:'image/svg+xml', buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="skyblue"/></svg>') };
async function insert(page, kind, file) {
  await page.locator('[data-presentation-insert-menu] > summary').click();
  if (kind === 'Text') { await group(page).getByRole('button',{name:kind,exact:true}).click(); return; }
  const pending = page.waitForEvent('filechooser');
  await group(page).getByRole('button',{name:kind,exact:true}).click();
  await (await pending).setFiles(file);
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

test('Insert has only three content actions, fits desktop and mobile, and preserves dedicated libraries',async({page})=>{
  for(const width of [1418,390]) {
    await open(page,{width,height:754});
    await page.locator('[data-presentation-insert-menu] > summary').click();
    await expect(group(page).getByRole('button')).toHaveCount(4);
    for(const label of ['Text','Image','Video']) await expect(group(page).getByRole('button',{name:label,exact:true})).toBeVisible();
    await expect(group(page).locator('[data-presentation-add-shape], [data-presentation-insert-symbol], [data-presentation-insert-vector]')).toHaveCount(0);
    const rect=await group(page).boundingBox();expect(rect.width).toBeLessThanOrEqual(400);expect(rect.x).toBeGreaterThanOrEqual(0);expect(rect.x+rect.width).toBeLessThanOrEqual(width);expect(rect.y+rect.height).toBeLessThanOrEqual(754);
    await page.screenshot({path:`/private/tmp/insert-new-${width}.png`});
    await page.keyboard.press('Escape');
    await page.getByLabel('Shape',{exact:true}).click();await expect(page.getByLabel('Draw Rectangle',{exact:true})).toBeVisible();
    await page.keyboard.press('Escape');await page.getByLabel('Symbol',{exact:true}).click();await expect(page.getByLabel('Insert Football',{exact:true})).toBeVisible();
  }
});

test('Text starts selected for immediate typing, can resize, delete, undo and reload',async({page})=>{
  await open(page);await insert(page,'Text');
  const field=page.getByRole('textbox',{name:'Text box',exact:true});
  await expect(field).toBeFocused();await page.keyboard.type('Press together');
  await expect(field).toHaveText('Press together');
  await page.getByLabel('Go to Team Information',{exact:true}).click();
  await page.getByLabel('Go to Cover',{exact:true}).click();await expect(field).toHaveText('Press together');
  await field.click();const before=await boxes(page).boundingBox();
  const handle=await boxes(page).locator('[data-presentation-resize-axis="e"]').boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+90,handle.y+handle.height/2,{steps:4});await page.mouse.up();
  expect((await boxes(page).boundingBox()).width).toBeGreaterThan(before.width+60);
  await boxes(page).focus();await page.keyboard.press('Delete');await expect(boxes(page)).toHaveCount(0);
  await page.getByLabel('Undo',{exact:true}).click();await expect(field).toHaveText('Press together');
  await open(page);await expect(field).toHaveText('Press together');
});

test('Image imports without a frame, preserves aspect ratio, moves, resizes and restores through undo and reload',async({page})=>{
  await open(page);await insert(page,'Image',image);
  await expect(page.getByRole('dialog',{name:'Insert image'})).toHaveCount(0);
  const box=boxes(page);await expect(box.locator('img')).toHaveJSProperty('naturalWidth',600);await expect(box.locator('figcaption')).toHaveCount(0);
  const before=await box.boundingBox();expect(before.width/before.height).toBeCloseTo(1.5,1);
  await box.click();const handle=await box.locator('[data-presentation-resize-axis="se"]').boundingBox();
  await page.mouse.move(handle.x+2,handle.y+2);await page.mouse.down();await page.mouse.move(handle.x+90,handle.y+60,{steps:4});await page.mouse.up();
  const after=await box.boundingBox();expect(after.width).toBeGreaterThan(before.width+60);expect(after.width/after.height).toBeCloseTo(1.5,1);
  await page.mouse.move(after.x+50,after.y+50);await page.mouse.down();await page.mouse.move(after.x+100,after.y+80,{steps:4});await page.mouse.up();
  expect((await box.boundingBox()).x).toBeGreaterThan(after.x+30);
  const snapshot=(await saved(page)).textBoxes;
  await box.focus();await page.keyboard.press('Delete');await expect(box).toHaveCount(0);await page.getByLabel('Undo',{exact:true}).click();
  await open(page);await expect(box.locator('img')).toHaveJSProperty('naturalWidth',600);expect((await saved(page)).textBoxes).toEqual(snapshot);
});

test('Video controls receive pointer events, playback works, and the clip survives reload',async({page})=>{
  await open(page);const file=await videoFile(page);await insert(page,'Video',file);
  const video=page.locator('video.presentation-local-media-object');await expect(video).toBeVisible();
  const before=(await saved(page)).textBoxes;
  const cancelled=await video.evaluate(el=>!el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,button:0,clientX:el.getBoundingClientRect().x+20,clientY:el.getBoundingClientRect().y+20})));
  expect(cancelled).toBe(false);
  await video.evaluate(el=>el.play());await expect.poll(()=>video.evaluate(el=>el.currentTime)).toBeGreaterThan(0);
  expect((await saved(page)).textBoxes).toEqual(before);
  await open(page);await expect(video).toHaveJSProperty('videoWidth',320);
  await boxes(page).focus();await page.keyboard.press('Delete');await expect(boxes(page)).toHaveCount(0);
});

test('Cancellation and unsupported files do not add objects; failed storage is explicit and retry keeps the chosen file',async({page})=>{
  await open(page);
  await page.locator('[data-presentation-insert-menu] > summary').click();const chooser=page.waitForEvent('filechooser');await group(page).getByRole('button',{name:'Image',exact:true}).click();
  await (await chooser).setFiles([]);await expect(boxes(page)).toHaveCount(0);
  await insert(page,'Image',{name:'broken.png',mimeType:'image/png',buffer:Buffer.from('invalid')});
  const dialog=page.getByRole('dialog',{name:'Insert image'});await expect(dialog.getByRole('alert')).toContainText('cannot be opened');await expect(boxes(page)).toHaveCount(0);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.evaluate(()=>window.failMedia=true);await insert(page,'Image',image);
  await expect(dialog.getByRole('alert')).toContainText('could not be saved');await expect(boxes(page)).toHaveCount(0);
  await page.evaluate(()=>window.failMedia=false);await dialog.getByRole('button',{name:'Try again'}).click();await expect(boxes(page)).toHaveCount(1);
  await open(page);await expect(boxes(page).locator('img')).toHaveJSProperty('naturalWidth',600);
});

test('Slow import cannot insert on another slide, and Cancel cannot add an object later',async({page})=>{
  await open(page);await page.evaluate(()=>window.delayMedia=true);await insert(page,'Image',image);
  await expect.poll(()=>page.evaluate(()=>Boolean(window.finishMedia))).toBe(true);
  await page.evaluate(()=>{window.controller.close();window.controller.open('2026-12-04');window.finishMedia();});
  const dialog=page.getByRole('dialog',{name:'Insert image'});await expect(dialog.getByRole('alert')).toContainText('slide changed');await expect(boxes(page)).toHaveCount(0);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.evaluate(()=>{window.finishMedia=null;});await insert(page,'Image',image);await expect.poll(()=>page.evaluate(()=>Boolean(window.finishMedia))).toBe(true);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await page.evaluate(()=>window.finishMedia());
  await expect(boxes(page)).toHaveCount(0);
});


test('A transaction aborted after put success is reported, and no object is inserted',async({page})=>{
  await open(page);
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const request=original.apply(this,args);
      request.addEventListener('success',()=>request.transaction.abort(),{once:true});
      return request;
    };
  });
  await insert(page,'Image',image);
  await expect(page.getByRole('dialog',{name:'Insert image'}).getByRole('alert')).toContainText('could not be saved');
  await expect(boxes(page)).toHaveCount(0);
});

test('A failed deck save is retryable and native video picker cancellation stays empty',async({page})=>{
  await open(page);
  await page.evaluate(()=>{window.showOpenFilePicker=async()=>{throw new DOMException('Cancelled','AbortError');};});
  await page.locator('[data-presentation-insert-menu] > summary').click();await group(page).getByRole('button',{name:'Video',exact:true}).click();
  await expect(page.locator('.presentation-media-import')).toHaveCount(0);await expect(boxes(page)).toHaveCount(0);
  await page.evaluate(()=>window.failWrite=true);await insert(page,'Image',image);
  const dialog=page.getByRole('dialog',{name:'Insert image'});
  await expect(dialog.getByRole('alert')).not.toBeEmpty();await expect(boxes(page)).toHaveCount(0);
  await page.evaluate(()=>window.failWrite=false);await dialog.getByRole('button',{name:'Try again'}).click();
  await expect(boxes(page)).toHaveCount(1);
  const count=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('football-science-presentation-media');
    request.onsuccess=()=>{const db=request.result;const count=db.transaction('attachments').objectStore('attachments').count();count.onsuccess=()=>{db.close();resolve(count.result);};count.onerror=()=>reject(count.error);};
  }));expect(count).toBe(1);
  await open(page);await expect(boxes(page).locator('img')).toHaveJSProperty('naturalWidth',600);
});
