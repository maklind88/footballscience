// Cold start for a wide sideline view. A line or an arc alone isn't a scale:
// every seed still has to pass the full, per-frame centreCircleLocator check.
function halfway(pixels,w,h) {
  const samples=[];
  for (let y=5; y<h-5; y+=4) {
    const row=[];
    for (let x=Math.ceil(w*.08); x<w*.92; x++) {
      const i=y*w+x;
      const contrast=pixels[i]-Math.max(pixels[i-4],pixels[i+4]);
      if (contrast>14) row.push([x,y-h/2,Math.min(1,contrast/36)]);
    }
    // Crowd, signage and grass texture must not dominate the accumulator.
    if (row.length<w*.07) samples.push(...row);
  }
  const votes=new Float32Array(w);
  let best=h*.045, line;
  for(let k=-60;k<=60;k++){
    const slope=k/100;
    votes.fill(0);
    for(const [x,dy,v] of samples){
      const centre=Math.round(x-dy*slope);
      if (centre>=0 && centre<w) votes[centre]+=v;
    }
    for(let i=1;i<w-1;i++){
      const score=votes[i]+.65*(votes[i-1]+votes[i+1]);
      if(score>best){
        best=score;
        line=y=>i+(y-h/2)*slope;
      }
    }
  }
  return line;
}

// Near each intersection with the halfway line the arc is almost horizontal.
// Demand paint on both sides and keep only a few distinct candidate heights.
function intersections(pixels,w,h,line) {
  const rows=[];
  for(let y=7;y<h-7;y++){
    const x=Math.round(line(y));
    if(x<.1*w || x>.9*w) continue;
    let left=0,right=0,clutter=0;
    for(let j=-15;j<=15;j++){
      if(Math.abs(j)<2) continue;
      const i=y*w+x+Math.round(j*w/250);
      if (Math.abs(pixels[i-6*w]-pixels[i+6*w])>24 || Math.abs(pixels[i-5*w]-pixels[i+5*w])>24) clutter++;
      let best=0;
      for(let n=i-w;n<=i+w;n+=w) {
        best=Math.max(best,pixels[n]-Math.max(pixels[n-4*w],pixels[n+4*w]));
      }
      if(best>10) {
        if(j<0) left++; else right++;
      }
    }
    if(clutter<=9 && Math.min(left,right)>=4) rows.push({y,score:left+right});
  }
  const selected=[];
  for(const {y} of rows.sort((a,b)=>b.score-a.score)){
    if(selected.every(t=>Math.abs(t-y)>h*.025)) selected.push(y);
    if(selected.length===8) break;
  }
  return selected;
}

function sideRadius(pixels,w,x,y,ry,sign) {
  const votes=new Float32Array(w);
  for (let j=-14;j<=14;j++){
    const u=j/36, factor=Math.sqrt(1-u*u);
    const row=Math.round(y+u*ry);
    for(let t=Math.ceil(w*.09);t<w*.46;t++){
      const col=Math.round(x)+sign*t;
      if(col<5 || col>=w-5) break;
      const i=row*w+col;
      const strength=pixels[i]-Math.max(pixels[i-4],pixels[i+4]);
      if(strength>12) votes[Math.round(t/factor)]+=Math.min(1,strength/32);
    }
  }
  let best=5,radius=0;
  for(let i=1;i<w-1;i++){
    const score=votes[i-1]+votes[i]+votes[i+1];
    if(score>best){best=score;radius=i;}
  }
  return radius;
}

export function circleAxis(pixels,w,h) {
  if (w<320 || h<160 || pixels.length!==w*h) return null;
  const line=halfway(pixels,w,h);
  return line && {line,heights:intersections(pixels,w,h,line)};
}

export function circleSeeds(pixels,w,h,{length,width},axis=circleAxis(pixels,w,h)) {
  if (!axis) return [];
  const {line,heights}=axis;
  const candidates=[];
  for(let i=0;i<heights.length;i++) for(let j=0;j<i;j++){
    const y=(heights[i]+heights[j])/2, x=line(y);
    const ry=Math.abs(heights[i]-heights[j])/2;
    if (ry<.043*h || ry>.24*h) continue;
    const l=sideRadius(pixels,w,x,y,ry,-1), r=sideRadius(pixels,w,x,y,ry,1);
    const rx=(l+r)/2;
    if (rx<.1*w || Math.abs(l-r)>.12*rx || rx<ry || rx>ry*8) continue;
    const seed=[[line(y-ry),y-ry,0,-1],[x+r,y,1,0],[line(y+ry),y+ry,0,1],[x-l,y,-1,0]];
    candidates.push(seed.map(([u,v,a,b])=>({x:u/w,y:v/h,xM:length/2+9.15*a,yM:width/2+9.15*b})));
    if(candidates.length===3) return candidates;
  }
  return candidates;
}
