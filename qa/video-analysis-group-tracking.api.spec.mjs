import { test, expect } from "@playwright/test";
import { assignShirts, jointShirts } from "../src/modules/video-analysis/services/jointShirts.js";
import { freshPeers, reconcileTracks } from "../src/modules/video-analysis/timeline/timeline.clip-group-follow.js";
import { normalizeClipDrawings, tracksAt, trackAt } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";

const mark=(x,points)=>({
  sourceId:"local-video-"+"a".repeat(40),atMs:5000,tool:"track",
  geometry:{cx:x,cy:50,rx:1.9,ry:5.4},points
});
const line=(x,n=15)=>Array.from({length:n+1},(_,i)=>[100*i,x,50]);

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
