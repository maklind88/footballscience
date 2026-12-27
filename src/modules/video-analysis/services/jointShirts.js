import { MAX_TRACK_GAP_MS, returnPrediction, distinctReturn, confirmReturn } from "./occlusionReturn.js";

// Private, short-lived appearance samples. A group uses one decoder and
// reads only small crops around the coach's marks, never a full pitch.
const size=97, mid=(size-1)/2;
const offsets=[];
for(let y=-12;y<=12;y+=2)for(let x=-6;x<=6;x+=2)offsets.push(y*size+x);

function patch(ctx,video,width,height,x,y) {
  ctx.clearRect(0,0,size,size);
  ctx.drawImage(video,mid-x,mid-y,width,height);
  const data=ctx.getImageData(0,0,size,size).data;
  const lum=new Float32Array(size*size);
  for(let i=0;i<lum.length;i++){
    const j=4*i;
    lum[i]=(data[j]+2*data[j+1]+data[j+2])*.25;
  }
  return {lum,data};
}

function colour(data,k) {
  let r=0,g=0,b=0,light=0,blue=0;
  for(let y=-5;y<=5;y++)for(let x=-3;x<=3;x++){
    const i=(k+y*size+x)*4;
    r+=data[i];g+=data[i+1];b+=data[i+2];
    if(Math.min(data[i],data[i+1],data[i+2]+24)>155)light++;
    if(data[i+2]>Math.max(data[i],data[i+1])+12 && data[i+1]<165)blue++;
  }
  return {r:r/77,g:g/77,b:b/77,light,blue};
}

function sameKit(a,b) {
  // A number or a stripe can change the mean without changing the kit.
  // Require actual pixels from the original colour, not just contrast.
  if(a.blue>=12 && a.blue>a.light && b.blue<Math.max(6,a.blue*.16))return false;
  if(a.light>=22 && a.light>a.blue && b.light<Math.max(9,a.light*.24))return false;
  const r=a.r-b.r,g=a.g-b.g,blue=a.b-b.b;
  return Math.abs(r+g+blue)<240 && Math.abs(g-blue)<65 && Math.abs(r-blue)<70;
}

function descriptor(lum,center) {
  let sum=0;
  const values=Float32Array.from(offsets,i=>lum[center+i]);
  for(const v of values)sum+=v;
  const mean=sum/values.length;
  let norm=0;
  for(let i=0;i<values.length;i++){
    values[i]-=mean;
    norm+=values[i]**2;
  }
  if(norm<values.length*64)return null;
  const scale=1/Math.sqrt(norm);
  for(let i=0;i<values.length;i++)values[i]*=scale;
  return {values,mean};
}

function similarity(lum,k,seed,last) {
  let sum=0,squares=0,first=0,recent=0;
  for(let i=0;i<offsets.length;i++){
    const v=lum[k+offsets[i]];
    sum+=v;squares+=v*v;
    first+=v*seed.values[i];recent+=v*last.values[i];
  }
  const mean=sum/offsets.length;
  const variance=squares-sum*mean;
  if(variance<offsets.length*64 || Math.abs(mean-seed.mean)>55)return -1;
  return (.22*first+.78*recent)/Math.sqrt(variance)-.002*Math.abs(mean-seed.mean);
}

function options(state,{lum,data},prediction,dt,width,height) {
  const {seed}=state;
  const late=dt>MAX_TRACK_GAP_MS;
  const last=late ? state.trusted : state.last;
  const radius=late ? 32 : Math.min(28,6+Math.ceil(dt*.045));
  const out=[];
  for(let v=-radius;v<=radius;v++)for(let u=-radius;u<=radius;u++){
    const px=prediction.x+u,py=prediction.y+v;
    if(px<7 || px>=width-7 || py<13 || py>=height-13)continue;
    const k=(mid+v)*size+mid+u;
    let fit=similarity(lum,k,seed,last);
    if(fit<.34)continue;
    if(late){
      const original=similarity(lum,k,seed,seed);
      if(original<.3)continue;
      fit=.75*fit+.25*original;
    }
    const score=fit-(u*u+v*v)*(late ? .00028 : Math.max(.00045,.003*70/dt));
    if(score<.32)continue;
    out.push({x:px,y:py,score,fit,k});
  }
  out.sort(late ? (a,b)=>b.fit-a.fit : (a,b)=>b.score-a.score);
  const distinct=[];
  for(const c of out){
    if(distinct.every(p=>!sameBody(c,p)) && sameKit(state.kit,colour(data,c.k)))distinct.push(c);
    if(distinct.length===3)break;
  }
  return distinct;
}

