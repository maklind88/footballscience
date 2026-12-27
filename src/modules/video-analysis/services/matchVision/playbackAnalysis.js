import { activeMediaReference } from "../mediaProductionService.js";
import { getLocalVideoFile } from "../localVideoBridgeService.js";
import { isTraining } from "../trainingSession.js";

function source(state,video){
  if(!state?.canEdit || !state.video?.id || !video?.src)return;
  const ref=activeMediaReference(state);
  if(!ref?.objectUrl || video.src!==ref.objectUrl || ref.playbackWindow || ref.playbackProxy)return;
  const file=getLocalVideoFile(ref);
  if(!file)return;
  const key=JSON.stringify([state.staff?.viewerId,state.match?.id,state.video.id,ref.objectUrl]);
  return {key,file,training:isTraining(state)};
}

function startSession(run,original,active){
  let worker,pending=false,timer,stopped=false,lastSlot=-1;
  const sampled=new Set();
  const session={
    ...original,active,watched:0,error:"",video:null,progress:0,
    current,observe,dispose,analyse,cancel:()=>request({type:"stop"}),request,attach,
  };
  function current(){
    return !stopped && session.active() && session.video?.isConnected &&
      source(run.store.getState(),session.video)?.key===original.key;
  }
  function update(){session.onchange?.();}
  function dispose(){
    stopped=true;
    clearTimeout(timer);
    cancel();
    session.dialog?.close();
    session.result=null;
    if(run.matchAnalysis===session)run.matchAnalysis=null;
  }
  function cancel(){
    worker?.terminate();
    worker=null;
    pending=false;
    lastSlot=-1;
    sampled.clear();
    Object.assign(session,{busy:false,watched:0,progress:0,result:null,error:""});
    update();
  }
  function fail(message){
    cancel();
    run.analysisOff=true;
    session.error=message;
    update();
  }
  function message({data}){
    if(stopped)return;
    if(data.type==="watched"){
      pending=false;
      if(data.added)sampled.add(Math.floor(data.ms/200));
      session.watched=data.count;
    }else if(data.type==="failed"){
      pending=false;
      if(data.capture)run.analysisOff=true;
      session.error=data.error;
      session.busy=false;
    }else if(data.type==="sample"){
      session.onrow?.(data);
      return;
    }else if(data.type==="progress")session.progress=data.ratio;
    else if(data.type==="ready"){
      session.result=data;
      session.elapsed=(performance.now()-session.started)/1000;
      session.busy=false;
      session.progress=1;
    }
    update();
  }
  function request(data,transfer=[]){
    try{
      if(!worker){
        worker=new Worker(new URL("./matchWorker.js",import.meta.url),{type:"module"});
        worker.onmessage=message;
        worker.onerror=()=>fail("Analysis worker unavailable.");
      }
      worker.postMessage(data,transfer);
    }catch{
      data.frame?.close();
      fail("Background analysis unavailable in this browser.");
    }
  }
  function analyse(mode,input){
    if(session.busy || !current())return;
    const video=session.video;
    const meta={duration:Math.round(video.duration*1000),width:video.videoWidth,height:video.videoHeight};
    Object.assign(session,{busy:true,progress:0,error:"",started:performance.now()});
    update();
    request({type:"analyse",...original,mode,input,meta});
  }
  function observe(){
    const video=session.video;
    if(stopped || run.analysisOff || timer!=null || video.paused || video.ended || !globalThis.VideoFrame)return;
    // Do not subscribe to every compositor frame. A tag can scroll the video
    // offscreen on narrow layouts; sampling must not force extra presentations.
    const toNextSlot=200-(video.currentTime*1000+100)%200;
    const delay=Math.max(35,Math.min(195,toNextSlot/Math.max(.5,video.playbackRate)));
    timer=setTimeout(()=>{
      timer=null;
      if(stopped || video!==session.video || video.paused || video.ended || run.analysisOff)return;
      observe();
      const ms=Math.round(video.currentTime*1000),slot=Math.floor(ms/200);
      if(session.busy || pending || slot===lastSlot || sampled.has(slot) || video.seeking ||
        video.readyState<2 || video.currentSrc!==video.src || !current() ||
        !(ms>=0 && ms<Math.round(video.duration*1000) && video.duration<=14400))return;
      lastSlot=slot;
      try{
        // VideoFrame's default timestamp can refer to a different timebase.
        // Use the active original's media clock, excluding seeks above.
        const frame=new VideoFrame(video,{timestamp:ms*1000});
        pending=true;
        request({type:"frame",frame,ms,training:original.training},[frame]);
      }catch{fail("Playback samples unavailable in this browser.");}
    },delay);
  }
  function attach(video){
    if(session.video!==video){
      clearTimeout(timer);
      timer=null;
      session.video=video;
    }
    observe();
  }
  return session;
}

// One original, one viewer and one workspace session. No tags, roster IDs,
// images or locations are written to the shared application state.
export function connectMatchAnalysis(run,video,active){
  if(!run)return;
  const original=source(run.store.getState(),video);
  if(run.matchAnalysis && run.matchAnalysis.key!==original?.key)run.matchAnalysis.dispose();
  if(!original)return;
  const session=run.matchAnalysis??=startSession(run,original,active);
  session.active=active;
  session.attach(video);
  return session;
}
