import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";

function preview(dialog,session){
  const find=s=>dialog.querySelector(s);
  const video=find("video"),canvas=find("canvas"),range=find("[type=range]");
  const ctx=canvas.getContext("2d");
  const step=dir=>session.request({type:"sample",index:Number(range.value)+dir});
  find("[data-back]").onclick=()=>step(-1);
  find("[data-next]").onclick=()=>step(1);
  range.oninput=()=>session.request({type:"sample",index:Number(range.value)});
  let current;
  video.onseeked=()=>{
    if(!current || Math.abs(current[0]-video.currentTime*1000)>40)return;
    const [,players,ball]=current;
    canvas.height=Math.round(640*video.videoHeight/video.videoWidth);
    ctx.strokeStyle="#50f6e5";
    ctx.lineWidth=1.6;
    for(const [x,y,w,h] of players)ctx.strokeRect(x-w/2-2,y-h/2-2,w+4,h+4);
    if(ball){
      ctx.strokeStyle="#ffe34c";
      ctx.beginPath();
      ctx.arc(ball[0],ball[1],7,0,Math.PI*2);
      ctx.stroke();
    }
  };
  session.onrow=({row,index})=>{
    if(!row || !session.current())return;
    current=row;
    range.value=index;
    find("[data-back]").disabled=index===0;
    find("[data-next]").disabled=index===Number(range.max);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    find("time").textContent=formatVideoTime(row[0])+"."+String(row[0]%1000).padStart(3,"0");
    find("[data-hits]").textContent=row[1].length+(row[1].length===1?" player candidate":" player candidates")+(row[2]?" / ball candidate":"");
    video.currentTime=row[0]/1000;
  };
  return stats=>{
    range.max=stats.samples-1;
    if(!video.src)video.src=session.video.src;
    session.request({type:"sample",ms:session.video.currentTime*1000});
  };
}

