import { followPlayer, MAX_TRACK_GAP_MS } from "../services/clipPlayerFollow.js";
import { jointShirts } from "../services/jointShirts.js";
import { runVisionBatch } from "../services/fsVisionEngine.js";
import { MAX_REACQUIRE_MS } from "../services/occlusionReturn.js";
import { normalizeTrack, trackAt, tracksAt } from "./timeline.clip-drawing.model.js";

// Keep a fresh batch local to the open editor. A saved list, a correction,
// a different camera, or even a different duration starts a new batch.
export function freshPeers(batch,drawings,item,durationMs) {
  if(!batch || batch.durationMs!==durationMs || batch.after!==JSON.stringify(drawings))return [];
  const peers=drawings.slice(-batch.count);
  return peers.every(p=>p.tool==="track" && p.atMs===item.atMs &&
    p.sourceId===item.sourceId) ? peers : [];
}

function visibility(tracks,times) {
  const stats=tracks.map(()=>({count:0,last:0,limit:null}));
  for(const time of times){
    const {active,hidden}=tracksAt(tracks,time);
    for(const {id} of active){
      const row=stats[id];
      row.count++;
      row.last=time-tracks[id].atMs;
    }
    for(const id of hidden){
      const row=stats[id];
      if(time-tracks[id].atMs-row.last>MAX_TRACK_GAP_MS && trackAt(tracks[id],time)){
        row.limit??=row.last;
      }
    }
  }
  return stats;
}

function trim(track,end) {
  const points=track.points.filter(p=>p[0]<=end);
  return points.length>=2 ? {...track,points} : track;
}

// Compare only continuous, recent motion. Never draw the extrapolated
// positions: they are a veto on taking over a lost teammate's path.
function missDistance(points,index,[time,x,y],{rx,ry}) {
  const [last,cx,cy]=points[index];
  let start=index;
  while(start>0 && !points[start][3] && last-points[start-1][0]<=250)start--;
  const [t,px,py]=points[start];
  if(last-t<100)return null;
  const scale=(time-last)/(last-t);
  return Math.hypot((x-cx-(cx-px)*scale)/rx,(y-cy-(cy-py)*scale)/ry);
}

function guardReturn(track,group) {
  const {points,geometry}=track;
  for(let i=2;i<points.length;i++){
    const point=points[i];
    if(!point[3])continue;
    const late=point[0]-points[i-1][0]>MAX_TRACK_GAP_MS;
    if(late && group.some(peer=>peer!==track &&
      points.slice(i,i+3).some(([ms,x,y])=>{
        const p=trackAt(peer,peer.atMs+ms)?.geometry;
        return p && Math.hypot((x-p.cx)/geometry.rx,(y-p.cy)/geometry.ry)<.58;
      })))return trim(track,points[i-1][0]);
    const own=missDistance(points,i-1,point,geometry);
    if(own==null || own<.45)continue;
    for(const peer of group){
      if(peer===track)continue;
      const age=point[0]-peer.points.at(-1)[0];
      if(age<0 || age>(late ? MAX_REACQUIRE_MS : MAX_TRACK_GAP_MS))continue;
      const other=missDistance(peer.points,peer.points.length-1,point,geometry);
      if(other!=null && other<.3 && other<own/2)return trim(track,points[i-1][0]);
    }
  }
  return track;
}

function diverges(track,candidate) {
  const [t,x,y]=candidate.points.at(-1);
  const prior=trackAt(track,track.atMs+Math.min(t,track.points.at(-1)[0]));
  if(!prior)return false;
  const {cx,cy,rx,ry}=prior.geometry;
  return Math.hypot((x-cx)/rx,(y-cy)/ry)>1;
}

function encounters(tracks,times) {
  const close=new Set();
  for(const t of times){
    const frame=tracks.map(track=>trackAt(track,t)?.geometry);
    for(let i=0;i<frame.length;i++){
      const a=frame[i];
      if(!a)continue;
      for(let j=i+1;j<frame.length;j++){
        const b=frame[j];
        if(b && Math.abs(a.cx-b.cx)<3*Math.min(a.rx,b.rx) &&
          Math.abs(a.cy-b.cy)<Math.min(a.ry,b.ry)){
          close.add(i);close.add(j);
        }
      }
    }
  }
  return close;
}

// One independent path can look complete because it turned back with
// the other shirt. Require both joint paths to agree on entry, continue
// across the gap, then separate while the solo path follows its rival.
function crossedPair(tracks,candidates,i,j) {
  const end=tracks[i].points.at(-1)[0];
  const at=tracks[i].atMs+end;
  const {rx,ry}=tracks[i].geometry;
  const near=(a,b)=>Math.hypot((a.cx-b.cx)/rx,(a.cy-b.cy)/ry)<.55;
  const first=trackAt(tracks[i],at)?.geometry,second=trackAt(tracks[j],at)?.geometry;
  if(!first || !second || Math.abs(first.cx-second.cx)>2*rx || Math.abs(first.cy-second.cy)>ry)return false;
  const dir=Math.sign(second.cx-first.cx);
  for(const offset of [-200,0,400,560]){
    const a=trackAt(candidates[i],at+offset)?.geometry;
    const b=trackAt(candidates[j],at+offset)?.geometry;
    const solo=trackAt(tracks[j],at+offset)?.geometry;
    if(!a || !b || !solo)return false;
    if(offset<=0){
      const original=trackAt(tracks[i],at+offset)?.geometry;
      if(!original || !near(original,a) || !near(solo,b))return false;
      if(offset<0 && (b.cx-a.cx)*dir<1.5*rx)return false;
    }else if(!near(solo,a) || (a.cx-b.cx)*dir<rx ||
      (second.cx-b.cx)*dir<rx || (a.cx-first.cx)*dir<.35*rx)return false;
  }
  return true;
}

