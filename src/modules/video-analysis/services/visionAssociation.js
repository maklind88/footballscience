import { MAX_REACQUIRE_MS } from "./occlusionReturn.js";

// Positions are in the fixed tracking raster, time is source milliseconds.
// Keep several nearby tracks alive even for a single selected player.
function cost(track,box,ms) {
  const a=track.last,dt=Math.abs(ms-track.ms);
  if(!dt || a.kind!==box.kind || dt>MAX_REACQUIRE_MS)return Infinity;
  const t=Math.min(dt,750);
  const x=a.x+track.vx*t,y=a.y+track.vy*t;
  const distance=Math.hypot(box.x-x,box.y-y);
  const size=Math.abs(Math.log(box.count/track.area));
  const brightness=Math.abs(box.tone-track.tone);
  if(distance>Math.min(29,12+dt*.036) || size>1.45 || brightness>60)return Infinity;
  return distance+size*3+brightness*.06+Math.min(dt/150,6);
}

function best(entries) {
  let winner,first=Infinity,second=Infinity;
  for(const e of entries){
    if(e.score<first){second=first;first=e.score;winner=e;}
    else if(e.score<second)second=e.score;
  }
  return second-first>1.8 ? winner : undefined;
}

// Only mutual, unambiguous matches can extend a track. A near tie is
// deliberately left empty rather than passed to the next best neighbour.
export function associateKits() {
  let active=[];
  return (ms,boxes)=>{
    active=active.filter(t=>Math.abs(ms-t.ms)<=MAX_REACQUIRE_MS);
    const owners=new Map(),offers=new Map(boxes.map(b=>[b,[]]));
    const preferred=new Map();
    for(const track of active){
      const rows=[];
      for(const box of boxes){
        const score=cost(track,box,ms);
        if(!Number.isFinite(score))continue;
        const row={track,box,score};
        rows.push(row);
        offers.get(box).push(row);
      }
      preferred.set(track,best(rows));
    }
    for(const [box,rows] of offers){
      const match=best(rows);
      if(match && preferred.get(match.track)===match){
        const track=match.track,dt=Math.abs(ms-track.ms);
        const gain=track.length===1 ? .75 : .4;
        track.vx+=gain*((box.x-track.last.x)/dt-track.vx);
        // A number or shorts can shift the vertical centre of a small
        // torso much faster than a player actually moves up the pitch.
        track.vy+=.25*((box.y-track.last.y)/dt-track.vy);
        track.area+=.18*(box.count-track.area);
        track.tone+=.18*(box.tone-track.tone);
        track.last=box;track.ms=ms;track.length++;
        owners.set(box,track);
      }else if(!rows.length){
        const track={last:box,ms,vx:0,vy:0,area:box.count,tone:box.tone,length:1};
        active.push(track);
        owners.set(box,track);
      }
    }
    return owners;
  };
}

export function clickedKit(boxes,x,y) {
  const nearby=boxes.map(box=>({box,score:Math.hypot(x-box.x,y-box.y)}))
    .filter(({box,score})=>score<=Math.min(12,4+box.h*.34));
  return best(nearby)?.box;
}

// Re-run assignment from the end with fresh velocity and appearance state.
// No video is copied or decoded for this pass: both directions refer to
// the exact same detection objects, not just nearby image coordinates.
export function roundTrip(frames) {
  const reverse=associateKits();
  const last=frames.at(-1);
  if(!last?.target)return;
  let track;
  const agreed=new Map();
  for(let i=frames.length-1;i>=0;i--){
    const {ms,boxes,target}=frames[i];
    const owners=reverse(ms,boxes);
    if(i===frames.length-1)track=owners.get(target);
    if(!track)return;
    const back=boxes.find(b=>owners.get(b)===track);
    if(back && target && back!==target)return;
    if(back && back===target)agreed.set(ms,back);
  }
  return agreed.has(0) ? agreed : undefined;
}
