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
