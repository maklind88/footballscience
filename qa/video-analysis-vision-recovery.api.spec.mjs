import { test, expect } from "@playwright/test";
import { nearbyKits } from "../src/modules/video-analysis/services/nearbyKits.js";
import { associateKits, clickedKit, roundTrip } from "../src/modules/video-analysis/services/visionAssociation.js";
import { visionRecovery } from "../src/modules/video-analysis/services/visionRecovery.js";
import { normalizeTrack, trackAt } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";

const shirt=(x,kind=2)=>({x,y:50,kind,w:7,h:13,count:91,tone:80});
const side=81;
function patch(players) {
  const rgba=new Uint8ClampedArray(side*side*4);
  for(let i=0;i<side*side;i++)rgba.set([78,122,42,255],4*i);
  for(const [x,kind] of players){
    for(let j=34;j<=46;j++)for(let i=x-3;i<=x+3;i++){
      rgba.set(kind===1 ? [237,231,217,255] : [55,61,141,255],4*(j*side+i));
    }
  }
  return rgba;
}

test("one click detects nearby shirts without treating pitch lines or clipped bodies as players",()=>{
  const rgba=patch([[2,1],[40,2],[65,1]]);
  for(let x=0;x<side;x++)rgba.set([240,240,240,255],4*(12*side+x));
  const boxes=nearbyKits(side,side)(rgba,10,10);
  expect(boxes.map(b=>[b.x,b.y,b.kind])).toEqual([[50,50,2],[75,50,1]]);
  expect(clickedKit(boxes,50,50)).toBe(boxes[0]);
  expect(clickedKit([shirt(45),shirt(55)],50,50)).toBeUndefined();
  expect(clickedKit(boxes,10,20)).toBeUndefined();
});

test("a shared detection stays unassigned and distinct teammates retain their original identities",()=>{
  const assign=associateKits();
  const left=shirt(43),right=shirt(57);
  const first=assign(0,[left,right]);
  const merged=shirt(50);
  expect(assign(67,[merged]).has(merged)).toBe(false);
  const a=shirt(44),b=shirt(56);
  const split=assign(133,[b,a]);
  expect(split.get(b)).toBe(first.get(right));
  expect(split.get(a)).toBe(first.get(left));
  expect(new Set(split.values()).size).toBe(2);
});

test("the reverse pass rejects a path that ends on a different shirt than its seed",()=>{
  const frames=Array.from({length:12},(_,i)=>{
    const boxes=[shirt(32+i),shirt(68-i)];
    return {ms:67*i,boxes,target:boxes[0]};
  });
  expect(roundTrip(frames)?.size).toBe(12);
  frames[8].target=frames[8].boxes[1];
  expect(roundTrip(frames)).toBeUndefined();
  frames[8].target=undefined;
  expect(roundTrip(frames)?.size).toBe(11);
  frames[0].target=undefined;
  expect(roundTrip(frames)).toBeUndefined();
});

function recover({hidden=[5,6,7],last=15,peers=[],opponent=false,rival=false}={}) {
  const scene=visionRecovery(100,100,side,side);
  const original=[];
  for(let i=0;i<=last;i++){
    const players=hidden.includes(i)?[]:[[40+i,opponent && i>=8?1:2]];
    if(rival && i<=4)players.push([52+i,2]);
    scene.observe(patch(players),10,10,i*67);
    if(i<5)original.push([i*67,50+i,50]);
  }
  return {original,result:scene.extend(original,last*67,peers)};
}

test("a confirmed return extends a lost track without filling the hidden interval on rewind",()=>{
  const {result,original}=recover();
  expect(result).not.toBe(original);
  expect(original).toHaveLength(5);
  expect(result[5]).toEqual([536,58,50,1]);
  const saved=normalizeTrack(result);
  const item={points:saved,atMs:7000,geometry:{rx:2,ry:5}};
  expect(trackAt(item,8005).geometry.cx).toBeCloseTo(65);
  expect(trackAt(item,7500)).toBeNull();
  expect(trackAt(item,7268).geometry.cx).toBeCloseTo(54);
});

test("a glimpse, an opponent, a rival, a long gap or an occupied shirt never extends a lost track",()=>{
  for(const trial of [
    {last:11},
    {opponent:true},
    {rival:true},
    {hidden:Array.from({length:11},(_,i)=>i+5),last:22},
    {peers:[[[603,59,50]]]}
  ]){
    const {result,original}=recover(trial);
    expect(result,JSON.stringify(trial)).toBe(original);
  }
});

test("a solitary seed cannot restart on a later shirt without early agreement",()=>{
  const scene=visionRecovery(100,100,side,side);
  for(let i=0;i<16;i++)scene.observe(patch(i>0 && i<4?[]:[[40,2]]),10,10,i*67);
  const points=[[0,50,50]];
  expect(scene.extend(points,1005)).toBe(points);
});
