// Look for narrow bright ridges with similar turf on either side. Sample
// columns, not every slope through every pixel, to bound the work per frame.
function ridges(frame,w,h) {
  const xs=[],ys=[],weights=[];
  for (let x=3;x<w-3;x+=3) {
    for(let y=8,i=y*w+x;y<h-8;y++,i+=w) {
      const v=frame[i];
      if (v<frame[i-w] || v<=frame[i+w]) continue;
      const a=frame[i-4*w], b=frame[i+4*w], contrast=v-Math.max(a,b);
      if(contrast<10 || Math.abs(a-b)>22 || Math.abs(a-frame[i-7*w])>20 || Math.abs(b-frame[i+7*w])>20) continue;
      if(Math.abs(a-frame[i-4*w+3])>20 || Math.abs(b-frame[i+4*w-3])>20) continue;
      xs.push(x);ys.push(y);weights.push(Math.min(1,contrast/30));
    }
  }
  return {xs,ys,weights};
}

export const lineY = (line,x)=>line.m*x+line.b;

export function paint(frame,w,h,x,y,tolerance=1) {
  if (x<1 || x>=w-1 || y<5+tolerance || y>=h-5-tolerance) return false;
  const centre=Math.round(y)*w+Math.round(x);
  for (let k=centre-tolerance*w;k<=centre+tolerance*w;k+=w) {
    const a=frame[k-4*w],b=frame[k+4*w];
    if (frame[k]-Math.max(a,b)>10 && Math.abs(a-b)<32) return true;
  }
  return false;
}

export function stripeSpan(frame,w,h,line) {
  const hits=[];
  for(let x=1;x<w-1;x+=2) if(paint(frame,w,h,x,lineY(line,x))) hits.push(x);
  let first=0,best=0,span=null;
  for(let i=0;i<hits.length;i++){
    if (hits[i]-hits[i-1]>w*.045) first=i;
    if (i-first>best) {
      best=i-first;
      span={start:hits[first],end:hits[i],density:2*best/(hits[i]-hits[first])};
    }
  }
  return span;
}

function refine(line,samples) {
  const {xs,ys,weights}=samples;
  for (const tolerance of [2.8,1.5]) {
    let sx=0,sy=0,sxx=0,sxy=0,total=0;
    for(let i=0;i<xs.length;i++){
      const x=xs[i],y=ys[i],d=Math.abs(lineY(line,x)-y);
      if(d>tolerance) continue;
      const weight=weights[i]*(1-d/(tolerance+1));
      sx+=weight*x;sy+=weight*y;
      sxx+=weight*x*x;sxy+=weight*x*y;total+=weight;
    }
    const denominator=total*sxx-sx*sx;
    if (denominator<1) return null;
    const m=(total*sxy-sx*sy)/denominator;
    line={m,b:(sy-m*sx)/total,score:total};
  }
  return line;
}

export function pitchLines(frame,w,h) {
  const samples=ridges(frame,w,h);
  const {xs,ys,weights}=samples;
  if (xs.length<20 || xs.length>w*9) return [];
  const mid=w/2, offset=Math.ceil(w/2)+2;
  const votes=new Float32Array(h+2*offset);
  const peaks=[];
  const minimum=Math.max(9,w*.012);
  for(let k=-85;k<=85;k++) {
    votes.fill(0);
    const m=k/100;
    for(let j=0;j<xs.length;j++) votes[Math.round(ys[j]+(mid-xs[j])*m)+offset]+=weights[j];
    for(let j=2;j<votes.length-2;j++){
      if (votes[j]<votes[j-1] || votes[j]<=votes[j+1]) continue;
      const score=votes[j]+.8*(votes[j-1]+votes[j+1])+.45*(votes[j-2]+votes[j+2]);
      if (score>minimum) peaks.push({score,m,b:j-offset-m*mid});
    }
  }
  const lines=[];
  for(const candidate of peaks.sort((a,b)=>b.score-a.score).slice(0,180)){
    const near=(line,other)=>Math.abs(line.m-other.m)<.024 && Math.abs(lineY(line,mid)-lineY(other,mid))<5;
    if(lines.some(line=>near(line,candidate))) continue;
    const fit=refine(candidate,samples);
    if (!fit || fit.score<minimum*.65 || lines.some(line=>near(line,fit))) continue;
    lines.push(fit);
    if (lines.length===20) break;
  }
  return lines.sort((a,b)=>b.score-a.score);
}
