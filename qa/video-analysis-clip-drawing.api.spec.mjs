import { test, expect } from "@playwright/test";
import { normalizeClipDrawings, normalizeTrack, MAX_CLIP_DRAWINGS, drawingPauseSeconds, trackAt, tracksAt, adjustTrack, pickTrack } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";
import { playerDrawingExport } from "../src/modules/video-analysis/services/playerDrawingExport.js";
import { playerPatch, followPlayer } from "../src/modules/video-analysis/services/clipPlayerFollow.js";
import { shirtTrack } from "../src/modules/video-analysis/services/shirtTrack.js";
import { pitchSeparation, projectPlayers } from "../src/modules/video-analysis/timeline/timeline.clip-pitch.js";
import { lockMotionPlane, solveMotionPlane } from "../src/modules/video-analysis/services/motionCalibration.js";
import { playlistClipVersion } from "../src/modules/video-analysis/timeline/timeline.playlist-clips.js";
import { clipDrawingMarkup } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.view.js";

const arrow = { tool: "arrow", atMs: 1578, sourceId: `local-video-${"a".repeat(40)}`,
  geometry: { x1: 49.12345, y1: 55, x2: 12, y2: 33 } };

test("player search keeps a stationary target on irregular frame steps and stops on bare grass", () => {
  const patch = playerPatch(1000, 600, {cx:50,cy:50,rx:2,ry:5});
  const {cropWidth:w, cropHeight:h} = patch;
  const data = new Uint8ClampedArray(w*h*4);
  const ctx = { clearRect() {}, drawImage() {}, getImageData: () => ({data}) };
  function frame(visible) {
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const jersey = visible && Math.abs(x-(w-1)/2)<8 && Math.abs(y-(h-1)/2)<16;
      data.set(jersey ? [25,35,195,255] : [45,125,40,255], 4*(y*w+x));
    }
  }
  frame(true);
  for (const dt of [0,66,67,100,66]) expect(patch.read(ctx,null,dt)).toEqual([50,50]);
  frame(false);
  expect(patch.read(ctx,null,67)).toBeNull();
});

test("a hidden player needs two consistent observations, not an opponent or two ambiguous shirts", () => {
  const patch = playerPatch(1000,600,{cx:50,cy:50,rx:2,ry:5});
  const {cropWidth:w,cropHeight:h}=patch;
  const data=new Uint8ClampedArray(w*h*4);
  const ctx={clearRect(){},drawImage(){},getImageData:()=>({data})};
  function frame(t,centres,color=[30,45,205]) {
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const jersey=centres.some(c=>Math.abs(x-(w-1)/2-c)<7 && Math.abs(y-(h-1)/2)<15);
      data.set(jersey ? color : [48,134,45],4*(y*w+x));
    }
    return patch.read(ctx,null,t,t>80);
  }
  expect(frame(0,[0])).toEqual([50,50]);
  expect(frame(80,[0],[215,38,32])).toBeNull();
  expect(frame(160,[-12,12])).toBeNull();
  expect(frame(240,[0])).toBeNull();
  expect(frame(320,[])).toBeNull();
  expect(frame(400,[1])).toBeNull();
  expect(frame(480,[2])?.[0]).toBeCloseTo(50.2,1);
});

test("identical shirts crossing in opposite directions cannot swap or continue on one remaining body",()=>{
  for(const dir of [-1,1]) for(const leaves of [false,true]){
    const patch=playerPatch(1000,600,{cx:50-3*dir,cy:50,rx:1.2,ry:4});
    let step=0, left, top, last=0;
    const ctx={clearRect(){},drawImage(_,x,y){left=-x;top=-y;},getImageData(_,__,w,h){
      const data=new Uint8ClampedArray(w*h*4);
      const dx=dir*(step*3-30);
      for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
        const x=i+left-500, y=j+top-300;
        const onPlayer=Math.abs(x-dx)<6 && (!leaves || step<10);
        const onOther=Math.abs(x+dx)<6;
        const jersey=Math.abs(y)<14 && (onPlayer || onOther);
        data.set(jersey ? [28,49,190,255] : [45,125,40,255],4*(j*w+i));
      }
      return {data};
    }};
    for(;step<=18;step++) {
      const dt=(step-last)*65;
      if(dt>650) break;
      const p=patch.read(ctx,null,dt,dt>65);
      if(p) last=step;
      if(step===10 || (step>10 && leaves)) expect(p).toBeNull();
      if(step>=15 && !leaves) expect(p?.[0]).toBeCloseTo(50+dir*(step*3-30)/10,1);
    }
    if(!leaves) expect(last).toBe(18);
  }
});

