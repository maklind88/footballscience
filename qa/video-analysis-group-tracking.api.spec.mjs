import { test, expect } from "@playwright/test";
import { assignShirts, jointShirts } from "../src/modules/video-analysis/services/jointShirts.js";
import { followPlayer } from "../src/modules/video-analysis/services/clipPlayerFollow.js";
import { confirmReturn, distinctReturn } from "../src/modules/video-analysis/services/occlusionReturn.js";
import { freshPeers, reconcileTracks } from "../src/modules/video-analysis/timeline/timeline.clip-group-follow.js";
import { normalizeClipDrawings, tracksAt, trackAt } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";

const mark=(x,points)=>({
  sourceId:"local-video-"+"a".repeat(40),atMs:5000,tool:"track",
  geometry:{cx:x,cy:50,rx:1.9,ry:5.4},points
});
const line=(x,n=15)=>Array.from({length:n+1},(_,i)=>[100*i,x,50]);

test("a turn with weaker texture needs five uninterrupted observations, not a single strong frame",()=>{
  const state={};
  const weak={x:100,y:70,fit:.44,score:.41};
  expect(distinctReturn([weak])).toBeUndefined();
  const read=(ms,point)=>confirmReturn(state,point,ms,{vx:0,vy:0},1000,500);
  const isolated={...weak,isolated:true};
  expect(read(800,isolated)).toBeUndefined();
  expect(read(870,isolated)).toBeUndefined();
  expect(read(940,undefined)).toBeUndefined();
  expect(read(1010,isolated)).toBeUndefined();
  expect(read(1080,isolated)).toBeUndefined();
  expect(read(1150,{...weak,fit:.9,score:.9})).toBeUndefined();
  expect(read(1220,isolated)).toBeUndefined();
  expect(read(1290,isolated)).toEqual([[1010,10,14,1],[1080,10,14],[1150,10,14],
    [1220,10,14],[1290,10,14]]);
});

function shirtScene(positions){
  const scan={
    readyState:2,
    set src(value){queueMicrotask(()=>this.onloadedmetadata?.());},
    set currentTime(t){this.ms=Math.round(t*1000);queueMicrotask(()=>this.onseeked?.());},
    get currentTime(){return this.ms/1000;},
    pause(){},removeAttribute(){},load(){}
  };
  function canvas(){
    let frame,left,top;
    const ctx={
      clearRect(){},
      drawImage(video,x,y){frame=video;left=x;top=y;},
      getImageData(_,__,w,h){
        const data=new Uint8ClampedArray(w*h*4);
        const players=positions(frame.ms);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const dx=x-left-560,dy=y-top-315;
          const body=players.find(p=>Math.abs(dx-p)<6 && Math.abs(dy)<10);
          const stripe=Math.abs(dx-body)<2 && Math.abs(dy)<4;
          const rgb=body===undefined ? [71,158,40] : stripe ? [196,210,222] : [27,38,128];
          data.set(rgb,(y*w+x)*4);
        }
        return {data};
      }
    };
    return {getContext:()=>ctx};
  }
  return {ms:0,videoWidth:1120,videoHeight:630,currentSrc:"blob:local",
    ownerDocument:{createElement:t=>t==="video"?scan:canvas()}};
}

test("local tracking resumes on a moving shirt after a full second of occlusion, not on a glimpse",async()=>{
  const run=async positions=>{
    const video=shirtScene(ms=>ms<=400?[Math.round(ms*.015)]:positions(ms));
    return followPlayer(video,mark(50).geometry,0,2000,new AbortController().signal,()=>{});
  };
  const {points,lost}=await run(ms=>ms>=1460?[Math.round(ms*.015)]:[]);
  expect(lost).toBe(false);
  const [saved]=normalizeClipDrawings([mark(50,points)]);
  expect(saved.points.find(p=>p[3])[0]).toBe(1467);
  expect(trackAt(saved,6400)).toBeNull();
  expect(trackAt(saved,7000).geometry.cx).toBeCloseTo(50+30/11.2,0);
  for(const trial of [
    ms=>ms>=1460 && ms<=1550?[22]:[],
    ms=>ms>=1460?[12,32]:[],
    ms=>ms>=1930?[29]:[]
  ]){
    const stopped=await run(trial);
    expect(stopped.lost).toBe(true);
    expect(stopped.points.at(-1)[0]).toBeLessThanOrEqual(400);
  }
});

