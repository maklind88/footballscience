// One local tracking batch, not a video library. Keep only the neighbourhood
// of the first mark on the fixed source clock (at most 23.4 MiB of RGBA).
const tileWidth=304, tileHeight=192, maxFrames=105;
const miss=Symbol("outside vision window");

export function localFrames(src) {
  return /^(?:blob:|file:|https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/)/.test(src);
}

class FrameWindow {
  constructor(scan,w,h,point) {
    this.x=Math.round(point[1]*w/100)-tileWidth/2;
    this.y=Math.round(point[2]*h/100)-tileHeight/2;
    const canvas=scan.ownerDocument.createElement("canvas");
    canvas.width=tileWidth;
    canvas.height=tileHeight;
    this.ctx=canvas.getContext("2d",{willReadFrequently:true});
    this.ctx.drawImage(scan,-this.x,-this.y,w,h);
  }
}

export function readPixels(ctx,frame,dx,dy,w,h,width,height) {
  if(frame instanceof FrameWindow){
    const x=-dx-frame.x,y=-dy-frame.y;
    if(x<0 || y<0 || x+width>tileWidth || y+height>tileHeight)throw miss;
    return frame.ctx.getImageData(x,y,width,height).data;
  }
  ctx.clearRect(0,0,width,height);
  ctx.drawImage(frame,dx,dy,w,h);
  return ctx.getImageData(0,0,width,height).data;
}

function createWindow(video,{sourceId,atMs},duration) {
  const {videoWidth,videoHeight,currentSrc}=video;
  const scale=Math.min(1,1120/videoWidth);
  const w=Math.round(videoWidth*scale),h=Math.round(videoHeight*scale);
  const frames=[];
  let timer,closed=false;
  function dispose() {
    clearTimeout(timer);
    closed=true;
    for(const [,frame] of frames)frame.ctx.canvas.width=0;
    frames.length=0;
  }
  function capture(scan,ms,point) {
    if(closed)return;
    if(frames.length>=maxFrames || scan.videoWidth!==videoWidth || scan.videoHeight!==videoHeight)return dispose();
    // Allocation is optional. A device short on canvas memory can still
    // complete the normal single-player pass.
    try {frames.push([ms,new FrameWindow(scan,w,h,point)]);}
    catch {dispose();}
  }
  function matches(next,item,ms) {
    return !closed && video===next && next.currentSrc===currentSrc &&
      videoWidth===next.videoWidth && videoHeight===next.videoHeight &&
      sourceId===item.sourceId && atMs===item.atMs && duration===ms;
  }
  function retain() {
    if(closed || frames.at(-1)?.[0]!==duration)return dispose();
    clearTimeout(timer);
    timer=setTimeout(dispose,30000);
    return session;
  }
  async function replay(signal,read) {
    let start=performance.now();
    for(const [ms,frame] of frames){
      signal.throwIfAborted();
      if(!read(ms,frame))break;
      if(performance.now()-start>=10){
        await new Promise(resolve=>setTimeout(resolve,0));
        start=performance.now();
      }
    }
    signal.throwIfAborted();
    if(closed)throw miss;
  }
  const session={capture,matches,dispose,retain,replay};
  return session;
}

// Restart with fresh motion and appearance state on a miss. Never combine
// partial replay and decoder paths or swallow an actual tracking error.
export async function runVisionBatch(video,item,duration,signal,previous,run) {
  if(previous?.matches(video,item,duration)){
    try {
      const result=await run({replay:previous.replay});
      return {...result,vision:previous.retain()};
    } catch(error) {
      previous.dispose();
      if(error!==miss)throw error;
      signal.throwIfAborted();
    }
  } else previous?.dispose();
  if(previous!==undefined || !localFrames(video.currentSrc) || duration>7000)return run();
  const window=createWindow(video,item,duration);
  try {
    const result=await run({capture:window.capture});
    signal.throwIfAborted();
    return {...result,vision:window.retain()};
  } catch(error) {
    window.dispose();
    throw error;
  }
}
