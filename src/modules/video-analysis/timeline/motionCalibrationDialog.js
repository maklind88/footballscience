import { motionLandmarks, registerMotionPlane, solveMotionPlane } from "../services/motionCalibration.js";
import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";

export function openMotionCalibration(video, apply, { centreCircle = false, automatic = false } = {}) {
  if (automatic && !video.seeking && video.readyState>=2) {
    const size={length:105,width:68,training:false,circle:true,automatic:true};
    let locate;
    try {
      locate=registerMotionPlane(video,null,size);
    } catch (error) {
      if (error.name!=="SecurityError") throw error;
    }
    if (locate) {
      apply(locate,size);
      return null;
    }
  }
  const doc=video.ownerDocument;
  const dialog=doc.createElement("dialog");
  dialog.className="fs-motion-calibration";
  dialog.setAttribute("aria-label","Pitch calibration");
  dialog.innerHTML=`<header><strong>Pitch calibration</strong>
    <select aria-label="Surface"><option>Match pitch</option><option>Training area</option><option>Centre circle</option></select>
    <label>Length (m)<input type="number" min="80" max="150" step="any" value="105"></label>
    <label>Width (m)<input type="number" min="45" max="150" step="any" value="68"></label>
    <button type="button" aria-label="Close calibration" title="Close calibration">${icon("x")}</button></header>
    <div><canvas aria-label="Video landmarks"></canvas></div>
    <footer><select aria-label="Landmark"></select>
      <button type="button" title="Undo point" aria-label="Undo point">${icon("undo2")}</button>
      <output role="status"></output><button type="button">Apply estimate</button></footer>`;
  const [surface,landmark]=dialog.querySelectorAll("select");
  if (centreCircle && !automatic) surface.selectedIndex=2;
  const [length,width]=dialog.querySelectorAll("input");
  const [close,undo,save]=dialog.querySelectorAll("button");
  const canvas=dialog.querySelector("canvas"), status=dialog.querySelector("output");
  const ctx=canvas.getContext("2d");
  const selected=[];
  const dimensions=() => ({length:length.valueAsNumber,width:width.valueAsNumber,training:surface.selectedIndex===1,circle:surface.selectedIndex===2});
  function redraw() {
    const size=dimensions();
    const available=motionLandmarks(size.length,size.width,size.training);
    if (surface.selectedIndex===2) {
      const x=size.length/2, y=size.width/2;
      available.splice(0,available.length,available[2],["Right circle · level with centre spot",x+9.15,y],
        available[3],["Left circle · level with centre spot",x-9.15,y]);
    }
    const ordered=size.circle ? [...selected].sort((a,b)=>a.id-b.id) : selected;
    const points=ordered.map(({id,x,y}) => ({x,y,xM:available[id][1],yM:available[id][2]}));
    landmark.replaceChildren();
    available.forEach(([label],id) => {
      if (selected.some(p=>p.id===id)) return;
      const option=doc.createElement("option");
      option.value=id;
      option.textContent=label;
      landmark.append(option);
    });
    landmark.disabled=!landmark.options.length;
    undo.disabled=!selected.length;
    const valid=length.checkValidity() && width.checkValidity() && size.length && size.width;
    const fit=valid && solveMotionPlane(points,size);
    status.textContent=!valid ? "Check dimensions" : automatic && !selected.length && !size.training ? "Auto unavailable · 0 / 4 landmarks" :
      selected.length<4 ? `${points.length} / 4 landmarks` :
      fit ? `${points.length} landmarks · Estimated` : "Check landmark order and spread";
    save.disabled=!fit;
    ctx.drawImage(video,0,0,canvas.width,canvas.height);
    const unit=canvas.width/Math.max(1,canvas.clientWidth);
    ctx.lineWidth=2*unit;
    ctx.font=`bold ${12*unit}px system-ui`;
    ctx.textAlign="center";
    points.forEach(({x,y},i) => {
      const u=x*canvas.width,v=y*canvas.height;
      ctx.fillStyle="#062530"; ctx.strokeStyle="#68fcdc";
      ctx.beginPath(); ctx.arc(u,v,9*unit,0,2*Math.PI); ctx.fill(); ctx.stroke();
      ctx.fillStyle="white"; ctx.fillText(i+1,u,v+4*unit);
    });
    save.onclick=() => {
      if (!fit) return;
      const locate=registerMotionPlane(video,points,size);
      if (!locate) {
        status.textContent=size.circle ? "Move to a clearer view of the circle and halfway line" : "Weak landmark contrast or too close to the edge";
        return;
      }
      dialog.close();
      apply(locate,size);
    };
  }
  canvas.width=video.videoWidth; canvas.height=video.videoHeight;
  canvas.onclick=e => {
    if (landmark.disabled || selected.length>=12) return;
    const bounds=canvas.getBoundingClientRect();
    const x=(e.clientX-bounds.left)/bounds.width, y=(e.clientY-bounds.top)/bounds.height;
    selected.push({id:Number(landmark.value),x,y});
    redraw();
  };
  surface.onchange=() => {
    const training=surface.selectedIndex===1;
    length.min=training?"3":"80"; width.min=training?"3":"45";
    length.value=training?"30":"105"; width.value=training?"20":"68";
    selected.length=0;
    redraw();
  };
  length.oninput=width.oninput=redraw;
  undo.onclick=() => { selected.pop(); redraw(); };
  close.onclick=() => dialog.close();
  const observer=new doc.defaultView.ResizeObserver(() => {
    const box=canvas.parentElement;
    const scale=Math.min(box.clientWidth/canvas.width,box.clientHeight/canvas.height);
    canvas.style.width=canvas.width*scale+"px";
    canvas.style.height=canvas.height*scale+"px";
    const id=landmark.value;
    redraw();
    if (id) landmark.value=id;
  });
  dialog.onclose=() => { observer.disconnect(); dialog.remove(); };
  doc.body.append(dialog);
  dialog.showModal();
  observer.observe(canvas.parentElement);
  redraw();
  return dialog;
}