test("a crowded return waits for three distinct observations, keeping the ambiguous interval empty",()=>{
  const video=shirtScene(ms=>ms<=400?[0]:ms<1200?[]:ms<=1400?[-10,10]:[0]);
  const group=jointShirts(video,[mark(50).geometry]);
  for(let ms=100;ms<=1700;ms+=100){
    video.ms=ms;
    group.read(video,ms);
    if(ms>=500 && ms<1700)expect(group.paths[0].at(-1)[0]).toBe(400);
  }
  expect(group.paths[0].slice(-3)).toEqual([[1500,50,50,1],[1600,50,50],[1700,50,50]]);
});

test("two lost players cannot both claim a single shirt and can resume after a clear split",()=>{
  const video=shirtScene(ms=>ms<=400?[-18,18]:ms<1100?[]:ms<1500?[0]:[-18,18]);
  const group=jointShirts(video,[-18,18].map(dx=>mark(50+dx/11.2).geometry));
  for(let ms=100;ms<=1700;ms+=100){
    video.ms=ms;
    group.read(video,ms);
    if(ms>=500 && ms<1700)expect(group.paths.map(p=>p.at(-1)[0])).toEqual([400,400]);
  }
  for(const [i,path] of group.paths.entries()){
    expect(path.at(-3)[0]).toBe(1500);
    expect(path.at(-3)[3]).toBe(1);
    expect(path.at(-1)[1]).toBeCloseTo(50+(i?18:-18)/11.2);
  }
});

test("a long return cannot take over an active teammate before a later split",()=>{
  const a=mark(20,line(20,20));
  const b=mark(24,[...line(24,3),[1300,20,50,1],[1400,21,50],[1500,22,50],...line(24,20).slice(16)]);
  const output=reconcileTracks([a,b],[a.points,b.points],2000);
  expect(output[0]).toBe(a);
  expect(output[1].points).toEqual(line(24,3));
});

test("local and Companion tracking sample a fixed source clock without playing or moving the viewer",async()=>{
  const trial=async (src,cancel=false)=>{
    const controller=new AbortController(),times=[];
    let time;
    const scan={
      readyState:2,
      set src(value){queueMicrotask(()=>this.onloadedmetadata?.());},
      set currentTime(t){
        time=t;
        times.push(Math.round(1000*t)-5000);
        queueMicrotask(()=>this.onseeked?.());
      },
      get currentTime(){return time;},
      pause(){},removeAttribute(){},load(){}
    };
    const canvas={getContext:()=>({
      clearRect(){},drawImage(){},
      getImageData(_,__,w,h){
        const data=new Uint8ClampedArray(4*w*h);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const blue=Math.abs(x-(w-1)/2)<7 && Math.abs(y-(h-1)/2)<12;
          data.set(blue?[26,31,180,255]:[45,120,30,255],(y*w+x)*4);
        }
        return {data};
      }
    })};
    const video=Object.freeze({currentTime:5,currentSrc:src,videoWidth:960,videoHeight:540,
      ownerDocument:{createElement:t=>t==="video"?scan:canvas}});
    const job=followPlayer(video,mark(50).geometry,5000,7000,controller.signal,()=>{
      if(cancel)controller.abort();
    });
    if(cancel){
      await expect(job).rejects.toMatchObject({name:"AbortError"});
      expect(times.length).toBe(1);
    }else{
      const result=await job;
      expect(times).toEqual(Array.from({length:105},(_,i)=>Math.round((i+1)*1000/15)));
      expect(result.points.at(-1)[0]).toBe(7000);
      expect(result.lost).toBe(false);
      expect(normalizeClipDrawings([{...mark(50),points:result.points}])).toHaveLength(1);
    }
    expect(scan.onseeked).toBeNull();
    expect(scan.onerror).toBeNull();
  };
  await trial("blob:https://example.test/clip");
  await trial("http://127.0.0.1:47831/playback/example");
  await trial("blob:https://example.test/clip",true);
});