// When shirts overlap at different depths, compare the half facing
// away from the other shirt. Never learn a new template from that crop.
function halfFit(lum,k,template,dir) {
  let n=0,sum=0,sq=0,ref=0,refSq=0,cross=0;
  for(let i=0;i<offsets.length;i++){
    const offset=offsets[i];
    if(dir*offset < -size)continue;
    const x=lum[k+offset],y=template.values[i];
    n++;sum+=x;sq+=x*x;ref+=y;refSq+=y*y;cross+=x*y;
  }
  const variance=sq-sum*sum/n;
  if(variance<100*n || refSq-ref*ref/n<.04)return -1;
  return (cross-sum*ref/n)/Math.sqrt(variance*(refSq-ref*ref/n));
}

function partialShirt(s,states,{lum,data},pred,ms,w,h) {
  if(s.points.length<5 || ms-s.t>300 || ms-s.clear>MAX_TRACK_GAP_MS)return [];
  const near=states.filter(q=>q!==s && ms-q.t<=160 &&
    Math.abs(s.x-q.x)<16 && Math.abs(s.y-q.y)<27);
  if(near.length!==1 || Math.abs(s.y-near[0].y)<13)return [];
  const peer=near[0],dir=Math.sign(s.y-peer.y);
  let best;
  for(let v=-4;v<=4;v++)for(let u=-5;u<=5;u++){
    const x=pred.x+u,y=pred.y+v,k=(mid+v)*size+mid+u;
    if(x<7 || x>=w-7 || y<13 || y>=h-13 || (y-peer.y)*dir<13)continue;
    const recent=halfFit(lum,k,s.last,dir);
    if(recent<.32)continue;
    const anchor=halfFit(lum,k,s.seed,dir);
    const fit=.5*(recent+anchor);
    const score=fit-.008*(u*u+v*v);
    if(anchor<.32 || score<.5 || (best && score<=best.score) || !sameKit(s.kit,colour(data,k)))continue;
    best={x,y,k,score,fit,partial:true};
  }
  return best ? [best] : [];
}

function sameBody(a,b) {
  return ((a.x-b.x)/11.7)**2+((a.y-b.y)/12.95)**2<1;
}

function reference(ctx,video,w,h,x,y) {
  const {lum,data}=patch(ctx,video,w,h,x,y);
  const seed=descriptor(lum,mid*size+mid);
  return {seed,kit:colour(data,mid*size+mid),last:seed,trusted:seed};
}

// Turning can hide a number and weaken texture matching. Only accept
// that evidence on a sustained run with no other same-kit core nearby,
// including shirts which did not match the original texture at all.
function isolatedKit(kit,data,k) {
  const key=kit.blue>kit.light ? "blue" : "light";
  if(kit[key]<18 || colour(data,k)[key]<Math.max(16,kit[key]*.42))return false;
  const x=k%size,y=Math.floor(k/size);
  for(let v=8;v<size-7;v+=4)for(let u=8;u<size-7;u+=4){
    if(((x-u)/14)**2+((y-v)/21)**2<1)continue;
    if(colour(data,v*size+u)[key]>=16)return false;
  }
  return true;
}

function reappearance(ctx,frame,w,h,state,points,ms) {
  const pred=returnPrediction(points,ms,w,h);
  if(!pred || !state.seed)return;
  const crop=patch(ctx,frame,w,h,pred.x,pred.y);
  const candidates=options(state,crop,pred,ms-points.at(-1)[0],w,h);
  const point=distinctReturn(candidates);
  if(point)return {...point,pred};
  const [only]=candidates;
  if(candidates.length===1 && only.fit>=.4 && isolatedKit(state.kit,crop.data,only.k))
    return {...only,pred,isolated:true};
}

// The independent path retains a small clear-shirt reference, not a
// second continuous tracker. Use the same evidence as a group on loss.
export function shirtRecovery(video,[cx,cy]) {
  const scale=Math.min(1,1120/video.videoWidth);
  const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);
  const canvas=video.ownerDocument.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const state=reference(ctx,video,w,h,Math.round(cx*w/100),Math.round(cy*h/100));
  let sampled=0;
  return {
    observe(frame,ms,[x,y]){
      if(!state.seed || ms-sampled<200)return;
      sampled=ms;
      const crop=patch(ctx,frame,w,h,Math.round(x*w/100),Math.round(y*h/100));
      const k=mid*size+mid;
      if(similarity(crop.lum,k,state.seed,state.trusted)>.55 && sameKit(state.kit,colour(crop.data,k)))
        state.trusted=descriptor(crop.lum,k);
    },
    recover(frame,ms,points,peers){
      const p=reappearance(ctx,frame,w,h,state,points,ms);
      const occupied=p && peers?.some(path=>{
        const [t,x,y]=path.at(-1);
        return ms===t && sameBody(p,{x:x*w/100,y:y*h/100});
      });
      return confirmReturn(state,occupied ? null : p,ms,p?.pred,w,h);
    },
  };
}