export function openMatchAnalysis(root,run){
  const session=run.matchAnalysis;
  if(session?.dialog?.open)return;
  const doc=root.ownerDocument;
  const dialog=doc.createElement("dialog");
  dialog.className="fs-match-analysis";
  dialog.setAttribute("aria-label","Match analysis");
  dialog.innerHTML=`<header><strong>Match analysis</strong>
    <button type="button" title="Close" aria-label="Close">${icon("x")}</button></header>
    <p role="alert" hidden></p>
    <section hidden>
      <div><select aria-label="Analysis scope" data-scope>
        <option value="tagged">Tagged clips</option>
        <option value="playback">During playback</option>
        <option value="full">Full video</option></select>
        <input type="file" accept=".fsvision" hidden><button data-open>Open analysis</button></div>
      <div data-auto><label><input type="checkbox"> Automatic analysis</label>
        <span data-count></span><button data-watch>Review clips</button></div>
      <div data-full hidden><select aria-label="Full video analysis">
        <option value="overview">Keyframes</option>
        <option value="motion">Motion / 5 Hz</option></select>
        <button data-start>Analyze full video</button></div>
      <div data-job hidden><progress max="1"></progress><span role="status"></span><button data-stop>Stop</button></div>
      <article hidden>
        <div><strong data-kind></strong><span data-info></span>
          <button data-save>${icon("save")} Save analysis</button></div>
        <figure><video muted playsinline preload="metadata"></video><canvas width="640"></canvas></figure>
        <div><button data-back title="Previous sample" aria-label="Previous sample">${icon("chevronLeft")}</button>
          <input type="range" aria-label="Sample" min="0" step="1"><button data-next title="Next sample" aria-label="Next sample">${icon("chevronRight")}</button>
          <time></time></div>
        <div><span data-hits></span><span>Unverified / Local only</span></div>
      </article>
    </section>`;
  const find=s=>dialog.querySelector(s);
  find("header button").onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  (doc.fullscreenElement || doc.body).append(dialog);
  dialog.showModal();
  const alert=find("p");
  if(!session?.current()){
    alert.hidden=false;
    alert.textContent="Reconnect the original local video in FS Player.";
    return;
  }
  session.dialog=dialog;
  find("section").hidden=false;
  const review=preview(dialog,session);
  const checkbox=find("[type=checkbox]"),upload=find("[type=file]");
  const scope=find("[data-scope]"),quality=find("[data-full] select");
  scope.onchange=()=>session.setScope(scope.value);
  checkbox.onchange=()=>{
    run.analysisOff=!checkbox.checked;
    session.setScope(session.scope);
  };
  find("[data-watch]").onclick=()=>session.analyse(session.scope);
  find("[data-start]").onclick=()=>session.analyse(quality.value);
  find("[data-open]").onclick=()=>upload.click();
  upload.onchange=()=>{
    if(upload.files[0])session.analyse(null,upload.files[0]);
    upload.value="";
  };
  find("[data-stop]").onclick=()=>{
    if(session.busy)session.cancel();
    else if(session.tagging)checkbox.click();
  };
  find("[data-save]").onclick=()=>{
    if(!session.current() || !session.result)return;
    if(!session.result.blob){
      session.analyse("save-playback");
      return;
    }
    const a=doc.createElement("a");
    a.href=URL.createObjectURL(session.result.blob);
    a.download="FS-"+session.result.stats.mode+"-"+new Date().toISOString().slice(0,10)+".fsvision";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  let shown;
  function update(){
    if(!dialog.open)return;
    const {result,busy,progress,watched,error}=session;
    const tagged=session.scope==="tagged",full=session.scope==="full";
    const running=tagged && session.tagging;
    scope.value=session.scope;
    scope.disabled=checkbox.disabled=Boolean(busy);
    find("[data-auto]").hidden=full;
    find("[data-full]").hidden=!full;
    checkbox.checked=!run.analysisOff;
    const count=tagged ? session.tagged : watched;
    find("[data-count]").textContent=tagged && !session.clips ? "No tagged clips" :
      (tagged ? session.clips+(session.clips===1?" clip / ":" clips / "):"")+count.toLocaleString()+" samples";
    find("[data-watch]").textContent=tagged ? "Review clips" : "Review watched";
    find("[data-watch]").disabled=busy || running || !count;
    find("[data-start]").disabled=quality.disabled=Boolean(busy);
    find("[data-open]").disabled=busy || running;
    find("[data-job]").hidden=!busy && !running;
    find("progress").value=busy ? progress : session.tagProgress;
    if(busy)find("[role=status]").textContent=Math.min(99,Math.floor(progress*100))+"% / "+Math.floor((performance.now()-session.started)/1000)+" s";
    else if(running)find("[role=status]").textContent=Math.floor(session.tagProgress*100)+"%";
    const message=error || (tagged && session.tagError);
    alert.hidden=!message;
    alert.textContent=message || "";
    find("article").hidden=!result || busy;
    if(shown===result)return;
    shown=result;
    if(!result)return;
    const stats=result.stats;
    find("[data-kind]").textContent={overview:"Keyframes",motion:"Motion",playback:"Watched",tagged:"Tagged clips"}[stats.mode];
    find("[data-info]").textContent=stats.samples.toLocaleString()+" samples / "+(["playback","tagged"].includes(stats.mode)?"":session.elapsed.toFixed(1)+" s / ")+
      (stats.bytes<1e6 ? Math.ceil(stats.bytes/1000)+" KB" : (stats.bytes/1e6).toFixed(2)+" MB");
    review(stats);
    if(result.save){
      result.save=false;
      find("[data-save]").click();
    }
  }
  session.onchange=update;
  update();
  dialog.onclose=()=>{
    session.dialog=session.onchange=session.onrow=null;
    find("video").removeAttribute("src");
    find("video").load();
    dialog.remove();
  };
}