test("only new marks on the same frame, camera and duration share a tracking pass",()=>{
  const drawings=[mark(10,line(10)),mark(20,line(20))];
  const batch={after:JSON.stringify(drawings),count:1,durationMs:1500};
  const next=mark(40);
  const peers=(a=batch,b=drawings,c=next,d=1500)=>freshPeers(a,b,c,d);
  expect(peers()).toEqual([drawings[1]]);
  expect(peers(null)).toEqual([]);
  expect(peers(batch,[drawings[0],mark(25,line(25))])).toEqual([]);
  expect(peers(batch,drawings,{...next,atMs:5050})).toEqual([]);
  expect(peers(batch,drawings,{...next,sourceId:"other"})).toEqual([]);
  expect(peers(batch,drawings,next,3000)).toEqual([]);
});

test("a contested shirt has one owner or none, without affecting a third player",()=>{
  const shirt=(x,score)=>({x,y:30,score});
  const third=shirt(90,.55);
  const a=shirt(10,.9),b=shirt(12,.87),c=shirt(14,.7);
  expect([...assignShirts([[a],[c],[third]]).keys()]).toEqual([0,2]);
  expect([...assignShirts([[a],[b],[third]]).keys()]).toEqual([2]);
  expect(assignShirts([[a],[b],[c]]).size).toBe(0);
  const other=shirt(50,.66);
  expect(assignShirts([[a],[c,other],[third]]).get(1)).toBe(other);
});

test("a joint observation restores two paths, keeps order, and never edits the original",()=>{
  const a=mark(20,line(20));
  const b=mark(25,line(25).map(([ms,x,y])=>[ms,ms<400?x:20,y]));
  const c=mark(80,line(80));
  const inputs=[a,b,c], original=structuredClone(inputs);
  const group=reconcileTracks(inputs,[line(20),line(25),line(80)],1500);
  expect(inputs).toEqual(original);
  expect(group[2]).toBe(c);
  const saved=normalizeClipDrawings(group);
  for(const ms of [6500,5100,6200]){
    expect(tracksAt(saved,ms).active.map(p=>[p.id,p.geometry.cx])).toEqual([[0,20],[1,25],[2,80]]);
  }
});

test("an unconfirmed split after an extended overlap cannot restart two lost marks",()=>{
  const a=mark(20,line(20)),b=mark(25,line(25).map(([ms,x,y])=>[ms,ms>=400&&ms<1300?20:x,y]));
  const result=reconcileTracks([a,b],[line(20,3),line(25,3)],1500);
  expect(tracksAt(result,5200).active).toHaveLength(2);
  expect(tracksAt(result,6500).active).toEqual([]);
});

test("a single interrupted proposal cannot claim an unresolved merged shirt",()=>{
  const a=mark(20,line(20));
  const b=mark(23,line(23).map(([ms,x,y])=>[ms,ms<400?x:20,y]));
  const interrupted=[...line(23,3),[600,20,50,1],...line(20).slice(7)];
  const output=reconcileTracks([a,b],[line(20,3),interrupted],1500);
  expect(tracksAt(output,6300).active).toEqual([]);
});

test("a second merge elsewhere does not block a verified separation",()=>{
  const pair=x=>[mark(x,line(x)),mark(x+4,line(x+4).map(([ms,y])=>[ms,ms<400?y:x,50]))];
  const left=[...line(20,3),[600,20,50,1],...line(20).slice(7)];
  const output=reconcileTracks([...pair(20),...pair(70)],[left,line(24),line(70,3),line(74,3)],1500);
  expect(tracksAt(output,6300).active.map(p=>p.geometry.cx)).toEqual([20,24]);
});

