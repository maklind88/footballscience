import { expect, test } from "@playwright/test";

async function loadVideo(page){
  await page.addInitScript(()=>{
    window.__videoAnalysisInitialState={view:"workspace",activeAnalysisRoomTab:"fs-player",status:"ready",
      match:{id:"2a4e615e-f3e7-4fc7-bb70-a02db63c9152",title:"Field",event_type:"match"}};
  });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  await page.locator("[data-video-analysis-file]").first().evaluate(async input=>{
    const canvas=document.createElement("canvas");
    canvas.width=640;
    canvas.height=360;
    const ctx=canvas.getContext("2d"),stream=canvas.captureStream(20);
    const recorder=new MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8"});
    const chunks=[];
    recorder.ondataavailable=event=>chunks.push(event.data);
    const done=new Promise(resolve=>recorder.onstop=resolve);
    recorder.start();
    for(let i=0;i<24;i++){
      ctx.fillStyle="#679432";
      ctx.fillRect(0,0,640,360);
      ctx.fillStyle="#172952";
      ctx.fillRect(160+i,150,12,22);
      await new Promise(resolve=>setTimeout(resolve,55));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach(track=>track.stop());
    const transfer=new DataTransfer();
    transfer.items.add(new File(chunks,"field.webm",{type:"video/webm"}));
    input.files=transfer.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
  });
  const video=page.locator("[data-video-analysis-video]").first();
  await video.evaluate(async el=>{
    el.muted=true;
    if(!Number.isFinite(el.duration)){
      el.currentTime=1e5;
      await new Promise(resolve=>el.addEventListener("seeked",resolve,{once:true}));
      el.currentTime=0;
    }
    el.loop=true;
  });
  return video;
}

async function analysis(page){
  await page.locator("[data-video-analysis-player-settings]").first().click();
  await page.locator("[data-fs-match-analysis]").click();
  return page.locator(".fs-match-analysis");
}

test("watch analysis is opt-in, pauses and exports only source samples",async({page})=>{
  const video=await loadVideo(page);
  await video.evaluate(el=>el.play());
  const dialog=await analysis(page);
  await expect(dialog.locator("[data-scope]")).toHaveValue("tagged");
  await expect(dialog.locator("[data-start]")).toBeHidden();
  await expect(dialog.locator("[data-watch]")).toBeDisabled();
  await dialog.locator("[data-scope]").selectOption("playback");
  await expect(dialog.locator("[data-watch]")).toBeEnabled({timeout:5000});
  await dialog.getByRole("checkbox").uncheck();
  await video.evaluate(el=>el.pause());
  const position=await video.evaluate(el=>el.currentTime);
  await dialog.locator("[data-watch]").click();
  await expect(dialog.locator("article")).toBeVisible();
  const download=page.waitForEvent("download");
  await dialog.locator("[data-save]").click();
  const file=await download;
  await dialog.locator("input[type=file]").setInputFiles(await file.path());
  await expect(dialog.locator("article")).toBeVisible();
  await expect(dialog.locator("[role=alert]")).toBeHidden();
  expect(await video.evaluate(el=>el.currentTime)).toBe(position);
});

test("tagged clips run automatically on a paused original and merge without moving playback",async({page})=>{
  const video=await loadVideo(page);
  await video.evaluate(el=>el.pause());
  async function change(spans){
    await page.evaluate(async spans=>{
      const {runtime}=await import("/src/modules/video-analysis/video-analysis.context.js");
      const {match,video}=runtime.store.getState();
      runtime.store.setState({clips:spans.map(([startMs,endMs],i)=>({
        id:"tag"+i,matchId:match.id,videoId:video.id,startMs,endMs,ownerId:"smoke-analyst",
        phase:"In Possession",subPhase:"Build Up",players:[],tags:[],notes:[],labels:[],descriptors:[],
      }))});
    },spans);
  }
  await change([[200,600],[400,800],[1000,1100]]);
  const samples=()=>page.evaluate(async()=>{
    const {runtime}=await import("/src/modules/video-analysis/video-analysis.context.js");
    return runtime.matchAnalysis?.tagged;
  });
  await expect.poll(samples).toBe(4);
  const dialog=await analysis(page);
  await expect(dialog.getByRole("checkbox")).toBeChecked();
  await dialog.locator("[data-watch]").click();
  await expect(dialog.locator("[data-kind]")).toHaveText("Tagged clips");
  const download=page.waitForEvent("download");
  await dialog.locator("[data-save]").click();
  const path=await (await download).path();
  const {readFile}=await import("node:fs/promises");
  const data=JSON.parse(await readFile(path,"utf8"));
  expect(data.mode).toBe("tagged");
  expect(data.rows.map(row=>row[0])).toEqual([200,400,600,1000]);
  await dialog.locator("input[type=file]").setInputFiles(path);
  await expect(dialog.locator("[role=alert]")).toBeHidden();
  await expect(dialog.locator("[data-scope]")).toBeEnabled();
  await dialog.locator("[data-scope]").selectOption("full");
  await expect(dialog.locator("[data-start]")).toBeEnabled();
  await expect(dialog.locator("[data-job]")).toBeHidden();
  await dialog.locator("[data-scope]").selectOption("tagged");
  await dialog.getByRole("button",{name:"Close"}).click();
  await change([[200,1000],[1000,1100]]);
  await expect.poll(samples).toBe(5);
  await change([[400,600]]);
  await expect.poll(samples).toBe(1);
  await change([]);
  await expect.poll(samples).toBe(0);
  await expect(video).toHaveJSProperty("paused",true);
  await expect(video).toHaveJSProperty("currentTime",0);
});

test("the sample close-up switches between measured 3D and 2D without seeking the player",async({page},info)=>{
  const original=await loadVideo(page);
  const dialog=await analysis(page);
  // Known image-space candidates and ground positions exercise the renderer
  // independently of the detector and of the short generated video.
  await page.evaluate(async()=>{
    const {runtime}=await import("/src/modules/video-analysis/video-analysis.context.js");
    const s=runtime.matchAnalysis;
    const frames=[
      [200,[[163,161,12,22,1,1,0,0],[405,160,15,30,2,2,null,null]],null],
      [600,[[170,161,12,22,1,1,32,6]],null],
      [800,[[174,161,12,22,1,1,null,null]],null],
    ];
    s.request=msg=>{
      const index=msg.index??0;
      s.onrow({row:frames[index],index});
    };
    s.result={stats:{mode:"tagged",samples:frames.length,bytes:200}};
    s.onchange();
  });
  const pane=dialog.locator(".fs-player-focus");
  const crop=pane.locator("canvas[aria-label='Selected player']");
  const pitch=pane.locator("[data-focus-pitch] canvas");
  const sample=dialog.getByLabel("Sample",{exact:true});
  const pixels=canvas=>canvas.evaluate(el=>{
    const c=document.createElement("canvas");
    c.width=c.height=64;
    const ctx=c.getContext("2d");
    ctx.drawImage(el,0,0,64,64);
    const data=ctx.getImageData(0,0,64,64).data;
    let blue=0,green=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i+2]>data[i+1]+15)blue++;
      if(data[i+1]>data[i]+16)green++;
    }
    return {blue,green};
  });
  for(const [width,height] of [[1280,760],[390,812]]){
    await page.setViewportSize({width,height});
    await sample.fill("0");
    await expect(pane.locator("small")).toHaveText("Player candidate");
    const screen=await dialog.locator("figure").boundingBox();
    const rect=await pane.boundingBox();
    if(width>680)expect(rect.x).toBeGreaterThanOrEqual(screen.x+screen.width-1);
    else expect(rect.y).toBeGreaterThanOrEqual(screen.y+screen.height-1);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await expect.poll(async()=>(await pixels(crop)).blue).toBeGreaterThan(30);
    const before=await pixels(crop);
    await pane.getByTitle("Zoom in").click();
    expect((await pixels(crop)).blue).toBeGreaterThan(before.blue);
    await pane.getByTitle("Reset zoom").click();
    await dialog.screenshot({path:info.outputPath("2d-"+width+".png")});
    await pane.getByTitle("3D pitch position").click();
    await expect(pitch).toBeVisible();
    await expect.poll(async()=>(await pixels(pitch)).blue).toBeGreaterThan(2);
    expect((await pixels(pitch)).green).toBeGreaterThan(100);
    const first=await pitch.screenshot();
    await sample.fill("1");
    await expect(pane.locator("small")).toHaveText("Estimated position");
    expect(first.equals(await pitch.screenshot())).toBe(false);
    await dialog.screenshot({path:info.outputPath("3d-"+width+".png")});
    await sample.fill("2");
    await expect(pane.locator("small")).toHaveText("2D / No pitch position");
    await expect(pitch).toBeHidden();
    await expect(crop).toBeVisible();
    await pane.getByTitle("Calibrate pitch").click();
    await page.getByRole("button",{name:"Close calibration"}).click();
    await pane.getByTitle("2D close-up").click();
  }
  await sample.fill("0");
  const player=dialog.locator("[data-focus-player]");
  await player.selectOption("1");
  await sample.fill("1");
  await expect(pane.locator("small")).toHaveText("Player out of view");
  await sample.fill("0");
  await expect(player).toHaveValue("1");
  await expect(pane.locator("small")).toHaveText("Player candidate");
  await expect(original).toHaveJSProperty("currentTime",0);
});
