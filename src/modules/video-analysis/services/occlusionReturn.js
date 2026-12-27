// Do not relax the ordinary matcher or the collision timeout. Only a
// separately verified reappearance may start a segment after a longer gap.
export const MAX_TRACK_GAP_MS=650;
export const MAX_REACQUIRE_MS=1600;

export function returnPrediction(points,ms,w,h) {
  const [last,x,y]=points.at(-1);
  const dt=ms-last;
  if(dt<=MAX_TRACK_GAP_MS || dt>MAX_REACQUIRE_MS)return;
  let i=points.length-1;
  while(i && !points[i][3] && last-points[i-1][0]<=330)i--;
  const [t,u,v]=points[i];
  if(last-t<180)return;
  const vx=(x-u)*w/(100*(last-t)),vy=(y-v)*h/(100*(last-t));
  // Short-term pan and running velocity are useful priors, not positions.
  const horizon=Math.min(dt,850)+.55*Math.max(0,dt-850);
  return {x:Math.round(x*w/100+vx*horizon),y:Math.round(y*h/100+vy*horizon),vx,vy};
}

// Strong appearance is required even at the exact projected location.
// In particular, motion alone cannot break a tie between identical shirts.
export function distinctReturn(options) {
  const [best,...others]=options;
  if(!best || best.fit<.57 || best.score<.5 || others.some(c=>
    c.fit>=best.fit-.065 || c.score>=best.score-.075))return;
  return best;
}

export function confirmReturn(state,point,ms,prediction,w,h) {
  if(!point){state.sequence=null;return;}
  const sequence=state.sequence??=[];
  const prev=sequence.at(-1);
  if(prev){
    const dt=ms-prev.ms;
    const dx=point.x-prev.x,dy=point.y-prev.y;
    const prior=sequence.at(-2);
    if(dt<=0 || dt>110 || Math.hypot(dx-prediction.vx*dt,dy-prediction.vy*dt)>5 ||
      (prior && Math.hypot(dx-prev.x+prior.x,dy-prev.y+prior.y)>4))sequence.length=0;
  }
  sequence.push({x:point.x,y:point.y,ms,isolated:point.isolated});
  if(sequence.length<(sequence.some(p=>p.isolated)?5:3))return;
  state.sequence=null;
  return sequence.map(({ms,x,y},i)=>[ms,100*x/w,100*y/h,...(i?[]:[1])]);
}