// Short broadcast-sized shirts with a shirt number, not a solid patch.
function shirtFrame(centres, kit=[43,54,111]) {
  const width=99, height=117;
  const pixels=new Uint8ClampedArray(width*height*4);
  for(let y=-58;y<=58;y++)for(let x=-49;x<=49;x++){
    const body=centres.find(cx=>Math.abs(x-cx)<=4 && Math.abs(y)<=7);
    const number=body!==undefined && Math.abs(x-body)<2 && Math.abs(y)<3;
    const color=body===undefined ? [84,121,51] : number ? [195,195,195] : kit;
    pixels.set(color,4*((y+58)*width+x+49));
  }
  return pixels;
}

test("a compact kit rejects turf, opponents and an unconfirmed return",()=>{
  const patch=shirtTrack(shirtFrame([0]),99,117,23);
  expect(patch).toBeTruthy();
  expect(patch.next(shirtFrame([]),70,false)).toBeNull();
  expect(patch.next(shirtFrame([0],[240,228,218]),140,true)).toBeNull();
  expect(patch.next(shirtFrame([0]),210,true)).toBeNull();
  expect(patch.next(shirtFrame([]),280,true)).toBeNull();
  expect(patch.next(shirtFrame([0]),350,true)).toBeNull();
  expect(patch.next(shirtFrame([0]),420,true)).toEqual({dx:0,dy:0});
  expect(patch.next(shirtFrame([]),70,false)).toBeNull();
  for(const dt of [140,210,280]){
    expect(patch.next(shirtFrame([-9,9]),dt,true)).toBeNull();
  }
});

test("a bright number with blue fabric above it cannot seed a switch to a white opponent",()=>{
  const number=shirtFrame([]);
  for(let y=-14;y<=-8;y++) for(let x=-4;x<=4;x++){
    number.set([43,54,111,255],4*((y+58)*99+x+49));
  }
  for(let y=-2;y<=3;y++) for(let x=-1;x<=1;x++){
    number.set([225,225,225,255],4*((y+58)*99+x+49));
  }
  const patch=shirtTrack(number,99,117,23);
  expect(patch.next(number,67,false)).toEqual({dx:0,dy:0});
  const opponent=shirtFrame([0],[235,227,216]);
  expect(patch.next(opponent,83,false)).toBeNull();
  expect(patch.next(opponent,150,true)).toBeNull();
  expect(patch.next(opponent,233,true)).toBeNull();
});

test("a compact return must agree across adjacent frames before the first point can be restored",()=>{
  const patch=shirtTrack(shirtFrame([0]),99,117,23);
  const confirmed=[];
  const next=(positions,time)=>patch.next(shirtFrame(positions),time,true,p=>confirmed.push(p.dt));
  expect(patch.next(shirtFrame([]),70,false)).toBeNull();
  expect(next([0],140)).toBeNull();
  expect(next([0],350)).toBeNull();
  expect(next([6],420)).toBeNull();
  expect(confirmed).toEqual([]);
  expect(next([6],490)).toBeTruthy();
  expect(confirmed).toEqual([420]);
});

test("compact teammate crossings require a separated return on the original trajectory",()=>{
  for(const dir of [-1,1]) for(const disappears of [false,true]){
    const patch=shirtTrack(shirtFrame([0]),99,117,23);
    let cx=0,last=0;
    for(let i=1;i<=15;i++){
      const ms=(i-last)*70;
      if(ms>650)break;
      const target=i*dir*2, other=dir*(36-2*i);
      const centres=disappears && i>=9 ? [other-cx] : [target-cx,other-cx];
      const result=patch.next(shirtFrame(centres),ms,ms>70);
      if(i===9 || (disappears && i>9))expect(result).toBeNull();
      if(result){cx+=result.dx;last=i;}
    }
    if(!disappears){
      expect(last).toBe(15);
      expect(Math.abs(cx-30*dir)).toBeLessThanOrEqual(2);
    }
  }
});

