import { nearbyKits } from "../nearbyKits.js";
import { associateKits } from "../visionAssociation.js";
import { lockMotionPlane } from "../motionCalibration.js";

function grass(data,k){
  const i=k*4,g=data[i+1];
  return g>40 && g>data[i+2]+14 && g>=data[i]-16;
}

function onField(data,w,h,box){
  const x=Math.round(box.x),y=Math.round(box.y);
  const d=Math.max(6,box.w),bottom=Math.round(y+box.h*.85);
  if(x<d || x>=w-d || bottom>=h || box.h>h*.12)return false;
  let hits=0;
  for(const row of [y,bottom]){
    for(const side of [-1,1])hits+=grass(data,row*w+x+side*d);
  }
  return hits>=(box.count<14 ? 4 : 3);
}

// Only nominate a single isolated bright patch with a clear grass ring.
// Missing, adjacent and ambiguous balls must not imply possession.
function isolatedBall(data,w,h){
  let best=0,second=0,hit=null;
  for(let y=5;y<h-5;y++){
    for(let x=5;x<w-5;x++){
      const k=y*w+x,i=k*4;
      if(data[i+2]<148 || data[i]<173 || data[i+1]<171 ||
        !grass(data,k-4) || !grass(data,k+4) || !grass(data,k-w*4) || !grass(data,k+w*4) ||
        !grass(data,k-3*w-3) || !grass(data,k-3*w+3) ||
        !grass(data,k+3*w-3) || !grass(data,k+3*w+3))continue;
      let score=0,count=0;
      for(let r=-1;r<=1;r++)for(let c=-1;c<=1;c++){
        const j=4*(k+r*w+c);
        const bright=Math.min(data[j],data[j+1],data[j+2]);
        if(bright>140){count++;score+=bright-140;}
      }
      if(count<3)continue;
      const same=hit && Math.abs(x-hit[0])<=4 && Math.abs(y-hit[1])<=4;
      if(score>best){
        if(!same)second=best;
        best=score;hit=[x,y];
      }else if(!same)second=Math.max(second,score);
    }
  }
  return best>130 && best>second*1.35 ? hit : null;
}

const dimensions={length:105,width:68,circle:true,training:false};
export function matchSamples({training=false}={}){
  let detect,gray,previous=-1,look,associate,nextId=1;
  const identifiers=new WeakMap();
  return (ms,{width:w,height:h,data})=>{
    detect??=nearbyKits(w,h,onField);
    gray??=new Uint8Array(w*h);
    const boxes=detect(data,0,0).slice(0,26);
    if(previous<0 || ms<=previous || ms-previous>500){
      associate=associateKits();
      look=null;
    }
    const owners=associate(ms,boxes);
    let plane;
    if(!training && Math.floor(ms/1000)!==Math.floor(previous/1000)){
      for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])>>2;
      look??=lockMotionPlane(gray,w,h,null,dimensions);
      plane=look?.(gray,ms);
      if(!plane)look=null;
    }
    previous=ms;
    const players=boxes.map(box=>{
      const track=owners.get(box);
      if(track && !identifiers.has(track))identifiers.set(track,nextId++);
      const groundPoint={x:box.x/w,y:(box.y+box.h)/h};
      const xy=plane?.project([{groundPoint}])?.positions[0];
      // Local track numbers describe short image-space runs, never roster IDs.
      return [Math.round(box.x),Math.round(box.y),box.w,box.h,box.kind,
        track?.length>1 ? identifiers.get(track) : null,
        xy ? Math.round(xy[0]*10) : null, xy ? Math.round(xy[1]*10) : null];
    });
    return [ms,players,isolatedBall(data,w,h)];
  };
}