test("a continuous solo path that turned with its rival yields to two verified opposite exits",()=>{
  const a=line(20).map(([t])=>[t,20+t*.003,50]);
  const b=line(30).map(([t])=>[t,30-t*.007,50]);
  const inputs=[mark(20,a.slice(0,9)),mark(30,[...b.slice(0,10),...a.slice(10)])];
  const withGap=p=>[...p.slice(0,10),[...p[11],1],...p.slice(12)];
  const both=reconcileTracks(inputs,[withGap(a),withGap(b)],1500);
  expect(tracksAt(both,6500).active.map(p=>p.geometry.cx)).toEqual([24.5,19.5]);
  expect(tracksAt(both,6000).active).toHaveLength(0);
  const spurious=b.map(([t,x,y])=>[t,t<900?x:35,y]);
  expect(reconcileTracks(inputs,[a,spurious],1500)[1]).toBe(inputs[1]);
});

test("a return on a lost teammate's trajectory needs independent evidence for both players",()=>{
  const moving=line(30).map(([t,x,y])=>[t,x+t*.002,y]);
  const a=mark(30,moving.slice(0,6));
  const b=mark(33,[...line(33,4),[800,31.6,50,1],...moving.slice(9)]);
  const stopped=reconcileTracks([a,b],[a.points,b.points],1500);
  expect(stopped[1].points).toEqual(line(33,4));
  expect(tracksAt(stopped,6000).active).toEqual([]);
  const separate=line(33).map(([t,x,y])=>[t,x+t*.002,y]);
  const restored=reconcileTracks([a,b],[moving,separate],1500);
  expect(tracksAt(restored,6000).active.map(p=>p.geometry.cx)).toEqual([32,35]);
  const valid=mark(33,[...line(33,4),[800,33,50,1],...line(33).slice(9)]);
  expect(reconcileTracks([a,valid],[a.points,valid.points],1500)[1]).toBe(valid);
});

test("a brief genuine gap in separate paths stays empty, even when a template drifts",()=>{
  const a=mark(46,line(46)),b=mark(50,[[0,50,50],[100,50,50],[500,50,50,1],...line(50).slice(6)]);
  const drift=line(50).map(([t,x,y])=>[t,x+t*.02,y]);
  const out=reconcileTracks([a,b],[line(46),drift],1500);
  expect(out[1]).toBe(b);
  expect(trackAt(out[1],5300)).toBeNull();
});

test("a distant teammate cannot change a measurement or fill a solo occlusion",()=>{
  const a=mark(10,line(10)),b=mark(70,line(70,9));
  const tracks=[a,b];
  expect(reconcileTracks(tracks,[line(10),line(70)],1500)).toBe(tracks);
});

test("a missing shirt requires two fresh matching frames; a different kit cannot claim it",()=>{
  let kit;
  const ctx={drawImage(){},clearRect(){},getImageData(_,__,w,h){
    const data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const shirt=kit && Math.abs(x-48)<6 && Math.abs(y-48)<10;
      data.set(shirt?kit:[54,128,43],(y*w+x)*4);
    }
    return {data};
  }};
  const video={videoWidth:1120,videoHeight:630,ownerDocument:{createElement:()=>({getContext:()=>ctx})}};
  const blue=[25,40,180];
  kit=blue;
  const group=jointShirts(video,[mark(50).geometry]);
  for(const [ms,c] of [[70,blue],[140,null],[210,[228,231,215]],[280,blue],[350,null],[420,blue],[490,blue]]){
    kit=c;group.read(video,ms);
  }
  expect(group.paths[0].map(p=>p[0])).toEqual([0,70,490]);
  expect(group.paths[0].at(-1)[3]).toBe(1);
  expect(trackAt(mark(50,group.paths[0]),5350)).toBeNull();
});