function teammates(players) {
  const pixels=shirtFrame([]);
  for(const [cx,mark] of players){
    for(let y=-8;y<=8;y++)for(let x=-5;x<=5;x++){
      const detail=mark===0 ? Math.abs(x)<2 && Math.abs(y)<4 : Math.abs(x)<3 && y<0;
      pixels.set(detail ? [220,220,220] : [42,48,109],4*((58+y)*99+49+cx+x));
    }
  }
  return pixels;
}

for(const action of ["turn","pass","disappear"]){
  test("separate teammates by their shirt pattern when they "+action,()=>{
    for(const dir of [-1,1])for(const mark of [0,1]){
      const patch=shirtTrack(teammates([[0,mark]]),99,117,23);
      let last=0,cx=0;
      for(let step=1;step<=17;step++){
        const dt=(step-last)*70;
        if(dt>650)break;
        const x=step*2;
        const target=dir*(action==="turn" && step>9 ? 36-x : x);
        const other=dir*36-target;
        const gone=action==="disappear" && step>=9;
        const frame=teammates(gone ? [[other-cx,1-mark]] :
          [[target-cx,mark],[other-cx,1-mark]]);
        const result=patch.next(frame,dt,dt>70);
        if(step===9 || gone)expect(result).toBeNull();
        if(!result)continue;
        cx+=result.dx;
        last=step;
        if(step>=12)expect(Math.abs(cx-target)).toBeLessThanOrEqual(2);
      }
      if(action!=="disappear")expect(last).toBe(17);
    }
  });
}

test("a fast teammate crossing can have only two clear frames before contact",()=>{
  for(const dir of [-1,1]){
    const track=shirtTrack(teammates([[0,0]]),99,117,23);
    let cx=0,last=0,hidden=false;
    for(const step of [2,4,6,8,9,10,11,12,13,14,15,16]){
      const target=dir*2*step, other=dir*(53-3*step);
      const pair=[[target-cx,0]];
      if(Math.abs(other-cx)<=40)pair.push([other-cx,1]);
      const result=track.next(teammates(pair),(step-last)*35,hidden);
      hidden=!result;
      if(step===8)expect(track.crossing).toBe(true);
      if(step===11)expect(result).toBeNull();
      if(!result)continue;
      last=step;
      cx+=result.dx;
      if(step>=13)expect(Math.abs(cx-target)).toBeLessThanOrEqual(2);
    }
    expect(last).toBe(16);
  }
});

test("a slower teammate stays behind the overtaking shirt even as the camera pans",()=>{
  for(const dir of [-1,1])for(const gone of [false,true]){
    const track=shirtTrack(teammates([[0,0]]),99,117,23);
    let cx=0,last=0;
    for(let i=1;i<=25;i++){
      const dt=(i-last)*70;
      if(dt>650)break;
      const pan=Math.max(0,i-18)*5;
      const target=dir*(i-pan), faster=dir*(i+3*(i-18)-pan);
      const pair=[];
      if(!gone || i<18)pair.push([target-cx,0]);
      if(Math.abs(faster-cx)<=40)pair.push([faster-cx,1]);
      const result=track.next(teammates(pair),dt,dt>70);
      if(i===18 || (gone && i>18))expect(result).toBeNull();
      if(!result)continue;
      cx+=result.dx;
      last=i;
      if(i>=22)expect(Math.abs(cx-target)).toBeLessThanOrEqual(2);
    }
    if(!gone)expect(last).toBe(25);
  }
});

test("a teammate at another depth cannot inherit a disappearing shirt",()=>{
  const pair=teammates([[0,0],[19,1]]);
  const patch=shirtTrack(pair,99,117,23);
  for(let i=0;i<4;i++)expect(patch.next(pair,70,false)).toEqual({dx:0,dy:0});
  const foreground=shirtFrame([]);
  const jersey=teammates([[0,0]]);
  for(let y=-8;y<=8;y++){
    const start=4*((58+y)*99+44);
    foreground.set(jersey.subarray(start,start+44),start+4*99*14);
  }
  expect(patch.next(foreground,70,false)).toBeNull();
  expect(patch.next(foreground,140,true)).toBeNull();
  expect(patch.next(pair,210,true)).toBeNull();
  expect(patch.next(pair,280,true)).toEqual({dx:0,dy:0});
});

