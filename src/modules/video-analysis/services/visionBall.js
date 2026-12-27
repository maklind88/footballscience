import { fixedFrames } from "./clipPlayerFollow.js";
import { localFrames, readPixels, runVisionBatch } from "./fsVisionEngine.js";

// A coach seeds the ball. Only small bright, compact patches surrounded by
// turf are eligible. Ignore white socks, pitch paint and pixels off screen.
const size=81, mid=40;
export function ballFinder(){
  const light=new Uint8Array(size*size);
  const queue=new Int32Array(size*size);
  const neighbours=[-size-1,-size,-size+1,-1,1,size-1,size,size+1];
  return (pixels,x,y,reference,limit)=>{
    for(let k=size;k<light.length-size;k++){
      if(!((k+1)%size) || !(k%size))continue;
      const i=4*k,r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      light[k]=r>146 && g>145 && b>119 && Math.max(r,g)-b<65 && Math.abs(r-g)<41 ? 1 : 0;
    }
    let first,second=Infinity;
    for(let i=size;i<light.length-size;i++){
      if(!light[i])continue;
      let l=size,t=size,r=0,b=0,n=1,sx=0,sy=0,peak=0;
      queue[0]=i;
      light[i]=0;
      for(let j=0;j<n;j++){
        const k=queue[j],u=k%size,v=(k-u)/size;
        sx+=u;sy+=v;
        peak=Math.max(peak,pixels[4*k+2]);
        l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
        for(const d of neighbours)if(light[k+d]){
          light[k+d]=0;
          queue[n++]=k+d;
        }
      }
      const w=r-l+1,h=b-t+1;
      if(n<3 || n>122 || peak<136 || Math.max(w,h)>14 || Math.min(w,h)<2 ||
        w>2*h || h>2*w || n<.36*w*h || l<5 || t<5 || b>size-6 || r>size-6)continue;
      const dx=sx/n-mid,dy=sy/n-mid;
      const distance=Math.hypot(dx,dy);
      if(distance>limit)continue;
      let grass=0,bright=0;
      for(let k=0;k<12;k++){
        const rad=Math.max(w,h)/2+3;
        const u=Math.round((r+l)/2+rad*Math.cos(k*Math.PI/6));
        const v=Math.round((b+t)/2+rad*Math.sin(k*Math.PI/6));
        if(u<0 || v<0 || u>=size || v>=size)continue;
        const q=4*(u+v*size);
        if(pixels[q+1]>pixels[q+2]+18 && pixels[q+1]>pixels[q]-14)grass++;
        if(pixels[q+2]>135 && pixels[q+1]>143)bright++;
      }
      if(grass<7 || bright>2)continue;
      const scale=reference ? Math.abs(Math.log(n/reference.n)) : 0;
      if(scale>1.62)continue;
      const score=distance+scale*3+(12-grass)*.42;
      if(!first || score<first.score){
        second=first?.score ?? Infinity;
        first={x:x+dx,y:y+dy,n,score};
      }else second=Math.min(score,second);
    }
    return first && second-first.score>2.4 ? first : null;
  };
}

export function ballMotion(width,height,seed) {
  const find=ballFinder(),points=[];
  let last,origin,vx=0,vy=0,lastMs=0;
  const pending=[];
  function read(ctx,frame,ms){
    const dt=ms-lastMs;
    if(dt>350)return false;
    const predict=Math.min(100,dt);
    const x=Math.round(last ? last.x+predict*vx : seed.x*width/100);
    const y=Math.round(last ? last.y+predict*vy : seed.y*height/100);
    const data=readPixels(ctx,frame,mid-x,mid-y,width,height,size,size);
    const ball=find(data,x,y,origin,!last ? 9 : points.length===1 ? 23 : Math.min(31,10+.105*dt));
    if(!ball)return !!last;
    // A touch can reverse the direction instantly. Require a short run
    // of fresh observations after a break, not a single bright boot.
    // Velocity is reset at the gap. Allow the first confirming sample
    // to establish its new direction before enforcing the tighter gate.
    const changed=last && Math.hypot(ball.x-x,ball.y-y)>(pending.length===1 ? 13 : 9);
    if(pending.length && (dt>100 || changed))return false;
    if(last){
      const gain=points.length===1 ? .85 : .57;
      if(changed || dt>100)vx=vy=0;
      else{
        vx+=gain*((ball.x-last.x)/dt-vx);
        vy+=gain*((ball.y-last.y)/dt-vy);
      }
    }else origin=ball;
    last=ball;
    lastMs=ms;
    const observation=[ms,100*ball.x/width,100*ball.y/height,...(dt>100 ? [1] : [])];
    if(dt>100 || (changed && points.length>=2) || pending.length){
      pending.push(observation);
      if(pending.length===3)points.push(...pending.splice(0));
    }else points.push(observation);
    return true;
  }
  return {points,read};
}

// Corrections belong only to this open preview. Keep a gap, not an
// invented straight pass from the previous observation to the new seed.
export function continueBall(previous,next){
  if(!previous || previous.sourceId!==next.sourceId || previous.src!==next.src ||
    next.atMs<=previous.atMs)return next;
  const offset=next.atMs-previous.atMs;
  const prefix=previous.points.filter(([ms])=>ms<offset);
  const suffix=next.points.map(([ms,...rest])=>[ms+offset,...rest]);
  suffix[0].push(1);
  if(prefix.length+suffix.length>1800)throw new Error("Ball track limit reached.");
  return {...previous,points:[...prefix,...suffix]};
}

export async function followBall(video,item,duration,signal,progress,cache){
  if(!localFrames(video.currentSrc))throw new Error("Connect the original video to track the ball.");
  const doc=video.ownerDocument, canvas=doc.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const scale=Math.min(1,1120/video.videoWidth);
  const src=video.currentSrc;
  const seed={x:item.geometry.cx,y:item.geometry.cy};
  const run=async frames=>{
    const motion=ballMotion(Math.round(video.videoWidth*scale),Math.round(video.videoHeight*scale),seed);
    if(!motion.read(ctx,video,0))throw new Error("Select the ball on clear grass.");
    const consume=(ms,frame)=>{
      progress(ms);
      return motion.read(ctx,frame,ms);
    };
    if(frames?.replay)await frames.replay(signal,consume);
    else {
      const scan=doc.createElement("video");
      scan.muted=scan.playsInline=true;
      if(video.crossOrigin)scan.crossOrigin=video.crossOrigin;
      try {
        await fixedFrames(scan,src,item.atMs,duration,signal,ms=>consume(ms,scan));
      } finally {
        scan.pause();
        scan.removeAttribute("src");
        scan.load();
      }
    }
    signal.throwIfAborted();
    const points=motion.points;
    if(points.length<4 || points.at(-1)[0]<200)throw new Error("Ball lost. Choose a clearer frame.");
    return {track:{...item,points},lost:points.at(-1)[0]<duration};
  };
  // Borrow an existing window, but never evict the player cache on a
  // failed ball seed. No cached image leaves the open editor.
  try {
    const previous=cache?.matches(video,item,duration) ? {...cache,dispose(){}} : null;
    return await runVisionBatch(video,item,duration,signal,previous,run);
  } finally { canvas.width=0; }
}
