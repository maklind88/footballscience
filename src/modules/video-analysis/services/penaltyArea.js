import { lineY, paint, stripeSpan } from "./pitchLines.js";
import { fieldTransform, estimatedPlane } from "./pitchProjection.js";

function support(frame,w,h,a,b) {
  let hits=0;
  for(let i=0;i<36;i++){
    const t=(i+.5)/36;
    if (paint(frame,w,h,a.x+t*(b.x-a.x),a.y+t*(b.y-a.y))) hits++;
  }
  return hits/36;
}

// The short sides often end at the video boundary. Search from the two
// ends of the front stripe and intersect each supported ray with the goal line.
function side(frame,w,h,front,goal,anchor,near) {
  const sign=Math.sign(front.m);
  let best=.46, result;
  for(let u=-.055*w;u<=.055*w;u+=2) {
    const x=anchor+u,y=lineY(front,x);
    if (x<.025*w || x>.975*w) continue;
    for(let i=near?10:2;i<=(near?47:20);i++){
      const m=-sign*i/100;
      const distance=(y-lineY(goal,x))/(goal.m-m);
      if (sign*distance<w*.09 || sign*distance>w*.49) continue;
      const visible=sign>0 ? Math.min(w-2-x,distance) : Math.max(2-x,distance);
      const extent=Math.abs(visible/distance);
      if (extent<.16) continue;
      const a={x,y},b={x:x+visible,y:y+m*visible};
      const density=support(frame,w,h,a,b);
      const score=density-.13*Math.abs(u)/(.055*w)+.07*extent;
      if (score>best) {
        best=score;
        result={a,b:{x:x+distance,y:y+m*distance},density,m,extent};
      }
    }
  }
  return result;
}

// Verify independent paint not used to fit the homography. This rules out
// a goal net, a rectangular advertising board or an isolated training grid.
function secondary(frame,w,h,transform,goal,sign,centre) {
  let arc=0,box=0;
  const hit=(d,v)=>{
    const p=transform.pixel(goal-sign*d,centre+v);
    return p && paint(frame,w,h,p.x,p.y,3);
  };
  for(let i=0;i<36;i++){
    const t=(i-17.5)/18;
    if (hit(11+Math.sqrt(9.15**2-(6.5*t)**2),6.5*t)) arc++;
    if (hit(5.5,t*9.16)) box++;
  }
  return {arc,box};
}

export function penaltyPlane(frame,w,h,lines,size) {
  const {length,width}=size;
  for(const front of lines.slice(0,6)){
    const slope=Math.abs(front.m),sign=Math.sign(front.m);
    if (slope<.08 || slope>.44 || front.score<.048*w) continue;
    const span=stripeSpan(frame,w,h,front);
    if (!span || span.density<.62 || span.end-span.start<w*.24) continue;
    const a=sign>0 ? span.start : span.end, b=sign>0 ? span.end : span.start;
    for(const goal of lines.slice(0,10)){
      if (goal.score<.03*w || goal.m*sign<slope*.43 || goal.m*sign>slope*.96) continue;
      const delta=lineY(front,a)-lineY(goal,a);
      if(delta<h*.045 || delta>h*.26) continue;
      const far=side(frame,w,h,front,goal,a,false);
      if (!far) continue;
      const near=side(frame,w,h,front,goal,b,true);
      if (!near || near.m/far.m<1.22 || near.m/far.m>4.8 || far.extent+near.extent<1.15) continue;
      const ratio=(near.b.x-far.b.x)/(near.a.x-far.a.x);
      if (ratio<.58 || ratio>1.36 || support(frame,w,h,far.a,near.a)<.58 ||
        support(frame,w,h,far.b,near.b)<.32) continue;
      const x=sign>0 ? length : 0, y=width/2;
      const points=[far,near].flatMap(({a,b},i)=>{
        const yM=y+(i?20.16:-20.16);
        return [{...a,xM:x-sign*16.5,yM},{...b,xM:x,yM}];
      });
      const transform=fieldTransform(points,w,h);
      if(!transform) continue;
      const {arc,box}=secondary(frame,w,h,transform,x,sign,y);
      if (Math.max(arc,box)<20 || arc+box<28) continue;
      const plane=estimatedPlane(transform,w,h,size,"Penalty area",hit=>Math.abs(hit.xM-x)<=length/3);
      plane.stripes=[[far.a,near.a],[far.b,near.b],[far.a,far.b],[near.a,near.b]];
      return plane;
    }
  }
  return null;
}