// Resolve the strongest matches first. An ambiguous contest must not
// transfer a shirt to a different mark just to fill a vacant slot.
export function assignShirts(choices) {
  const picks=new Map();
  const ranked=choices.flatMap((list,id)=>list.map(c=>({id,c})))
    .sort((a,b)=>b.c.score-a.c.score);
  const occupied=[],uncertain=new Set();
  for(const {id,c} of ranked){
    if(picks.has(id) || uncertain.has(id) || occupied.some(p=>sameBody(p,c)))continue;
    const rival=choices.findIndex((list,j)=>j!==id && !picks.has(j) &&
      list[0] && list[0].score>=c.score-.06 && sameBody(list[0],c));
    if(rival!==-1){
      uncertain.add(id);uncertain.add(rival);
      occupied.push(c);
      continue;
    }
    if(c.score<choices[id][0].score-.14)continue;
    picks.set(id,c);
    occupied.push(c);
  }
  return picks;
}

export function jointShirts(video,geometries) {
  const scale=Math.min(1,1120/video.videoWidth);
  const w=Math.round(video.videoWidth*scale), h=Math.round(video.videoHeight*scale);
  const canvas=video.ownerDocument.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const states=geometries.map(({cx,cy})=>{
    const x=Math.round(cx*w/100),y=Math.round(cy*h/100);
    return {x,y,vx:0,vy:0,t:0,clear:0,...reference(ctx,video,w,h,x,y),points:[[0,cx,cy]]};
  });
  let seen=0;
  function read(frame,ms) {
    if(ms-seen<60)return;
    seen=ms;
    const choices=states.map(s=>{
      const dt=ms-s.t;
      if(!s.seed || dt>MAX_TRACK_GAP_MS)return [];
      const pred={x:Math.round(s.x+s.vx*dt),y:Math.round(s.y+s.vy*dt)};
      const crop=patch(ctx,frame,w,h,pred.x,pred.y);
      s.lum=crop.lum;
      const full=options(s,crop,pred,dt,w,h);
      return full.length ? full : partialShirt(s,states,crop,pred,ms,w,h);
    });
    const picks=assignShirts(choices);
    // A returning mark cannot evict a visible player. Reject both
    // returns if they are competing for the same body in a crowd.
    const returns=states.map(s=>ms-s.t>MAX_TRACK_GAP_MS ?
      reappearance(ctx,frame,w,h,s,s.points,ms) : null);
    states.forEach((s,id)=>{
      if(ms-s.t>MAX_TRACK_GAP_MS){
        const candidate=returns[id];
        const taken=candidate && (choices.some(list=>list[0] && sameBody(list[0],candidate)) ||
          [...picks.values()].some(c=>sameBody(c,candidate)) ||
          returns.some((c,j)=>j!==id && c && sameBody(c,candidate)));
        const confirmed=confirmReturn(s,taken?null:candidate,ms,candidate?.pred,w,h);
        if(!confirmed)return;
        const {x,y}=candidate;
        s.vx=(x-s.x)/(ms-s.t);s.vy=(y-s.y)/(ms-s.t);
        s.points.push(...confirmed);
        Object.assign(s,{t:ms,clear:ms,x,y,last:s.trusted,missing:false,pending:null});
        return;
      }
      const p=picks.get(id);
      if(!p){s.missing=true;s.pending=null;return;}
      const dt=ms-s.t;
      if(p.partial && s.clear===s.t)s.missing=true;
      let breakBefore=s.missing || dt>250;
      if(s.missing){
        const prior=s.pending;
        s.pending={...p,ms};
        if(!prior || ms-prior.ms>180 || prior.fit<.43 || p.fit<.48 ||
          Math.hypot(p.x-prior.x-s.vx*(ms-prior.ms),p.y-prior.y-s.vy*(ms-prior.ms))>5)return;
        if(p.partial && prior.partial){
          s.points.push([prior.ms,100*prior.x/w,100*prior.y/h,1]);
          breakBefore=false;
        }
      }
      const gain=s.t===0 ? .8 : .42;
      s.vx+=gain*((p.x-s.x)/dt-s.vx);
      s.vy+=gain*((p.y-s.y)/dt-s.vy);
      if(!p.partial)s.clear=ms;
      if(!s.missing && !p.partial && p.fit>.43){
        s.last=descriptor(s.lum,p.k);
        if(p.fit>.55 && !states.some(q=>q!==s && ms-q.t<200 &&
          Math.abs(q.x-p.x)<23 && Math.abs(q.y-p.y)<25))s.trusted=s.last;
      }
      s.points.push([ms,100*p.x/w,100*p.y/h,...(breakBefore?[1]:[])]);
      s.t=ms;s.x=p.x;s.y=p.y;s.missing=false;s.pending=null;
    });
  }
  return {read,paths:states.map(s=>s.points),peers:states.slice(0,-1).map(s=>s.points)};
}
