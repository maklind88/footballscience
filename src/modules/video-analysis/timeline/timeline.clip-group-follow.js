import { followPlayer, MAX_TRACK_GAP_MS } from "../services/clipPlayerFollow.js";
import { jointShirts } from "../services/jointShirts.js";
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

// Never trade away an already clear path for more total detections.
// Prefer the existing paths when the shirts are well separated.
export function reconcileTracks(tracks,paths,durationMs) {
  const candidates=paths.map((path,i)=>{
    const points=normalizeTrack(path);
    return points && points.at(-1)[0]>=200 ? {...tracks[i],points} : tracks[i];
  });
  const times=[];
  for(let t=0;t<durationMs;t+=80)times.push(tracks[0].atMs+t);
  const close=encounters(tracks,times);
  if(!close.size)return tracks;
  for(let i=0;i<tracks.length;i++)if(!close.has(i))candidates[i]=tracks[i];
  const baseline=visibility(tracks,times);
  const joint=visibility(candidates,times);
  // Independent trackers can silently follow one shirt together for a
  // long time. A later split alone is not evidence of either identity.
  const safe=tracks.map((track,i)=>baseline[i].limit==null ? track : trim(track,baseline[i].limit));
  const improved=candidates.map((c,i)=>c!==tracks[i] && joint[i].limit==null &&
    joint[i].count>=baseline[i].count+2 && joint[i].last>=baseline[i].last-80);
  if(!improved.some(Boolean))return safe;
  const result=tracks.map((track,i)=>{
    if(!close.has(i))return track;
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
  if(final.some((v,i)=>v.limit!=null || (baseline[i].limit==null && v.count<baseline[i].count-1))
    || !final.some((v,i)=>v.count>=baseline[i].count+2))return safe;
  return result;
}

export async function followMarkedPlayers(video,item,durationMs,signal,progress,peers) {
  const group=peers.length ? jointShirts(video,[...peers,item].map(p=>p.geometry)) : null;
  const solo=await followPlayer(video,item.geometry,item.atMs,durationMs,signal,progress,group);
  const tracks=[...peers,{...item,points:solo.points}];
  const result=group ? reconcileTracks(tracks,group.paths,durationMs) : tracks;
  const changed=result.slice(0,-1).some((p,i)=>p!==peers[i]);
  const current=result.at(-1);
  const lost=current===tracks.at(-1) ? solo.lost : current.points.at(-1)[0]<durationMs-120;
  return {tracks:result,lost,changed};
}
