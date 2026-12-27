import { MAX_REACQUIRE_MS } from "./occlusionReturn.js";

// An independent, short-range motion check for coloured shirts. It sees
// the same unfiltered crop as the main tracker, but never learns from its
// chosen position. Neutral or grass-coloured seeds keep the normal path.
const halfW=5,halfH=10;
const area=(2*halfW+1)*(2*halfH+1);

function support(data,stride,k,channel,radius=4) {
  let n=0,x=0,y=0;
  for(let j=-radius-2;j<=radius+2;j++)for(let i=-radius;i<=radius;i++){
    const p=k+4*(j*stride+i);
    if(data[p+channel]-Math.max(data[p+1],data[p+2-channel])<(channel===0?35:14))continue;
    n++;x+=i;y+=j;
  }
  return {n,x:x/(n||1),y:y/(n||1)};
}

// Compare a torso-sized block in adjacent frames. Clip the effect of
// changed pixels (swinging arms, numbers, partial overlap).
function displacement(prev,data,stride,center,vx,vy) {
  let score=Infinity,dx,dy;
  for(let j=-5;j<=5;j++)for(let i=-6;i<=6;i++){
    const u=Math.round(vx)+i,v=Math.round(vy)+j;
    const k=center+4*(v*stride+u);
    let cost=area*((u-vx)**2+(v-vy)**2);
    for(let y=-halfH;y<=halfH && cost<score;y++){
      let a=prev.k+4*(y*stride-halfW),b=k+4*(y*stride-halfW);
      for(let x=-halfW;x<=halfW;x++,a+=4,b+=4){
        cost+=Math.min(180,Math.abs(prev.data[a]-data[b])+Math.abs(prev.data[a+1]-data[b+1])+
          Math.abs(prev.data[a+2]-data[b+2]));
      }
    }
    if(cost<score){score=cost;dx=u;dy=v;}
  }
  return {dx,dy,score:score/area};
}

export function kitMotion(width,height) {
  let prev,x,y,channel,vx=0,vy=0,stopped=false,weak=0,small;
  const observations=new Map();
  function observe(data,w,h,left,top,ms) {
    if(stopped)return;
    if(!prev){
      x=left+(w-1)/2;y=top+(h-1)/2;
      const k=4*Math.floor(w*h/2);
      const red=support(data,w,k,0,2).n,blue=support(data,w,k,2,2).n;
      if(ms!==0 || Math.max(red,blue)<8 || Math.abs(red-blue)<7){stopped=true;return;}
      channel=red>blue?0:2;
      small=support(data,w,k,channel).n<24;
    }else{
      const a=x-left,b=y-top;
      const padX=halfW+7+Math.abs(vx),padY=halfH+6+Math.abs(vy);
      if(ms-prev.ms>100 || prev.w!==w || a<padX || a>=w-padX ||
        b<padY || b>=h-padY){stopped=true;return;}
      const {dx,dy,score}=displacement(prev,data,w,4*(a+w*b),vx,vy);
      if(score>105){stopped=true;return;}
      vx=.45*vx+.55*dx;vy=.45*vy+.55*dy;
      x+=dx;y+=dy;
      const kit=support(data,w,4*(x-left+w*(y-top)),channel);
      weak=kit.n<6 ? weak+1 : 0;
      if(weak>5){stopped=true;return;}
      // Re-centre gradually so a contrasting neighbour cannot pull the
      // patch off the shirt when the two bodies move together.
      if(small && kit.n>=4){
        if(Math.abs(kit.x)>.7)x+=Math.sign(kit.x);
        if(Math.abs(kit.y)>1.4)y+=Math.sign(kit.y);
      }
    }
    if(x<0 || y<0 || x>=width || y>=height){stopped=true;return;}
    prev={data,w,h,ms,left,top,k:4*(x-left+w*(y-top))};
    const core=support(data,w,prev.k,channel);
    // Keep a wide block stable through turns, but place the marker on
    // the visible part of the shirt rather than its trailing edge.
    const offset=!small && core.n>=8 ? core : {x:0,y:0};
    observations.set(ms,{x:x+offset.x,y:y+offset.y,visible:core.n>=6});
  }

  function check(ms,position) {
    const p=observations.get(ms);
    if(!position || !p)return;
    const a=Math.round(position[0]*width/100)-prev.left,b=Math.round(position[1]*height/100)-prev.top;
    if(a<4 || a>=prev.w-4 || b<6 || b>=prev.h-6)return;
    p.empty=support(prev.data,prev.w,4*(a+b*prev.w),channel).n<5;
  }

  function verify(points) {
    if(stopped || weak || !observations.get(points.at(-1)[0])?.visible)return points;
    // Require agreement before separation, then five consecutive frames
    // of divergence after a gap or disappearance of the original colour.
    let missing=0,split=0,start=-1,agreed=0;
    for(let i=1;i<points.length;i++){
      const [ms,cx,cy,gap]=points[i];
      const p=observations.get(ms);
      if(!p)return points;
      const distance=Math.hypot(p.x-cx*width/100,p.y-cy*height/100);
      if(distance<4){start=i;agreed++;}
      const apart=distance>=8;
      missing=apart && p.empty && p.visible ? missing+1 : 0;
      split=apart && (split || (gap && ms-points[i-1][0]>=200)) ? split+1 : 0;
      if(agreed>=3 && ms-points[start][0]<=MAX_REACQUIRE_MS && (missing>=5 || split>=5)){
        if(points.slice(i+1).some(p=>p[3] || !observations.has(p[0])))return points;
        return points.map((point,index)=>{
          if(index<=start)return point;
          const [t,,,breakBefore]=point;
          const q=observations.get(t);
          return [t,q.x*100/width,q.y*100/height,...(breakBefore ? [1] : [])];
        });
      }
    }
    return points;
  }
  return {observe,check,verify};
}
