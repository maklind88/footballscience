import { solvePitchHomography } from "./pitchCalibrationSolveService.js";
import { applyHomography } from "./spatialAnalysisService.js";
import { centreCircleLocator } from "./centreCircle.js";
import { circleAxis, circleSeeds } from "./autoPitch.js";
import { pitchLines } from "./pitchLines.js";
import { penaltyPlane } from "./penaltyArea.js";
import { touchlinePlane } from "./touchline.js";
import { followPitch } from "./pitchMotion.js";

export function motionLandmarks(length, width, training) {
  const mid = length/2, axis = width/2;
  const corners = [["Far left corner",0,0], ["Far right corner",length,0],
    ["Near right corner",length,width], ["Near left corner",0,width]];
  if (training) return corners;
  return [
    ["Halfway line · far touchline",mid,0], ["Halfway line · near touchline",mid,width],
    ["Halfway line · far circle",mid,axis-9.15], ["Halfway line · near circle",mid,axis+9.15],
    ["Centre spot",mid,axis],
    ...["Left","Right"].flatMap((side,i) => {
      const x = depth => i ? length-depth : depth;
      return [[side+" penalty area · far front",x(16.5),axis-20.16],
        [side+" penalty area · near front",x(16.5),axis+20.16],
        [side+" goal area · far front",x(5.5),axis-9.16],
        [side+" goal area · near front",x(5.5),axis+9.16],
        [side+" penalty spot",x(11),axis]];
    }), ...corners,
  ];
}

function cross(a,b,c) { return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x); }

function hull(points) {
  function boundary(list) {
    const edge = [];
    for (const p of list) {
      while (edge.length > 1 && cross(edge.at(-2),edge.at(-1),p) <= 0) edge.pop();
      edge.push(p);
    }
    return edge.slice(0,-1);
  }
  const sorted = points.slice().sort((a,b) => a.x-b.x || a.y-b.y);
  return [...boundary(sorted),...boundary(sorted.reverse())];
}

export function solveMotionPlane(points, { length, width, training }) {
  return fitPlane(points,{length,width,training},false);
}

function fitPlane(points, { length, width, training }, circleConfirmed) {
  if (![length,width].every(n => Number.isFinite(n) && n >= 3 && n <= 150) ||
    (!training && (length < 80 || width < 45)) || points.length < 4) return null;
  if (points.some(({x,y,xM,yM}) => ![x,y,xM,yM].every(Number.isFinite)
    || x<0 || y<0 || x>1 || y>1 || xM<0 || yM<0 || xM>length || yM>width)) return null;
  const border = hull(points);
  if (border.length < 4) return null;
  // Reject reversed, folded or nearly collinear sets even when four exact
  // correspondences produce a zero algebraic residual.
  for (let i=0; i<border.length; i++) {
    const triple = [0,1,2].map(d => border[(i+d)%border.length]);
    if (cross(...triple) < .002 || cross(...triple.map(p => ({x:p.xM,y:p.yM}))) <= 0) return null;
  }
  // For a verified circle the supported domain is just that circle, not
  // the whole image. Condition the fit in its local bounding box. The
  // ordinary four-click and training-area coverage gates stay unchanged.
  let local = p=>p;
  if (circleConfirmed) {
    const [far,right,near,left]=points;
    const dx=right.x-left.x, dy=near.y-far.y;
    if (dx<.2 || dy<.085) return null;
    local = p=>({...p,x:(p.x-left.x)/dx,y:(p.y-far.y)/dy});
  }
  const fit = solvePitchHomography(points.map(local));
  if (!fit.ready || fit.rmsErrorM > 1) return null;
  const denominators = border.map(local).map(p => fit.matrix[6]*p.x + fit.matrix[7]*p.y + 1);
  if (denominators.some(d => d*denominators[0] <= 0)) return null;
  function project(tracks) {
    const positions = [];
    for (const {groundPoint:p} of tracks) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x<0 || p.x>1 || p.y<0 || p.y>1) return null;
      if (!circleConfirmed && border.some((a,i) => cross(a,border[(i+1)%border.length],p) < -1e-8)) return null;
      const relative=local(p);
      if (circleConfirmed && (relative.x<0 || relative.x>1 || relative.y<0 || relative.y>1)) return null;
      const hit = applyHomography(relative,fit.matrix);
      if (!hit || hit.xM < 0 || hit.xM > length || hit.yM < 0 || hit.yM > width) return null;
      // Only a freshly detected full circle supplies support outside the
      // diamond made by the four seed points. Keep a margin at the paint.
      if (circleConfirmed && Math.hypot(hit.xM-length/2,hit.yM-width/2)>8.95) return null;
      positions.push([hit.xM-length/2, hit.yM-width/2]);
    }
    return { length,width,training,estimated:true,positions,assisted:true };
  }
  return circleConfirmed ? {project,seed:points} : {project};
}

const radius = 10;
const side = 2*radius+1;
const count = side*side;

// Compare every landmark with its ORIGINAL patch, never a newly tracked player.
// Only small, coherent pans are accepted; a cut requires new landmarks.
function score(pixels, w, h, x, y, patch) {
  if (x<radius || y<radius || x>=w-radius || y>=h-radius) return -1;
  let sum=0, squares=0, product=0, i=0;
  for (let row=y-radius;row<=y+radius;row++) {
    let at=row*w+x-radius;
    for (let col=0;col<side;col++) {
      const v=pixels[at++];
      sum+=v; squares+=v*v;
      product+=v*patch[i++];
    }
  }
  const energy = squares-sum*sum/count;
  return energy > count*9 ? product/Math.sqrt(energy) : -1;
}

