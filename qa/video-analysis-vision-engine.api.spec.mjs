import { test, expect } from "@playwright/test";
import { runVisionBatch, readPixels } from "../src/modules/video-analysis/services/fsVisionEngine.js";
import { kitMotion } from "../src/modules/video-analysis/services/kitMotion.js";
import { normalizeTrack } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";

function fixture() {
  const tiles=[];
  const video={
    videoWidth:1000,videoHeight:600,currentSrc:"blob:local",
    ownerDocument:{createElement(){
      const canvas={getContext(){
        return {canvas,drawImage(){},getImageData(...rect){return {data:rect};}};
      }};
      tiles.push(canvas);
      return canvas;
    }}
  };
  const item={sourceId:"camera-1",atMs:5000};
  const controller=new AbortController();
  const run=(previous,callback,next=item,ms=200)=>runVisionBatch(video,next,ms,controller.signal,previous,callback);
  const start=()=>run(undefined,frames=>{
    for(const ms of [67,133,200])frames.capture(video,ms,[ms,50,50]);
    return {};
  });
  return {run,start,video,item,tiles,controller};
}

test("a nearby mark reads the correct crop on the same clock without decoding again",async()=>{
  const {run,start,controller,tiles}=fixture();
  const {vision}=await start();
  const seen=[];
  const result=await run(vision,async frames=>{
    await frames.replay(controller.signal,(ms,tile)=>{
      seen.push([ms,...readPixels(null,tile,-475,-250,1000,600,97,97)]);
      return true;
    });
    return {ok:true};
  });
  expect(result.ok).toBe(true);
  expect(seen).toEqual([67,133,200].map(ms=>[ms,127,46,97,97]));
  expect(tiles).toHaveLength(3);
  result.vision.dispose();
  expect(tiles.every(t=>t.width===0)).toBe(true);
});

test("a crop miss restarts with fresh state and never mixes partial results",async()=>{
  const {run,start,controller}=fixture();
  const {vision}=await start();
  let runs=0;
  const result=await run(vision,async frames=>{
    runs++;
    const samples=[];
    if(!frames)return {samples};
    await frames.replay(controller.signal,(ms,tile)=>{
      readPixels(null,tile,ms===67 ? -475 : -750,-250,1000,600,97,97);
      samples.push(ms);
      return true;
    });
    return {samples};
  });
  expect(runs).toBe(2);
  expect(result.samples).toEqual([]);
  expect(result.vision).toBeUndefined();
});

test("no re-use after a camera, clock, size, source or duration change",async()=>{
  for(const what of ["camera","time","size","src","duration","closed"]){
    const {video,run,start,item}=fixture();
    const {vision}=await start();
    const next={...item};
    if(what==="camera")next.sourceId="camera-2";
    if(what==="time")next.atMs++;
    if(what==="size")video.videoWidth++;
    if(what==="src")video.currentSrc="blob:replacement";
    if(what==="closed")vision.dispose();
    const r=await run(vision,frames=>({normal:!frames}),next,what==="duration"?300:200);
    expect(r.normal,what).toBe(true);
  }
});

test("incomplete, streamed or over-budget passes leave no retained images",async()=>{
  const {video,run,tiles}=fixture();
  const partial=await run(undefined,f=>f.capture(video,67,[0,50,50]));
  expect(partial.vision).toBeUndefined();
  expect(tiles[0].width).toBe(0);
  const plain=frames=>({normal:!frames});
  expect((await run(undefined,plain,undefined,7001)).normal).toBe(true);
  video.currentSrc="https://example.org/video";
  expect((await run(undefined,plain)).normal).toBe(true);
  expect(tiles).toHaveLength(1);
});

test("cancellation and real tracking failures never retry the decoder",async()=>{
  for(const cancel of [true,false]){
    const {run,start,controller,tiles}=fixture();
    const {vision}=await start();
    let runs=0;
    await expect(run(vision,frames=>{
      runs++;
      return frames.replay(controller.signal,()=>{
        if(!cancel)throw new Error("unreadable");
        controller.abort(new Error("cancelled"));
        return true;
      });
    })).rejects.toThrow(cancel ? "cancelled" : "unreadable");
    expect(runs).toBe(1);
    expect(tiles.every(t=>t.width===0)).toBe(true);
  }
});

// Two shirt cores, both stationary. The primary proposal jumps right;
// the visual motion measurement should stay on the clicked core.
function proposal({gap=false,teammate=false,neutral=false,frames=7,blank=false}={}) {
  const motion=kitMotion(100,100);
  const points=[];
  for(let i=0;i<6+frames;i++){
    const data=new Uint8ClampedArray(97*97*4);
    const paint=(x,colour)=>{
      for(let y=38;y<=58;y++)for(let u=x-5;u<=x+5;u++)data.set(colour,4*(y*97+u));
    };
    const shirt=neutral ? [218,218,218] : [48,60,183];
    if(!blank || i<6)paint(48,shirt);
    paint(68,teammate ? shirt : [218,218,218]);
    const ms=67*i;
    motion.observe(data,97,97,2,2,ms);
    if(gap && i>=4 && i<6)continue;
    const x=i<6 ? 50 : 70;
    motion.check(ms,[x,50]);
    points.push([ms,x,50,...(gap && i===6 ? [1] : [])]);
  }
  return motion.verify(points);
}

test("sustained loss of the seed colour can correct a drift but a brief flicker cannot",()=>{
  expect(proposal().at(-1)[1]).toBe(50);
  expect(proposal({frames:4}).at(-1)[1]).toBe(70);
  expect(proposal({neutral:true}).at(-1)[1]).toBe(70);
  expect(proposal({blank:true}).at(-1)[1]).toBe(70);
});

test("a conflicting same-kit return needs a gap, preserves that gap and is safe to save",()=>{
  expect(proposal({teammate:true}).at(-1)[1]).toBe(70);
  const corrected=proposal({teammate:true,gap:true});
  expect(corrected.at(-1)[1]).toBe(50);
  expect(corrected.filter(p=>p[3])).toEqual([[402,50,50,1]]);
  expect(normalizeTrack(corrected)).toEqual(corrected);
});
