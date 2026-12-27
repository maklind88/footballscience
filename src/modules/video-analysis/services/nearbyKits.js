// Local torso candidates, not roster identities. The search is restricted to
// the same small, unfiltered image patch the coach's marker already uses.
function kit(r,g,b) {
  if(r>162 && g>164 && b>137 && Math.max(r,g)-b<60)return 1;
  if(b>Math.max(r,g)+(g<135?7:14) && g<170)return 2;
  if(r>Math.max(g,b)+42 && g<142)return 3;
  return 0;
}

// Label connected jersey-coloured regions. Reject clipped silhouettes,
// horizontal pitch lines and large solid areas before temporal matching.
export function nearbyKits(width,height,fieldFilter=null) {
  const labels=new Uint8Array(width*height);
  const queue=new Int32Array(labels.length);
  const neighbours=[-width-1,-width,-width+1,-1,1,width-1,width,width+1];
  return function detect(data,left,top) {
    const boxes=[];
    for(let y=1;y<height-1;y++){
      for(let k=y*width+1;k<(y+1)*width-1;k++){
        const i=k*4;
        labels[k]=kit(data[i],data[i+1],data[i+2]);
      }
    }
    // Fill one-pixel breaks in a dark shirt (compression, fine stripes).
    // Do not join the much brighter lines on the field.
    for(let k=width+1;k<labels.length-width-1;k++){
      if(!labels[k] && ((labels[k-1]===2 && labels[k+1]===2) ||
        (labels[k-width]===2 && labels[k+width]===2)))labels[k]=2;
    }
    for(let start=width;start<labels.length-width;start++){
      const kind=labels[start];
      if(!kind)continue;
      labels[start]=0;
      queue[0]=start;
      let count=1,minX=width,maxX=0,minY=height,maxY=0,sx=0,sy=0,luma=0;
      for(let cursor=0;cursor<count;cursor++){
        const k=queue[cursor],x=k%width,y=(k-x)/width;
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);
        minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        sx+=x;sy+=y;
        luma+=data[4*k]+2*data[4*k+1]+data[4*k+2];
        for(const d of neighbours){
          if(labels[k+d]!==kind)continue;
          labels[k+d]=0;
          queue[count++]=k+d;
        }
      }
      const w=maxX-minX+1,h=maxY-minY+1;
      const minimum=fieldFilter ? (kind===1?14:9) : (kind===1?26:14);
      if(count<minimum || count>800 || w<3 || h<(fieldFilter?4:5) || w>29 || h>46 ||
        w>h*1.55 || h>w*5 || count<w*h*.23 ||
        minX<=1 || maxX>=width-2 || minY<=1 || maxY>=height-2)continue;
      const box={kind,x:left+sx/count,y:top+sy/count,w,h,count,tone:luma/(count*4)};
      if(!fieldFilter || fieldFilter(data,width,height,box))boxes.push(box);
    }
    const ranked=boxes.sort((a,b)=>b.count-a.count).slice(0,fieldFilter?40:16);
    // A bright number can split one small shirt into two dark islands.
    // Join only vertically aligned fragments, never two full cores.
    for(let j=ranked.length-1;j>0;j--){
      const part=ranked[j];
      if(part.kind!==2 || part.count>36 || part.w>7)continue;
      const matches=ranked.slice(0,j).filter(b=>b.kind===2 && b.count<=75 &&
        (part.count<=25 || Math.abs(b.tone-part.tone)<15) &&
        Math.abs(b.x-part.x)<5 && Math.abs(b.y-part.y)<13 && b.h+part.h<=20);
      if(matches.length!==1)continue;
      const [base]=matches;
      const ratio=part.count/(base.count+part.count);
      for(const key of ["x","y","tone"])base[key]+=ratio*(part[key]-base[key]);
      base.count+=part.count;
      base.h+=part.h;
      ranked.splice(j,1);
    }
    return ranked;
  };
}
