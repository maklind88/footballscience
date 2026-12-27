import { lineY, paint, stripeSpan } from "./pitchLines.js";
import { fieldTransform, estimatedPlane } from "./pitchProjection.js";

const radius=9.15;

function continuousHalfway(frame,w,h,line,from,to) {
  let count=0;
  for(let i=1;i<=28;i++) {
    const y=Math.round(from+(to-from)*i/29),x=Math.round(line(y));
    if (x<7 || x>=w-7 || y<1 || y>=h-1) continue;
    for(let j=-2;j<=2;j++) {
      const k=y*w+x+j;
      if(frame[k]-Math.max(frame[k-5],frame[k+5])>12) {count++;break;}
    }
  }
  return count>=17;
}

// The broad arc vote is biased toward the interior of the circle. A single
// pixel there can amplify into metres at the far touchline. Average paired
// subpixel ridge centres close to the crossing to cancel the camera tilt.
function crossing(frame,w,line,y) {
  const centre=Math.round(line(y)),values=[];
  for (let dx=6;dx<=w*.023;dx+=2) {
    let pair=0;
    for (const sign of [-1,1]) {
      let sum=0,total=0;
      for (let j=-3;j<=3;j++){
        const i=(y+j)*w+centre+sign*dx;
        const strength=frame[i]-Math.max(frame[i-4*w],frame[i+4*w]);
        if (strength>10) {sum+=j*strength;total+=strength;}
      }
      if (!total) { pair=null;break; }
      pair+=sum/total;
    }
    if (pair!==null) values.push(y+pair/2);
  }
  if (values.length<3) return y;
  values.sort((a,b)=>a-b);
  return values[Math.floor(values.length/2)];
}

// Three known positions on the halfway line determine depth foreshortening.
// Solve y(v)=(c+b*v)/(1+k*v) at the two circle crossings and the touchline.
function extendedPlane(frame,w,h,line,top,bottom,size,stripe,x,y) {
  const v=(y>bottom ? 1 : -1)*size.width/2;
  const q=(y-top)*2*radius/((v+radius)*(bottom-top));
  const k=(1-q)/(q*v-radius);
  if (!Number.isFinite(k) || k>.001 || k*size.width/2<-.84 ||
      !continuousHalfway(frame,w,h,line,top,bottom) ||
      !continuousHalfway(frame,w,h,line,v>0?bottom:top,y)) return null;
  const cy=(top*(1-k*radius)+bottom*(1+k*radius))/2;
  const cx=line(cy),by=(bottom*(1+k*radius)-cy)/radius;
  const bx=(line(bottom)*(1+k*radius)-cx)/radius;
  const ry=(bottom-top)/2;
  // The left and right tips aren't level in an oblique view. Search only
  // radii and tilts compatible with the horizontal vanishing direction.
  let best=0,fit=null;
  const limit=Math.min(w*.45,ry*7,cx*1.04,(w-cx)*1.04);
  for(let r=Math.max(w*.075,ry*1.5);r<limit;r+=2) for(let j=-4;j<=4;j++){
    const tilt=j*.07*ry;
    const g=(tilt-stripe.m*r)/(radius*(y-cy+stripe.m*(cx-x)));
    if (!Number.isFinite(g) || Math.abs(g)*radius>.095) continue;
    const ax=r/radius+g*cx,ay=tilt/radius+g*cy;
    let score=0,valid=true;
    for (const a of [-1,1]) for (const b of [-1,1]) {
      let count=0;
      for(let i=0;i<12;i++){
        const u=a*radius*(i+3)/15, t=b*Math.sqrt(radius*radius-u*u);
        const depth=1+g*u+k*t;
        const px=(cx+ax*u+bx*t)/depth,py=(cy+ay*u+by*t)/depth;
        if (paint(frame,w,h,px,py,1)) { count++;score+=2; }
        else if (paint(frame,w,h,px,py,3)) { count++;score++; }
      }
      if (count<6) valid=false;
    }
    if(valid && score>best){best=score;fit={ax,ay,g};}
  }
  if (!fit || best<65) return null;
  const {ax,ay,g}=fit;
  const points=[top,bottom].map((t,i)=>({x:line(t),y:t,xM:size.length/2,yM:size.width/2+(i?radius:-radius)}));
  for(const u of [-radius,radius]) {
    const sy=(cy+ay*u)/(1+g*u);
    points.push({x:(cx+ax*u)/(1+g*u),y:sy,xM:size.length/2+u,yM:size.width/2});
  }
  const transform=fieldTransform(points,w,h);
  if (!transform) return null;
  const plane=estimatedPlane(transform,w,h,size,"Touchline",()=>true);
  plane.seed=[points[0],points[3],points[1],points[2]].map(p=>({...p,x:p.x/w,y:p.y/h}));
  plane.stripes=[[{x,y},points[v>0?0:1]], [0,w-1].map(u=>({x:u,y:lineY(stripe,u)}))];
  return plane;
}

export function touchlinePlane(frame,w,h,lines,axis,size) {
  if (!axis) return null;
  const {line,heights}=axis;
  for(const stripe of lines.slice(0,4)){
    if (Math.abs(stripe.m)>.48 || stripe.score<w*.035) continue;
    const y=lineY(stripe,line(0))/(1-(line(1)-line(0))*stripe.m),x=line(y);
    if (x<5 || x>=w-5 || y<1 || y>=h) continue;
    const span=stripeSpan(frame,w,h,stripe);
    if (!span || span.density<.55 || span.end-span.start<w*.25 || x<span.start-38 || x>span.end+38) continue;
    for(let i=0;i<heights.length;i++) for(let j=0;j<i;j++){
      const top=Math.min(heights[i],heights[j]),bottom=Math.max(heights[i],heights[j]);
      const offset=(2*y-top-bottom)/(bottom-top);
      if (bottom-top<h*.06 || (offset>-1.85 && offset<3.3)) continue;
      const plane=extendedPlane(frame,w,h,line,crossing(frame,w,line,top),crossing(frame,w,line,bottom),size,stripe,x,y);
      if(plane) return plane;
    }
  }
  return null;
}