test("close runners at different depths stay selectable while duplicate centres stay hidden",()=>{
  const tracks=[40,42.2,40.5].map(y=>({atMs:0,geometry:{rx:2,ry:5},
    points:[[0,50,y],[200,51,y]]}));
  const runners=tracks.slice(0,2);
  expect(tracksAt(runners,100).active.map(t=>t.id)).toEqual([0,1]);
  expect(pickTrack(runners,{x:50.5,y:42.2},100).item).toBe(runners[1]);
  expect(tracksAt([tracks[0],tracks[2]],100).hidden).toEqual([0,1]);
});

test("rings and distance inputs suppress a collision and recover stable IDs on seek",()=>{
  const tracks=[1,-1,3].map(dir=>({geometry:{rx:2,ry:5},atMs:100,
    points:[[0,50-3*dir,40],[100,dir===3?41:50,40],[200,50+3*dir,40]]}));
  const overlap=tracksAt(tracks,200);
  expect(overlap.hidden).toEqual([0,1]);
  expect(overlap.active.map(t=>t.id)).toEqual([2]);
  expect(pickTrack(tracks,{x:50,y:40},200)).toBeUndefined();
  for(const t of [300,100,300]) expect(tracksAt(tracks,t).active.map(t=>t.id)).toEqual([0,1,2]);
});

// Exercise the real matcher and source clock with a deterministic video
// decoder. The visible video must stay paused at the coach's selected frame.
function followTrial({drops=[],missing=()=>false,abort=false,compact=false}={}) {
  const start=900000, geometry={cx:50,cy:50,rx:2,ry:5};
  const task=new AbortController(), checks=[];
  let elapsed=0;
  const scan={
    set src(value) { if (value) queueMicrotask(()=>this.onloadedmetadata?.()); },
    set currentTime(t) {
      elapsed=Math.round(t*1000)-start;
      queueMicrotask(()=>this.onseeked?.());
    },
    requestVideoFrameCallback(cb) {
      queueMicrotask(()=>{
        if(task.signal.aborted) return;
        const step=this.playbackRate===1 ? 33 : 100;
        elapsed+=elapsed>=drops[0] ? (drops.shift(),350) : step;
        cb(0,{mediaTime:(start+elapsed)/1000});
      });
      return 1;
    },
    play:async()=>{}, pause(){}, cancelVideoFrameCallback(){}, removeAttribute(){}, load(){},
  };
  const canvas={getContext:()=>({
    clearRect(){}, drawImage(){},
    getImageData(_,__,w,h) {
      const data=new Uint8ClampedArray(w*h*4);
      const visible=!missing(elapsed,scan.playbackRate);
      if(compact) return {data:shirtFrame(visible ? [0] : [])};
      for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
        const jersey=visible && Math.abs(x-(w-1)/2)<8 && Math.abs(y-(h-1)/2)<16;
        data.set(jersey ? [25,35,195,255] : [45,125,40,255],4*(y*w+x));
      }
      return {data};
    },
  })};
  const video=Object.freeze({videoWidth:1000,videoHeight:600,currentSrc:"test.mp4",currentTime:900,
    ownerDocument:{createElement:tag=>tag==="video"?scan:canvas}});
  const result=followPlayer(video,geometry,start,7000,task.signal,(ms,checking)=>{
    if(checking) {
      checks.push(ms);
      if(abort) task.abort();
    }
  });
  return {checks,result};
}

test("a missed shirt and two dropped intervals are rechecked locally without extending a seven second track", async()=>{
  const {checks,result}=followTrial({missing:(ms,rate)=>ms===1300 && rate>1,drops:[2600,4300]});
  const {points,lost}=await result;
  expect(checks).toHaveLength(3);
  expect(checks[0]).toBe(1200);
  expect(lost).toBe(false);
  expect(points.at(-1)[0]).toBeGreaterThanOrEqual(6900);
  expect(points.every(p=>p.length===3 && p[1]===50 && p[2]===50)).toBe(true);
  expect(normalizeTrack(points)).toEqual(points);
});