function reference(pixels,w,h,p) {
  const x=Math.round(p.x*w), y=Math.round(p.y*h);
  if (x<radius || y<radius || x>=w-radius || y>=h-radius) return null;
  const patch = new Float32Array(count);
  let sum=0, squares=0, i=0;
  for (let j=-radius;j<=radius;j++) for (let k=-radius;k<=radius;k++) {
    const v=pixels[(y+j)*w+x+k];
    patch[i++]=v; sum+=v; squares+=v*v;
  }
  const norm=Math.sqrt(squares-sum*sum/count);
  if (!(norm > Math.sqrt(count)*4)) return null;
  for (let n=0;n<count;n++) patch[n]=(patch[n]-sum/count)/norm;
  return {x,y,patch};
}

function automaticLocator(w,h,size) {
  let circle;
  function detect(frame) {
    const lines=pitchLines(frame,w,h);
    const box=penaltyPlane(frame,w,h,lines,size);
    if (box) return box;
    const axis=circleAxis(frame,w,h);
    const wide=touchlinePlane(frame,w,h,lines,axis,size);
    if (wide) {
      if (!circle) circle=centreCircleLocator(w,h,wide.seed);
      return wide;
    }
    const previous=circle?.(frame);
    if (previous) return fitPlane(previous,size,true);
    for (const seed of circleSeeds(frame,w,h,size,axis)) {
      circle=centreCircleLocator(w,h,seed);
      const hits=circle?.(frame);
      if (hits) return fitPlane(hits,size,true);
    }
    circle=null;
    return null;
  }
  return followPitch(w,h,detect);
}

export function lockMotionPlane(pixels,w,h,points,dimensions) {
  if (!points) {
    if (!dimensions.circle || dimensions.training || w<320 || h<160 || pixels.length!==w*h ||
      !(dimensions.length>=80 && dimensions.length<=150 && dimensions.width>=45 && dimensions.width<=100)) return null;
    const locate=automaticLocator(w,h,dimensions);
    return locate(pixels) ? locate : null;
  }
  if (!solveMotionPlane(points,dimensions)) return null;
  if (dimensions.circle) return lockCircle(pixels,w,h,points,dimensions);
  const refs = points.map(p => reference(pixels,w,h,p));
  if (refs.some(r => !r)) return null;
  let dx=0, dy=0;
  return frame => {
    const matches=refs.map(r => {
      let best={x:0,y:0,value:score(frame,w,h,r.x,r.y,r.patch)};
      if (best.value>.995) return best;
      for (let y=dy-6;y<=dy+6;y++) for (let x=dx-8;x<=dx+8;x++) {
        if (Math.abs(x)>w*.08 || Math.abs(y)>h*.08) continue;
        const value=score(frame,w,h,r.x+x,r.y+y,r.patch);
        if (value>best.value) best={x,y,value};
      }
      return best;
    });
    const supported=matches.map((m,i)=>({...m,i})).filter(m=>m.value>=.72);
    if (supported.length<4) { dx=dy=0; return null; }
    const mean = key => supported.reduce((sum,m)=>sum+m[key],0)/supported.length;
    const x=mean("x"), y=mean("y");
    // Small differences between far and near markings are expected during
    // a pan, but a single marker following an unrelated feature invalidates it.
    if (mean("value")<.85 || supported.some(m=>Math.hypot(m.x-x,m.y-y)>3)) {
      dx=dy=0; return null;
    }
    dx=Math.round(x); dy=Math.round(y);
    return solveMotionPlane(supported.map(m => ({
      ...points[m.i],x:points[m.i].x+m.x/w,y:points[m.i].y+m.y/h,
    })),dimensions);
  };
}

function lockCircle(pixels,w,h,points,dimensions) {
  const find=centreCircleLocator(w,h,points);
  const locate=frame=>{
    const hits=find?.(frame);
    return hits && fitPlane(hits,dimensions,true);
  };
  return locate(pixels) ? locate : null;
}

export function registerMotionPlane(video,points,dimensions,seed) {
  const canvas = video.ownerDocument.createElement("canvas");
  const scale = Math.min(1,960/Math.max(video.videoWidth,video.videoHeight));
  const w=canvas.width=Math.round(video.videoWidth*scale);
  const h=canvas.height=Math.round(video.videoHeight*scale);
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const pixels=new Uint8Array(w*h);
  function read() {
    ctx.drawImage(video,0,0,w,h);
    const data=ctx.getImageData(0,0,w,h).data;
    for (let i=0;i<pixels.length;i++) pixels[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])>>2;
    return pixels;
  }
  const initial=seed ?? read().slice();
  const locate=lockMotionPlane(initial,w,h,points,dimensions);
  if (!locate) return null;
  // Repaints, toggles and the animation clock can request the same decoded frame.
  let lastTime, lastPlane;
  function registration(current) {
    if (current !== video || video.seeking || video.readyState < 2) {
      registration.reset();
      return null;
    }
    if (lastTime !== video.currentTime) {
      lastPlane = locate(read(),video.currentTime*1000);
      lastTime = video.currentTime;
    }
    return lastPlane;
  }
  registration.reset = () => {
    lastTime = lastPlane = undefined;
    locate.reset?.();
  };
  // Rebuild the locator from the original landmark frame, not from
  // the new replay clock. Never share pan/zoom history across decoders.
  const src=video.currentSrc, width=video.videoWidth, height=video.videoHeight;
  registration.forReplay = current => src && video.currentSrc===src && current.currentSrc===src &&
    current.videoWidth===width && current.videoHeight===height
      ? registerMotionPlane(current,points,dimensions,initial) : null;
  return registration;
}
