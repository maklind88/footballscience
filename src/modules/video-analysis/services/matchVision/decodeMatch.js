import { createFile } from "../../../../vendor/mp4box-2.6.0/mp4box.all.mjs";
import { sha256 } from "../../../../vendor/noble-hashes-1.8.0/sha256.mjs";

const MiB=1024*1024;
const unsupported="Use an original H.264 MP4 with a single video track.";
const limit=4*3600*1000;

export function mediaStart(track,timescale){
  const edits=track.edits || [];
  if(!edits.length)return 0;
  const [first,last]=edits;
  if(edits.length>2 || (last && first.media_time!==-1) || (last||first).media_time<0 ||
    edits.some(e=>e.media_rate_integer!==1 || e.media_rate_fraction!==0))throw new Error(unsupported);
  return (last ? first.segment_duration/timescale : 0)-(last||first).media_time/track.timescale;
}

export async function container(file){
  const mp4=createFile(false);
  let info,offset=0;
  mp4.onReady=value=>{info=value;};
  mp4.onError=()=>{throw new Error(unsupported);};
  // Let MP4Box jump over mdat for originals with a trailing sample table.
  for(let n=0;n<24 && !info && offset<file.size;n++){
    const block=await file.slice(offset,offset+2*MiB).arrayBuffer();
    block.fileStart=offset;
    offset=mp4.appendBuffer(block);
    if(!Number.isSafeInteger(offset) || offset<0)break;
  }
  if(info?.videoTracks?.length!==1 || info.isFragmented)throw new Error(unsupported);
  const track=info.videoTracks[0], samples=mp4.getTrackSamplesInfo(track.id);
  const config=samples[0]?.description?.avcC;
  const {width,height}=track.video;
  const duration=Math.round(info.duration*1000/info.timescale);
  if(!config || !track.codec.startsWith("avc1.") || !samples[0].is_sync ||
    !Number.isSafeInteger(duration) || duration<=0 || duration>limit ||
    width<320 || height<180 || width>4096 || height>2304 || track.timescale<=0 ||
    samples.length>1800000 || samples.some((s,i)=>s.description!==samples[0].description ||
      !Number.isSafeInteger(s.offset) || !Number.isSafeInteger(s.size) || s.offset<0 ||
      s.size<1 || s.size>16*MiB || s.offset+s.size>file.size || !Number.isFinite(s.cts) ||
      (i && s.offset<samples[i-1].offset+samples[i-1].size)))throw new Error(unsupported);
  const description=await file.slice(config.start+config.hdr_size,config.start+config.size).arrayBuffer();
  const start=mediaStart(track,info.timescale);
  return {duration,width,height,samples,config:{codec:track.codec,description,codedWidth:width,codedHeight:height},
    timestamp:s=>Math.round(1e6*(s.cts/track.timescale+start))};
}

const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
export async function fileDigest(file,notify){
  const hash=sha256.create();
  for(let offset=0;offset<file.size;offset+=4*MiB){
    const block=await file.slice(offset,offset+4*MiB).arrayBuffer();
    hash.update(new Uint8Array(block));
    notify((offset+block.byteLength)/file.size);
  }
  return hex(hash.digest());
}

// Decode from the preceding keyframe, including references for reordered
// frames, but never measure or export a frame outside the requested window.
export function sampleBounds(samples,timestamp,start,end){
  let first=0,last=-1;
  for(let i=0;i<samples.length;i++){
    const ms=Math.round(timestamp(samples[i])/1000);
    if(samples[i].is_sync && ms<=start)first=i;
    if(ms>=start && ms<end)last=i;
    if(samples[i].is_sync && ms>=end)break;
  }
  return samples.slice(first,last+1);
}

// Only manual full-file jobs compute the export fingerprint during decoding.
export async function decodeMatch(file,mode,consume,notify,window){
  if(!globalThis.VideoDecoder || !globalThis.OffscreenCanvas)throw new Error("Video decoding requires a browser with WebCodecs.");
  const {duration,width,height,samples,config,timestamp}=window?.index || await container(file);
  const overview=mode==="overview";
  if(!overview && mode!=="motion")throw new Error("Invalid sampling mode.");
  const selected=window ? sampleBounds(samples,timestamp,window.start,window.end) : samples;
  if(!selected.length)return;
  const hash=window ? null : sha256.create();
  const canvas=new OffscreenCanvas(640,Math.round(640*height/width));
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  let failure,decoded=0,submitted=0,next=0,previous=-1;
  const decoder=new VideoDecoder({
    error:err=>{failure=err;},
    output(frame){
      try {
        decoded++;
        if(failure)return;
        const ms=Math.round(frame.timestamp/1000);
        if(ms<0 || ms>=duration || ms<next || ms<=previous ||
          (window && (ms<window.start || ms>=window.end)))return;
        if(frame.displayWidth!==width || frame.displayHeight!==height)throw new Error(unsupported);
        ctx.drawImage(frame,0,0,canvas.width,canvas.height);
        consume(ms,ctx.getImageData(0,0,canvas.width,canvas.height));
        previous=ms;
        if(!overview)next=(Math.floor(ms/200)+1)*200;
      }catch(e){failure=e;}
      finally{frame.close();}
    },
  });
  let offset=0,end=window ? selected[0].offset : 0,block;
  const stopAt=window ? selected.at(-1).offset+selected.at(-1).size : file.size;
  async function advance(to){
    // Read any skipped bytes (audio, metadata and unselected GOPs) too.
    while(end<to){
      offset=end;
      const stop=to-end>20*MiB ? end+4*MiB : Math.max(end+4*MiB,to);
      const bytes=await file.slice(end,Math.min(stopAt,stop)).arrayBuffer();
      if(!bytes.byteLength)throw new Error("Video file changed during analysis.");
      block=bytes;
      hash?.update(new Uint8Array(bytes));
      end+=bytes.byteLength;
    }
  }
  try {
    decoder.configure(config);
    for(const s of selected){
      if(overview && !s.is_sync)continue;
      if(s.offset+s.size>end){
        if(s.offset<end){
          const tail=new Uint8Array(block,s.offset-offset);
          await advance(s.offset+s.size);
          const joined=new Uint8Array(tail.length+block.byteLength);
          joined.set(tail);joined.set(new Uint8Array(block),tail.length);
          block=joined.buffer;
          offset=s.offset;
        }else await advance(s.offset+s.size);
        notify(end/file.size);
      }
      if(failure)throw failure;
      if(decoder.decodeQueueSize>=(window ? 8 : 32)){
        await new Promise(resolve=>decoder.addEventListener("dequeue",resolve,{once:true}));
        if(window)notify();
      }
      if(failure)throw failure;
      decoder.decode(new EncodedVideoChunk({type:s.is_sync?"key":"delta",timestamp:timestamp(s),
        data:new Uint8Array(block,s.offset-offset,s.size)}));
      submitted++;
    }
    await decoder.flush();
    if(failure)throw failure;
    if(!decoded || decoded!==submitted)throw new Error("Incomplete video decode.");
    if(window)return;
    while(end<file.size)await advance(Math.min(file.size,end+4*MiB));
    return {duration,width,height,sourceBytes:file.size,digest:hex(hash.digest()),sourceFrames:samples.length,decoded};
  }finally{
    if(decoder.state!=="closed")decoder.close();
  }
}