test("dense retries keep a genuine occlusion empty, and never extrapolate a vanished player",async()=>{
  const trial=followTrial({missing:ms=>ms>=1200 && ms<1450});
  const {points,lost}=await trial.result;
  expect(lost).toBe(false);
  expect(normalizeTrack(points)).toEqual(points);
  expect(trackAt({points,atMs:0,geometry:{}},1300)).toBeNull();
  expect(trackAt({points,atMs:0,geometry:{}},1700)).toBeTruthy();
  const gone=await followTrial({missing:ms=>ms>=1200}).result;
  expect(gone.lost).toBe(true);
  expect(gone.points.at(-1)[0]).toBeLessThan(1200);
});

test("compact recovery retains the first confirmed frame without bridging the missing interval",async()=>{
  const trial=followTrial({compact:true,missing:ms=>ms>=1200 && ms<1450});
  const {points,lost}=await trial.result;
  expect(lost).toBe(false);
  expect(normalizeTrack(points)).toEqual(points);
  const returned=points.find(p=>p[3]);
  expect(returned[0]).toBeGreaterThanOrEqual(1450);
  expect(returned[0]).toBeLessThan(1483);
  expect(trackAt({points,atMs:0,geometry:{}},returned[0]-1)).toBeNull();
  expect(trackAt({points,atMs:0,geometry:{}},returned[0])).toBeTruthy();
});

test("rechecking a track is cancellable and repeated decoder stalls have a hard stop",async()=>{
  await expect(followTrial({drops:[500],abort:true}).result).rejects.toMatchObject({name:"AbortError"});
  const {checks,result}=followTrial({drops:[500,500,500,500]});
  const {points,lost}=await result;
  expect(checks).toEqual([500,500,500]);
  expect(lost).toBe(true);
  expect(points.at(-1)[0]).toBe(500);
});

test("an occlusion survives playlist save, correction and rewind without a fake position", () => {
  const track={...arrow,tool:"track",geometry:{cx:30,cy:40,rx:2,ry:5},
    points:[[0,30,40],[100,32,40],[530,42,41,1],[620,44,42]]};
  const [item]=playlistClipVersion({id:"clip"},{drawings:[track]}).playlistEdits.drawings;
  const time=track.atMs;
  expect(trackAt(item,time+100).geometry.cx).toBe(32);
  expect(trackAt(item,time+530).geometry.cx).toBe(42);
  expect(trackAt(item,time+300)).toBeNull();
  expect(pickTrack([item],{x:36,y:40},time+300)).toBeUndefined();
  const fixed=adjustTrack(item,{...track,atMs:time+530});
  expect(trackAt(fixed,time+529)).toBeNull();
  expect(trackAt(fixed,time+530).geometry.cx).toBe(30);
  expect(trackAt(fixed,time+750)).toBeNull();
  const long={...track,points:[[0,30,40],[200,32,40],[1800,42,41,1],[1900,44,42]]};
  const [reopened]=playlistClipVersion({id:"clip"},{drawings:[long]}).playlistEdits.drawings;
  expect(trackAt(reopened,time+1800).geometry.cx).toBe(42);
  expect(trackAt(reopened,time+1799)).toBeNull();
  expect(trackAt(reopened,time+200).geometry.cx).toBe(32);
  for (const point of [[1601,40,42,1],[400,40,42],[100,40,42,2],[100,40,42,1,1]]) {
    expect(normalizeClipDrawings([{...track,points:[[0,30,40],point]}])).toEqual([]);
  }
});

test("adjust preserves history, limits correction to the same source and starts at the new seed", () => {
  const item = {tool:"track",sourceId:arrow.sourceId,geometry:{cx:30,cy:40,rx:2,ry:4},atMs:1200,points:[[0,30,40],[100,32,42],[200,34,44]]};
  expect(pickTrack([item],{x:32,y:42},1300).item).toBe(item);
  expect(pickTrack([item],{x:60,y:42},1300)).toBeUndefined();
  const replacement = {...item,atMs:1350, points:[[0,40,50],[110,41,51]]};
  const next = adjustTrack(item,replacement);
  expect(trackAt(next,1349).geometry).toEqual(trackAt(item,1349).geometry);
  expect(trackAt(next,1350).geometry.cx).toBe(40);
  expect(trackAt(next,1460).geometry.cy).toBe(51);
  expect(adjustTrack(item,{...replacement,sourceId:"other"})).toBeNull();
  expect(adjustTrack(item,{...replacement,atMs:1401})).toBeNull();
});

