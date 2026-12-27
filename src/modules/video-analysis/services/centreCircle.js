// A coach marks the four compass points of the centre circle once. Reacquire
// the painted lines on each frame, including seeks, without following a jersey.
export function centreCircleLocator(w,h,points) {
  if (points.length !== 4) return null;
  const [far,right,near,left] = points.map(({x,y})=>({x:x*w,y:y*h}));
  const rx=(right.x-left.x)/2, ry=(near.y-far.y)/2;
  const cx=(near.x+far.x)/2, cy=(near.y+far.y)/2;
  const slope=(near.x-far.x)/(2*ry);
  if (rx<.1*w || ry<.035*h || rx<ry || Math.abs(slope)>.65 ||
    Math.abs((right.x+left.x)/2-cx)>rx*.1 ||
    [right,left].some(p=>Math.abs(p.y-cy)>ry*.35)) return null;
  const sideHeight=((right.y+left.y)/2-cy)/ry;
  // A pitch stripe must be brighter than the ground on BOTH sides.
  function stripe(frame,x,y,stride) {
    if (x<5 || y<5 || x>=w-5 || y>=h-5) return 0;
    const i=Math.round(y)*w+Math.round(x);
    return frame[i]-Math.max(frame[i-4*stride],frame[i+4*stride]);
  }
  function peaks(frame,constant,start,end,stride,visit) {
    for(let t=Math.round(start);t<=end;t++){
      const value=stride===1 ? stripe(frame,t,constant,1) : stripe(frame,constant,t,w);
      if(value>12) visit(t,Math.min(1,value/32));
    }
  }
  function peak(votes,min) {
    let best=min, at=null;
    for(let i=1;i<votes.length-1;i++){
      const score=votes[i-1]+votes[i]+votes[i+1];
      if(score>best) {
        best=score;
        at=i+(votes[i+1]-votes[i-1])/score;
      }
    }
    return at;
  }
  function halfway(frame) {
    const rows=[];
    for(let j=-22;j<=22;j++){
      const y=cy+j*ry/14;
      peaks(frame,y,cx-w*.26,cx+w*.26,1,(x,v)=>rows.push([x,y-cy,v]));
    }
    let best=18, line;
    const votes=new Float32Array(w);
    for(let i=-14;i<=14;i++){
      votes.fill(0);
      const m=slope+i*.015;
      for(const [x,dy,value] of rows) votes[Math.round(x-dy*m)]+=value;
      for(let x=1;x<w-1;x++){
        const count=votes[x]+.6*(votes[x-1]+votes[x+1]);
        if(count>best){
          best=count;
          line=y=>x+(y-cy)*m;
        }
      }
    }
    return line;
  }
  // The central part of each arc changes little with zoom. Vote for the
  // top and bottom intercepts, then fit the horizontal radius at both ends.
  function intercept(frame,line,sign,expected) {
    const votes=new Float32Array(h);
    for(let i=-18;i<=18;i++){
      if(Math.abs(i)<2) continue;
      const u=i/32, x=line(expected-sign*ry)+u*rx;
      const sag=sign*ry*(1-Math.sqrt(1-u*u));
      peaks(frame,x,expected-sag-ry*.94,expected-sag+ry*.94,w,(y,v)=>{votes[Math.round(y+sag)]+=v;});
    }
    return peak(votes,8);
  }
  function side(frame,x,y,r,sign) {
    const votes=new Float32Array(w);
    for(let i=-17;i<=17;i++){
      const u=i/36, factor=Math.sqrt(1-u*u);
      const start=x+sign*rx*.68*factor,end=x+sign*rx*1.36*factor;
      peaks(frame,y+r*u,Math.min(start,end),Math.max(start,end),1,(t,v)=>{
        votes[Math.round(Math.abs(t-x)/factor)]+=v;
      });
    }
    return peak(votes,6);
  }
  return frame=>{
    const line=halfway(frame);
    if (!line) return null;
    const top=intercept(frame,line,-1,cy-ry);
    if(top===null) return null;
    const bottom=intercept(frame,line,1,top+ry*2);
    if(bottom===null) return null;
    const y=(top+bottom)/2, r=(bottom-top)/2, x=line(y);
    if(r<ry*.72 || r>ry*1.35 || Math.abs(y-cy)>ry*1.35) return null;
    const l=side(frame,x,y,r,-1), rightR=side(frame,x,y,r,1);
    if(l===null || rightR===null || Math.abs(l-rightR)>rx*.12) return null;
    const a=(l+rightR)/2, centre=x+(rightR-l)/2;
    if(Math.abs(a/rx-r/ry)>.19) return null;
    // Reject cuts, cropped circles and other white lines masquerading as a
    // circle. A partial match on just one side never yields a measurement.
    for(const sign of [-1,1]) for(const quadrant of [-1,1]){
      let hits=0;
      for(let i=1;i<=16;i++){
        const u=quadrant*i/18;
        const px=centre+a*u, py=y+sign*r*Math.sqrt(1-u*u);
        for(let j=-3;j<=3;j++) if(stripe(frame,px,py+j,w)>11){hits++;break;}
      }
      if(hits<7) return null;
    }
    const sy=y+r*sideHeight;
    return [[line(top),top],[centre+a,sy],[line(bottom),bottom],[centre-a,sy]]
      .map(([u,v],i)=>({...points[i],x:u/w,y:v/h}));
  };
}
