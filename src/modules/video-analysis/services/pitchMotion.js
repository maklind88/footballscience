// A short bridge between independent calibrations. Keep only points on
// confirmed paint, never a video frame, a player's position or a distance.
const maxAgeMs=800, maxStepMs=200;
const identity={dx:0,dy:0,zoom:1};

function ridge(frame,i,stride) {
  const a=frame[i-4*stride], b=frame[i+4*stride];
  return Math.abs(a-b)<32 ? frame[i]-Math.max(a,b) : 0;
}

function reference(frame,w,h,plane) {
  const marks=[];
  function sample(x,y,stride,group) {
    if (x<9 || x>w-10 || y<9 || y>h-10) return;
    const i=Math.round(y)*w+Math.round(x);
    let best=10, offset;
    for(let d=-3;d<=3;d++) {
      const value=ridge(frame,i+d*stride,stride)-Math.abs(d)*2;
      if (value>best) { best=value; offset=d; }
    }
    if (offset===undefined) return;
    marks.push({x:Math.round(x)+(stride===1?offset:0),y:Math.round(y)+(stride===w?offset:0),stride,group});
  }
  const seed=plane.seed?.map(p=>({x:p.x*w,y:p.y*h}));
  const stripes=plane.stripes ?? [[seed[0],seed[2]]];
  stripes.forEach(([a,b],group)=>{
    const u=b.x-a.x,v=b.y-a.y, stride=Math.abs(u)>Math.abs(v)?w:1;
    for(let j=0;j<36;j++) sample(a.x+u*(j+.5)/36,a.y+v*(j+.5)/36,stride,group);
  });
  if (seed) {
    const [top,right,bottom,left]=seed;
    const cx=(right.x+left.x)/2, rx=(right.x-left.x)/2, ry=(bottom.y-top.y)/2;
    for(let j=0;j<64;j++) {
      const t=(j+.5)*Math.PI/32, u=Math.cos(t),v=Math.sin(t);
      const y=left.y+(right.y-left.y)*(1+u)/2;
      const x=cx+rx*u;
      const dy=v>0?bottom.y-y:y-top.y;
      sample(x,y+dy*v,Math.abs(rx*v)>Math.abs(ry*u)?w:1,stripes.length+Math.floor(j/16));
    }
  }
  if (marks.length<36) return null;
  const x=marks.reduce((sum,m)=>sum+m.x,0)/marks.length;
  const y=marks.reduce((sum,m)=>sum+m.y,0)/marks.length;
  for(const mark of marks) { mark.x-=x; mark.y-=y; }
  return {x,y,marks,plane};
}

// Search perpendicular to the stripe. Reward the ridge centre so the
// tolerance for compression noise doesn't itself shift the measurement.
function match(frame,w,h,x,y,stride) {
  if(x<7 || x>=w-7 || y<7 || y>=h-7) return 0;
  const i=Math.round(y)*w+Math.round(x);
  if(ridge(frame,i,stride)>10) return 3;
  if(ridge(frame,i-stride,stride)>10 || ridge(frame,i+stride,stride)>10) return 2;
  if(ridge(frame,i-2*stride,stride)>10 || ridge(frame,i+2*stride,stride)>10) return 1;
  return 0;
}

function align(frame,w,h,anchor,previous) {
  const {x,y,marks}=anchor;
  let best=previous;
  function search(nx,ny,nz,step,scale,skip) {
    const centre=best;
    let score=-1;
    for(let k=-nz;k<=nz;k++) for(let i=-nx;i<=nx;i++) for(let j=-ny;j<=ny;j++){
      const zoom=centre.zoom+k*scale,dx=centre.dx+i*step,dy=centre.dy+j*step;
      if(Math.abs(zoom-1)>.12 || Math.abs(dx)>.12*w || Math.abs(dy)>.1*h) continue;
      // Prefer the smallest change when two poses explain the same paint.
      let value=-(Math.abs(k)+Math.abs(i)+Math.abs(j))*.01;
      for(let p=0;p<marks.length;p+=skip) {
        const m=marks[p];
        value+=match(frame,w,h,x+dx+m.x*zoom,y+dy+m.y*zoom,m.stride);
      }
      if(value>score) {score=value;best={dx,dy,zoom};}
    }
  }
  // Coarse search on a third of the points, then refine the winning pose
  // against the entire reference. Never resample a derived registration.
  search(9,5,2,3,.02,3);
  search(3,3,2,1,.006,1);
  const {zoom,dx,dy}=best, hits=[], totals=[];
  let count=0,clutter=0,left=w,right=0,top=h,bottom=0;
  for(const m of marks) {
    const u=x+dx+m.x*zoom,v=y+dy+m.y*zoom;
    totals[m.group]=(totals[m.group]||0)+1;
    if(match(frame,w,h,u,v,m.stride)<2) continue;
    // A dense pattern (net, crowd, LED board) also matches off the line.
    const sx=m.stride===1?8:0, sy=m.stride===w?8:0;
    if(match(frame,w,h,u+sx,v+sy,m.stride)>=2) clutter++;
    if(match(frame,w,h,u-sx,v-sy,m.stride)>=2) clutter++;
    hits[m.group]=(hits[m.group]||0)+1;
    count++;
    left=Math.min(left,u);right=Math.max(right,u);
    top=Math.min(top,v);bottom=Math.max(bottom,v);
  }
  const groups=hits.filter((n,i)=>n>=6 && n>=.45*totals[i]);
  if(groups.length<3 || count<.58*marks.length || clutter>.7*count ||
    right-left<.15*w || bottom-top<.055*h) return null;
  return best;
}

function movedPlane({plane,x,y},{zoom,dx,dy},w,h) {
  return {landmark:"Camera tracking",project(tracks) {
    const mapped=[];
    for (const {groundPoint:p} of tracks) {
      if (!p || ![p.x,p.y].every(n=>Number.isFinite(n) && n>=0 && n<=1)) return null;
      mapped.push({groundPoint:{x:(x+(p.x*w-x-dx)/zoom)/w,y:(y+(p.y*h-y-dy)/zoom)/h}});
    }
    // The original homography still decides which part of the pitch is safe.
    return plane.project(mapped);
  }};
}

export function followPitch(w,h,detect) {
  let anchor, pose, lastMs, lockedMs;
  function locate(frame,ms) {
    const fresh=detect(frame);
    if(!Number.isFinite(ms) || ms<=lastMs || ms-lastMs>maxStepMs || ms-lockedMs>maxAgeMs) anchor=null;
    lastMs=ms;
    if(!Number.isFinite(ms)) return fresh;
    // A circle alone doesn't cover the wings. Keep the wider registration
    // only if several markings still agree with the camera movement.
    if(anchor && (!fresh || (!fresh.landmark && anchor.plane.landmark==="Touchline"))) {
      pose=align(frame,w,h,anchor,pose);
      if(pose) return movedPlane(anchor,pose,w,h);
    }
    anchor=fresh && reference(frame,w,h,fresh);
    pose=identity;
    lockedMs=ms;
    return fresh;
  }
  locate.reset=()=>{ anchor=null; };
  return locate;
}
