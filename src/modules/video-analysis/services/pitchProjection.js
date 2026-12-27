import { solvePitchHomography } from "./pitchCalibrationSolveService.js";
import { applyHomography } from "./spatialAnalysisService.js";
import { invertMatrix } from "./pitchOverlayGeometryService.js";

// Normalize to the observed marking, not the viewport. An intersection may
// lie just outside the picture when the camera clips a corner of the box.
export function fieldTransform(points,w,h) {
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const x0=Math.min(...xs),y0=Math.min(...ys);
  const dx=Math.max(...xs)-x0,dy=Math.max(...ys)-y0;
  if(dx<.14*w || dy<.06*h) return null;
  const local=p=>({x:(p.x-x0)/dx,y:(p.y-y0)/dy});
  const fit=solvePitchHomography(points.map(p=>({...p,...local(p)})));
  if (!fit.ready || fit.rmsErrorM>.75) return null;
  const inverse=invertMatrix(fit.matrix);
  if (!inverse) return null;
  const depth=({x,y})=>fit.matrix[6]*x+fit.matrix[7]*y+1;
  if(points.some(p=>depth(local(p))<.1)) return null;
  return {
    pixel(x,y) {
      const p=applyHomography({x,y},inverse);
      return p && {x:p.xM*dx+x0,y:p.yM*dy+y0};
    },
    metres(x,y) {
      const p=local({x,y});
      return depth(p)>.1 ? applyHomography(p,fit.matrix) : null;
    },
  };
}

export function estimatedPlane(transform,w,h,{length,width},landmark,inside) {
  return {landmark,project(tracks) {
    const positions=[];
    for (const {groundPoint:p} of tracks) {
      if (!p || ![p.x,p.y].every(n=>Number.isFinite(n) && n>=0 && n<=1)) return null;
      const hit=transform.metres(p.x*w,p.y*h);
      if (!hit || hit.xM<0 || hit.yM<0 || hit.xM>length || hit.yM>width || !inside(hit)) return null;
      positions.push([hit.xM-length/2,hit.yM-width/2]);
    }
    return {length,width,training:false,estimated:true,assisted:true,positions};
  }};
}
