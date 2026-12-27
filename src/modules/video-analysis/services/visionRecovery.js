import { readPixels } from "./fsVisionEngine.js";
import { nearbyKits } from "./nearbyKits.js";
import { associateKits, clickedKit, roundTrip } from "./visionAssociation.js";
import { MAX_TRACK_GAP_MS } from "./occlusionReturn.js";

// A short disappearance can leave both passes on the same wrong shirt.
// Veto the return if a nearby teammate was already in its path and
// disappeared too. A player still visible separately is not a rival.
function contested(frames,previous,frame) {
  const target=frame.target;
  for(const entry of frames){
    if(entry.ms>previous || entry.ms<previous-450 || !entry.target)continue;
    const own=entry.target;
    for(const b of entry.boxes){
      if(b===own || b.kind!==target.kind || Math.hypot(b.x-own.x,b.y-own.y)>13)continue;
      const distance=Math.hypot(b.x-target.x,b.y-target.y);
      if(distance>14 || distance+2>=Math.hypot(own.x-target.x,own.y-target.y))continue;
      if(!frame.boxes.some(c=>c!==target && c.kind===b.kind && Math.hypot(c.x-b.x,c.y-b.y)<12))return true;
    }
  }
  return false;
}

export function visionRecovery(width,height,w,h) {
  const detect=nearbyKits(w,h);
  const assign=associateKits();
  const frames=[];
  let selected;
  function observe(data,left,top,ms) {
    if(ms && !recent(ms))return;
    const boxes=detect(data,left,top);
    const owners=assign(ms,boxes);
    if(!ms)selected=owners.get(clickedKit(boxes,left+(w-1)/2,top+(h-1)/2));
    if(!selected)return;
    const target=boxes.find(box=>owners.get(box)===selected);
    frames.push({ms,boxes,target});
  }
  function recent(ms) {
    return selected && ms-selected.ms<=MAX_TRACK_GAP_MS;
  }
  function search(ctx,frame,ms) {
    if(!recent(ms))return;
    const left=Math.round(selected.last.x)-(w-1)/2;
    const top=Math.round(selected.last.y)-(h-1)/2;
    const data=readPixels(ctx,frame,-left,-top,width,height,w,h);
    observe(data,left,top,ms);
  }
  function atEdge(left,top) {
    if(!selected)return false;
    return Math.abs(selected.last.x-left-w/2)>w/2-20 ||
      Math.abs(selected.last.y-top-h/2)>h/2-24;
  }

  function extend(points,end,peers) {
    const [last]=points.at(-1);
    if(last>=end || frames.at(-1)?.ms!==end)return points;
    const confirmed=roundTrip(frames);
    if(!confirmed)return points;
    // Do not identify a player from a lone click followed immediately
    // by a blank interval. Establish a moving or stationary seed first.
    if(frames.slice(0,4).some(f=>!confirmed.has(f.ms)))return points;
    const common=points.filter(p=>confirmed.has(p[0])).slice(-6);
    if(!common.length || last-common.at(-1)[0]>135)return points;
    let dx=0,dy=0;
    for(const [ms,x,y] of common){
      const box=confirmed.get(ms);
      const u=x*width/100-box.x,v=y*height/100-box.y;
      if(Math.hypot(u,v)>11)return points;
      dx+=u/common.length;dy+=v/common.length;
    }
    // Preserve the original click offset. Never take over a neighbour
    // that the coach has already marked.
    const tail=[];
    let previous=last,run=0;
    for(const frame of frames){
      const {ms}=frame;
      if(ms<=last)continue;
      const box=confirmed.get(ms);
      if(!box)continue;
      if(ms-previous>MAX_TRACK_GAP_MS)return points;
      const x=box.x+dx,y=box.y+dy;
      if(x<0 || y<0 || x>=width || y>=height)return points;
      if(peers?.some(path=>{
        const p=path.find(q=>q[0]===ms);
        return p && Math.hypot(x-p[1]*width/100,y-p[2]*height/100)<10;
      }))return points;
      const gap=ms-previous>100;
      if(gap){
        if((run>0 && run<5) || contested(frames,previous,frame))return points;
        run=0;
      }
      tail.push([ms,x*100/width,y*100/height,...(gap ? [1] : [])]);
      previous=ms;
      run++;
    }
    // Hold out the entire proposal until the last run is confirmed.
    return run>=5 && points.length+tail.length<=120 ? points.concat(tail) : points;
  }
  return {observe,search,atEdge,recent,extend};
}
