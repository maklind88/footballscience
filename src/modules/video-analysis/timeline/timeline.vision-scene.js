import { tracksAt, trackAt } from "./timeline.clip-drawing.model.js";

export function projectPlayers(entries,plane) {
  if(!plane)return [];
  return entries.flatMap(entry=>{
    const {cx,cy,ry}=entry.geometry;
    const groundPoint={x:cx/100,y:(cy+ry)/100};
    const result=plane.project([{groundPoint}]);
    if(!result)return [];
    const [x,y]=result.positions[0];
    return [{...entry,groundPoint,x,y}];
  });
}

// A projected ball is a ground estimate, not a measured 3D trajectory.
// Do not attribute control on one frame, during a pass, or in a duel.
export function controlWindow() {
  let history=[];
  return (ms,players,ball,obscured)=>{
    const ranked=ball && !obscured && players.length>=2 ? players.map(p=>({
      id:p.id,d:Math.hypot(ball.x-p.x,ball.y-p.y),
    })).sort((a,b)=>a.d-b.d) : [];
    if(!ranked.length || ranked[0].d>1.55 || ranked[1].d-ranked[0].d<1){
      history=[];
      return null;
    }
    const id=ranked[0].id;
    const prev=history.at(-1);
    if(prev && (prev.id!==id || ms<prev.ms || ms-prev.ms>155))history=[];
    if(history.at(-1)?.ms!==ms)history.push({ms,id,x:ball.x,y:ball.y});
    history=history.filter(p=>ms-p.ms<=450);
    const start=history[0],elapsed=ms-start.ms;
    if(history.length<3 || elapsed<220 || Math.hypot(start.x-ball.x,start.y-ball.y)>elapsed*.011)return null;
    return id;
  };
}

export function projectedScene(){
  const control=controlWindow();
  return (ms,active,hidden,ballTrack,plane)=>{
    const players=projectPlayers(active,plane);
    const mark=ballTrack && trackAt(ballTrack,ms);
    const ball=mark && plane ? projectPlayers([mark],plane)[0] : null;
    const uncertain=hidden.length>0 || players.length!==active.length;
    const owner=control(ms,players,ball,uncertain);
    return {players,ball,owner};
  };
}

export function ballOverlay(ball,rect){
  if(!ball || !rect)return "";
  const {cx,cy}=ball.geometry;
  return `<circle data-vision-ball cx="${cx*rect.width/100}" cy="${cy*rect.height/100}" r="10" stroke="white" stroke-width="2"/>`;
}

// Positions are sparse by design: if A disappears, B remains B, including
// its colour, distance anchor and running trail. No interpolation across gaps.
export function visionReplayFrame(tracks,ballTrack,pair){
  const project=projectedScene();
  return (ms,profile,plane)=>{
    const {active,hidden}=tracksAt(tracks,ms);
    const {players,ball,owner}=project(ms,active,hidden,ballTrack,plane);
    if(!players.length && !ball)return null;
    const positions=Array(tracks.length).fill(null);
    for(const p of players)positions[p.id]=[p.x,p.y];
    const size=plane.project([players[0] || ball]);
    return {
      length:size.length,width:size.width,training:size.training,estimated:true,assisted:true,
      positions,pair,owner,ball:ball ? [ball.x,ball.y] : null,
    };
  };
}
