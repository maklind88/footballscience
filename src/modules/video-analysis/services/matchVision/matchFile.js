const version="fs-match-vision/1";
const maxBytes=96*1024*1024;
const validInt=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
const within=(n,limit)=>n===null || validInt(Math.abs(n),limit) && typeof n==="number";

function validRow(row,height,last,duration){
  if(!Array.isArray(row) || row.length!==3)return false;
  const [ms,players,ball]=row;
  if(!validInt(ms,duration-1) || ms<=last || !Array.isArray(players) || players.length>26)return false;
  function xy(point){
    return Array.isArray(point) && validInt(point[0],639) && validInt(point[1],height-1);
  }
  if(ball!==null && (!xy(ball) || ball.length!==2))return false;
  return players.every(p=>xy(p) && p.length===8 && validInt(p[2],64) && validInt(p[3],96) &&
    [1,2,3].includes(p[4]) && (p[5]===null || validInt(p[5],1e8)) &&
    within(p[6],525) && within(p[7],340) && (p[6]===null)===(p[7]===null));
}

export function packMatch(meta,mode,rows){
  const data={version,mode,digest:meta.digest,sourceBytes:meta.sourceBytes,
    width:meta.width,height:meta.height,duration:meta.duration,rows};
  const blob=new Blob([JSON.stringify(data)],{type:"application/octet-stream"});
  if(!rows.length || blob.size>maxBytes)throw new Error("No samples or analysis too large.");
  return {data,blob};
}

export async function readMatch(input,source,digest){
  const invalid=new Error("Invalid analysis or different original video.");
  if(!input.size || input.size>maxBytes)throw invalid;
  const data=JSON.parse(await input.text());
  const {width,height,duration,rows}=data || {};
  if(data?.version!==version || !["motion","overview","playback","tagged"].includes(data.mode) ||
    data.sourceBytes!==source.size || !validInt(duration,14400000) ||
    !validInt(width,4096) || width<320 || !validInt(height,2304) || height<180 ||
    !Array.isArray(rows) || !rows.length || rows.length>100000 ||
    !rows.every((row,i)=>validRow(row,Math.round(640*height/width),i ? rows[i-1][0] : -1,duration)) ||
    data.digest!==await digest())throw invalid;
  return packMatch(data,data.mode,rows);
}

export function summary({data,blob}){
  let players=0,linked=0,ball=0,projected=0;
  for(const [,boxes,point] of data.rows){
    players+=boxes.length;
    if(point)ball++;
    for(const box of boxes){
      if(box[5]!==null)linked++;
      if(box[6]!==null)projected++;
    }
  }
  return {samples:data.rows.length,first:data.rows[0][0],last:data.rows.at(-1)[0],
    players,linked,ball,projected,bytes:blob.size,mode:data.mode};
}

export function nearestSample(rows,ms){
  let left=0,right=rows.length-1;
  while(left<right){
    const mid=(left+right)>>1;
    if(rows[mid][0]<ms)left=mid+1;
    else right=mid;
  }
  return left>0 && ms-rows[left-1][0]<rows[left][0]-ms ? left-1 : left;
}
