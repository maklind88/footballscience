import { matchSamples } from "./matchSamples.js";
import { nearestSample, packMatch, readMatch, summary } from "./matchFile.js";

const watched=new Map();
let sample,ctx,result,busy=false,cancelled=false,sourceDigest;

function capture({frame,ms,training}){
  try{
    const slot=Math.floor(ms/200);
    if(busy || watched.has(slot) || watched.size>=72000)return;
    if(!ctx){
      const h=Math.round(640*frame.displayHeight/frame.displayWidth);
      if(h<1 || h>1440)throw new Error("Unsupported video dimensions.");
      ctx=new OffscreenCanvas(640,h).getContext("2d",{willReadFrequently:true});
      sample=matchSamples({training});
    }
    const h=ctx.canvas.height;
    ctx.drawImage(frame,0,0,640,h);
    watched.set(slot,sample(ms,ctx.getImageData(0,0,640,h)));
  }finally{
    frame.close();
  }
  return true;
}

async function processFile({file,mode,input,meta,training}){
  const {decodeMatch,fileDigest}=await import("./decodeMatch.js");
  const notify=ratio=>{
    if(cancelled)throw new Error("Stopped");
    postMessage({type:"progress",ratio});
  };
  // Each worker belongs to exactly one connected File.
  const digest=async()=>sourceDigest??=await fileDigest(file,notify);
  if(input)return readMatch(input,file,digest);
  if(mode==="save-playback")return packMatch({...result.data,digest:await digest()},"playback",result.data.rows);
  const rows=[],analyse=matchSamples({training});
  const info=await decodeMatch(file,mode,(ms,image)=>{
    if(rows.length>=100000)throw new Error("Too many samples. Choose motion analysis.");
    rows.push(analyse(ms,image));
  },notify);
  sourceDigest=info.digest;
  return packMatch(info,mode,rows);
}

self.onmessage=async({data})=>{
  try{
    if(data.type==="stop"){
      cancelled=true;
    }else if(data.type==="frame"){
      const added=capture(data);
      postMessage({type:"watched",count:watched.size,ms:data.ms,added});
    }else if(data.type==="sample" && result){
      const rows=result.data.rows;
      const index=data.index ?? nearestSample(rows,data.ms);
      postMessage({type:"sample",index,row:rows[index]});
    }else if(data.type==="analyse" && !busy){
      busy=true;
      cancelled=false;
      try{
        const preview=data.mode==="playback";
        const next=preview ? packMatch({...data.meta,sourceBytes:data.file.size},"playback",
          [...watched.values()].sort((a,b)=>a[0]-b[0])) : await processFile(data);
        if(cancelled)throw new Error("Stopped");
        result=next;
        postMessage({type:"ready",blob:preview ? null : result.blob,stats:summary(result),save:data.mode==="save-playback"});
      }finally{busy=false;}
    }
  }catch(error){
    postMessage({type:"failed",error:error.message || "Analysis unavailable.",capture:data.type==="frame"});
  }
};