test("tracked feet measure a known 3-4-5 distance, not the image centres or a missing player", () => {
  const points=[[0,0],[30,0],[30,20],[0,20]].map(([xM,yM])=>({xM,yM,x:.2+xM/50,y:.2+yM*.03}));
  const plane=solveMotionPlane(points,{length:30,width:20,training:true});
  const players=[{id:1,geometry:{cx:40,cy:36,ry:5}},{id:2,geometry:{cx:46,cy:45,ry:8}},{id:3,geometry:{cx:50,cy:77,ry:6}}];
  const result=projectPlayers(players,plane);
  expect(result).toHaveLength(2);
  expect(pitchSeparation(result,[1,2]).metres).toBeCloseTo(5,5);
  expect(pitchSeparation(result,[1,3])).toBeNull();
  expect(pitchSeparation(result,[2,2])).toBeNull();
  expect(projectPlayers(players,null)).toEqual([]);
});

test("the 32 m training area preserves sub-decimetre distances between samples and at 2 s", () => {
  const corners = [[64,48],[576,48],[576,312],[64,312]].map(([x,y]) => ({
    x:x/640, y:y/360, xM:(x-64)/16, yM:(y-48)/16,
  }));
  const plane = solveMotionPlane(corners, {length:32, width:16.5, training:true});
  const moving = {id:0, atMs:1934, geometry:{ry:4}, points:[[0,266/640*100,50],[66,270/640*100,50]]};
  const other = {id:1, geometry:{cx:414/640*100,cy:50,ry:4}};
  const metresAt = ms => pitchSeparation(projectPlayers([trackAt(moving,ms),other],plane),[0,1]).metres;
  expect(metresAt(1967)).toBeCloseTo(9.125, 6);
  expect(metresAt(2000)).toBeCloseTo(9, 6);
});

test("a moving centre circle must have four supported arcs and a halfway line", () => {
  const w=640,h=360;
  const points=[[0,-1],[1,0],[0,1],[-1,0]].map(([u,v])=>({
    x:(320+u*164)/w,y:(180+v*48)/h,xM:52.5+9.15*u,yM:34+9.15*v,
  }));
  const image=(x,y,r,cut=false,line=true)=>{
    const pixels=new Uint8Array(w*h);
    for(let v=0;v<h;v++) for(let u=0;u<w;u++) {
      const edge=Math.abs(Math.hypot((u-x)/164,(v-y)/48)-r)<.018;
      pixels[v*w+u]=(line && u===x || edge && !(cut && u>x && v<y)) ? 240 : 82;
    }
    return pixels;
  };
  const locate=lockMotionPlane(image(320,180,1),w,h,points,{length:105,width:68,circle:true});
  const auto=pixels=>lockMotionPlane(pixels,w,h,null,{length:105,width:68,circle:true});
  const detect=auto(image(320,180,1));
  expect(detect).toBeTruthy();
  expect(auto(image(320,180,1,true))).toBeNull();
  expect(auto(image(320,180,1,false,false))).toBeNull();
  expect(auto(image(120,180,1))).toBeNull();
  expect(auto(new Uint8Array(w*h))).toBeNull();
  expect(detect(new Uint8Array(w*h))).toBeNull();
  const plane=locate(image(235,194,1.1));
  const players=[235,325].map((x,id)=>({id,geometry:{cx:100*x/w,cy:100*194/h-5,ry:5}}));
  expect(pitchSeparation(projectPlayers(players,plane),[0,1]).metres).toBeCloseTo(4.57,0);
  const tracked=detect(image(235,194,1.1));
  expect(pitchSeparation(projectPlayers(players,tracked),[0,1]).metres).toBeCloseTo(4.57,0);
  expect(locate(image(320,180,1,true))).toBeNull();
  expect(locate(image(320,180,1,false,false))).toBeNull();
  expect(locate(new Uint8Array(w*h))).toBeNull();
});

test("short tracks preserve source time, interpolate and never extrapolate", () => {
  const track = { ...arrow, tool: "track", geometry: {cx:30,cy:40,rx:2,ry:5}, points:[[0,30,40],[100,32,44]] };
  const saved = playlistClipVersion({id:"clip"}, {drawings:[track]});
  const [item] = saved.playlistEdits.drawings;
  expect(trackAt(item,1577)).toBeNull();
  expect(trackAt(item,1628).geometry).toEqual({cx:31,cy:42,rx:2,ry:5});
  expect(trackAt(item,1679)).toBeNull();
  for (const point of [[0,2,1],[260,1,1],[90,101,100],[80,1,Infinity],[90,"2",3]]) {
    expect(normalizeClipDrawings([{...track, points:[[0,30,40],point]}])).toEqual([]);
  }
  expect(() => playerDrawingExport(saved,{startMs:1000,endMs:4000},arrow.sourceId)).toThrow(/Moving tracks/);
});