// After an extended merge one interrupted proposal alone cannot tell
// us who owns the remaining shirt. Check the actual pair, not another
// simultaneous collision elsewhere on the pitch.
function uncertainReturn(i,tracks,candidates,baseline,joint) {
  const {limit}=baseline[i];
  if(limit==null || !candidates[i].points.some(p=>p[3] && p[0]>limit))return false;
  return tracks.some((peer,j)=>{
    if(j===i || baseline[j].limit==null || Math.abs(limit-baseline[j].limit)>160 ||
      joint[j].last>baseline[j].last+160)return false;
    const at=tracks[i].atMs+Math.max(limit,baseline[j].limit);
    for(let ms=80;ms<=MAX_TRACK_GAP_MS;ms+=80){
      if(trackAt(tracks[i],at+ms) && trackAt(peer,at+ms) &&
        !tracksAt([tracks[i],peer],at+ms).active.length)return true;
    }
    return false;
  });
}

// Never trade away an already clear path for more total detections.
// Prefer the existing paths when the shirts are well separated.
export function reconcileTracks(originals,paths,durationMs) {
  const times=[];
  for(let t=0;t<durationMs;t+=80)times.push(originals[0].atMs+t);
  const close=encounters(originals,times);
  if(!close.size)return originals;
  const tracks=originals.map((track,i)=>close.has(i) ? guardReturn(track,originals) : track);
  const proposals=paths.map((path,i)=>{
    const points=normalizeTrack(path);
    return close.has(i) && points && points.at(-1)[0]>=200 ? {...tracks[i],points} : tracks[i];
  });
  const candidates=proposals.map((p,i)=>p===tracks[i] ? p : guardReturn(p,proposals));
  const baseline=visibility(tracks,times);
  const joint=visibility(candidates,times);
  // Independent trackers can silently follow one shirt together for a
  // long time. A later split alone is not evidence of either identity.
  const safe=tracks.map((track,i)=>baseline[i].limit==null ? track : trim(track,baseline[i].limit));
  const improved=candidates.map((c,i)=>c!==tracks[i] && joint[i].limit==null &&
    joint[i].count>=baseline[i].count+2 && joint[i].last>=baseline[i].last-80 &&
    !uncertainReturn(i,tracks,candidates,baseline,joint));
  if(!improved.some(Boolean))return safe;
  const switched=new Set();
  for(let i=0;i<tracks.length;i++){
    if(!improved[i] || joint[i].last<durationMs-120)continue;
    for(const j of close){
      if(i!==j && baseline[j].last>=durationMs-120 && joint[j].last>=durationMs-120 &&
        joint[j].limit==null && joint[j].count>=baseline[j].count-4 &&
        diverges(tracks[j],candidates[j]) && crossedPair(tracks,candidates,i,j))switched.add(j);
    }
  }
  const result=tracks.map((track,i)=>{
    if(!close.has(i))return track;
    if(switched.has(i))return candidates[i];
    if(improved[i]){
      if(baseline[i].last>=durationMs-120 && diverges(track,candidates[i]))return safe[i];
      return candidates[i];
    }
    // A weaker path can have followed a stronger neighbour for the
    // remainder of the clip. Only discard its ambiguous, hidden tail.
    const {last,limit}=baseline[i];
    return limit==null && last<track.points.at(-1)[0]-250 ? trim(track,last) : safe[i];
  });
  const final=visibility(result,times);
  if(final.some((v,i)=>v.limit!=null || (baseline[i].limit==null && v.count<baseline[i].count-(switched.has(i)?4:1)))
    || !final.some((v,i)=>v.count>=baseline[i].count+2))return safe;
  return result;
}

export async function followMarkedPlayers(video,item,durationMs,signal,progress,peers,previous) {
  let shown=-1;
  const update=(ms,checking)=>{
    if(ms<shown && !checking)return;
    shown=ms;
    progress(ms,checking);
  };
  const {group,solo,vision}=await runVisionBatch(video,item,durationMs,signal,previous,async frames=>{
    const group=peers.length ? jointShirts(video,[...peers,item].map(p=>p.geometry)) : null;
    const solo=await followPlayer(video,item.geometry,item.atMs,durationMs,signal,update,group,frames);
    return {group,solo};
  });
  const tracks=[...peers,{...item,points:solo.points}];
  const result=group ? reconcileTracks(tracks,group.paths,durationMs) : tracks;
  const changed=result.slice(0,-1).some((p,i)=>p!==peers[i]);
  const current=result.at(-1);
  const lost=current===tracks.at(-1) ? solo.lost : current.points.at(-1)[0]<durationMs-120;
  return {tracks:result,lost,changed,vision};
}
