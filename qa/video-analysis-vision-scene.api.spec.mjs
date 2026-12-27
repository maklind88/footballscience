import { test, expect } from "@playwright/test";
import { ballFinder, ballMotion, continueBall } from "../src/modules/video-analysis/services/visionBall.js";
import { controlWindow, visionReplayFrame } from "../src/modules/video-analysis/timeline/timeline.vision-scene.js";
import { trackAt, normalizeClipDrawings } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";

function patch(...objects){
  const pixels=new Uint8Array(81*81*4);
  for(let y=0;y<81;y++)for(let x=0;x<81;x++){
    const white=objects.some(([u,v,w=4,h=4])=>x>=u && x<u+w && y>=v && y<v+h);
    pixels.set(white ? [230,235,230,255] : [72,113,26,255],4*(y*81+x));
  }
  return pixels;
}
test("a ball seed needs one compact spot on grass, not paint, socks or an ambiguous pair",()=>{
  const find=ballFinder();
  const select=(...objects)=>find(patch(...objects),300,185,null,10);
  expect(select([38,38])).toMatchObject({x:299.5,y:184.5});
  expect(select([37,0,3,81])).toBeNull();
  expect(select([39,37,4,13])).toBeNull();
  expect(select([33,38],[44,38])).toBeNull();
  expect(select()).toBeNull();
});

test("a single glint after a disappearance is not a return; a confirmed return starts a new segment",()=>{
  let data=patch([38,38]);
  const ctx={clearRect(){},drawImage(){},getImageData(){return {data};}};
  const motion=ballMotion(640,360,{x:50,y:50});
  for(const ms of [0,67,133])motion.read(ctx,{},ms);
  data=patch();
  motion.read(ctx,{},200);
  data=patch([38,38]);
  motion.read(ctx,{},267);
  expect(motion.points.at(-1)[0]).toBe(133);
  for(const ms of [333,400])motion.read(ctx,{},ms);
  expect(motion.points[3][3]).toBe(1);
  expect(trackAt({atMs:0,points:motion.points},210)).toBeNull();
  expect(motion.read(ctx,{},800)).toBe(false);
});

test("a fresh ball seed replaces only the tail of this preview, never another camera or playlist drawing",()=>{
  const a={sourceId:"local-video-"+"a".repeat(40),src:"blob:m",atMs:4000,tool:"ball",points:[[0,3,4],[100,4,5],[200,5,6]]};
  const b={...a,atMs:4150,points:[[0,8,9],[100,9,10]]};
  const joined=continueBall(a,b);
  expect(joined.points).toEqual([[0,3,4],[100,4,5],[150,8,9,1],[250,9,10]]);
  expect(trackAt(joined,4120)).toBeNull();
  expect(continueBall({...a,src:"blob:b"},b)).toBe(b);
  expect(continueBall({...a,sourceId:"elsewhere"},b)).toBe(b);
  expect(normalizeClipDrawings([joined])).toEqual([]);
});

test("control requires sustained measured proximity and clears on an occlusion, duel, rewind or missing ball",()=>{
  const check=controlWindow(),a={id:0,x:1,y:0},b={id:2,x:9,y:1},ball={x:1,y:1};
  const confirm=()=>{
    for(const t of [0,100,200])expect(check(t,[a,b],ball)).toBeNull();
    expect(check(250,[a,b],ball)).toBe(0);
  };
  confirm();
  expect(check(300,[a,b],ball,true)).toBeNull();
  confirm();
  expect(check(300,[a,{...b,x:2}],ball)).toBeNull();
  confirm();
  expect(check(300,[a,b],null)).toBeNull();
  confirm();
  expect(check(100,[a,b],ball)).toBeNull();
  for(const t of [200,300,400])expect(check(t,[a],ball)).toBeNull();
});

test("3D uses only visible 2D positions, preserves missing slots and the selected distance pair",()=>{
  const plane={project:([{groundPoint:p}])=>p.x>.9 ? null :
    {length:105,width:68,positions:[[p.x*100,p.y*100]]}};
  const tracks=[10,20,30,95].map((x,i)=>({atMs:0,geometry:{ry:5,rx:2},
    points:[[0,x,20],i===0 ? [200,x,20,1] : [200,x,20]]}));
  const ball={atMs:0,points:[[0,25,11],[200,26,11]],geometry:{ry:0}};
  const frame=visionReplayFrame(tracks,ball,[1,2]);
  expect(frame(100,null,plane)).toMatchObject({pair:[1,2],positions:[null,[20,25],[30,25],null],
    ball:[25.5,11],owner:null,assisted:true,estimated:true});
  expect(frame(100,null,null)).toBeNull();
  expect(frame(300,null,plane)).toBeNull();
  expect(frame(0,null,plane).positions[0]).toEqual([10,25]);
});