test("area and circle share one hold and use closed outlines in player exports", () => {
  const drawings = [{...arrow, tool:"area"}, {...arrow,tool:"circle",geometry:{cx:20,cy:40,rx:2,ry:5}}];
  const saved = playlistClipVersion({id:"clip"},{drawings});
  const {pauseMs,overlaySpec} = playerDrawingExport(saved,{startMs:1000,endMs:4000},arrow.sourceId);
  expect(pauseMs).toBe(3000);
  expect(overlaySpec.primitives).toHaveLength(2);
  for(const primitive of overlaySpec.primitives) {
    expect(primitive.type).toBe("line");
    expect(primitive.points[0]).toEqual(primitive.points.at(-1));
    expect(primitive.arrow).toBe(false);
  }
});

test("drawings only accept finite video-space geometry, a registered source and supported tools", () => {
  expect(normalizeClipDrawings([
    null, { ...arrow, tool: "<svg>" }, { ...arrow, sourceId: "blob:unregistered" },
    { ...arrow, atMs: -1 }, { ...arrow, geometry: { ...arrow.geometry, x2: "10" } },
    { ...arrow, geometry: { ...arrow.geometry, y2: Infinity } },
    { ...arrow, geometry: { ...arrow.geometry, x2: 101 } },
    { ...arrow, geometry: { ...arrow.geometry, unexpected: "stripped" } },
  ])).toEqual([{ ...arrow, geometry: { ...arrow.geometry, x1: 49.123 } }]);
  expect(normalizeClipDrawings(Array.from({ length: 100 }, () => arrow))).toHaveLength(MAX_CLIP_DRAWINGS);
});

test("playlist pauses survive edits without rewriting legacy drawings or trusting invalid durations", () => {
  const original = playlistClipVersion({ id: "clip" }, { drawings: [arrow, { ...arrow, atMs: 2200, pauseSeconds: 5 }] });
  const [legacy, timed] = playlistClipVersion(original, { note: "Review" }).playlistEdits.drawings;
  expect(legacy).not.toHaveProperty("pauseSeconds");
  expect(drawingPauseSeconds(legacy.pauseSeconds)).toBe(3);
  expect(timed.pauseSeconds).toBe(5);
  for (const pauseSeconds of [-1, 0, NaN, Infinity, 1000000, "10", null]) {
    expect(normalizeClipDrawings([{ ...arrow, pauseSeconds }])).toEqual([legacy]);
  }
});

test("drawing colors survive playlist edits and only palette values reach the SVG", () => {
  const first = playlistClipVersion({ id: "clip" }, { drawings: [{ ...arrow, color: "red" }] });
  expect(first.playlistEdits.drawings[0].color).toBe("red");
  const rect = { width: 640, height: 360 };
  expect(clipDrawingMarkup(first.playlistEdits.drawings, rect).match(/#ff5746/g)).toHaveLength(2);
  for (const color of [undefined, "constructor", "__proto__", ["red"], 'red" onload="bad']) {
    expect(normalizeClipDrawings([{ ...arrow, color }])).toEqual(normalizeClipDrawings([arrow]));
    expect(clipDrawingMarkup([{ ...arrow, color }], rect)).toBe(clipDrawingMarkup([arrow], rect));
  }
});

test("drawing overrides are independent, and undoing the last shape leaves metadata intact", () => {
  const original = { id: "clip", tags: ["Original"] };
  const first = playlistClipVersion(original, { note: "Review note", drawings: [arrow] });
  const second = playlistClipVersion(original, { note: "Different review" });
  expect(original).toEqual({ id: "clip", tags: ["Original"] });
  expect(second.playlistEdits).toEqual({ note: "Different review" });
  expect(playlistClipVersion(first, { drawings: [] }).playlistEdits).toEqual({ note: "Review note" });
  expect(first.playlistEdits.drawings).toHaveLength(1);
});
