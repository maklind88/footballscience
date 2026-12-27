import { geometryFromDrag, pointerPercent } from "../services/presentationLayerGeometryService.js";
import { containedVideoRect } from "./timeline.player-pair.geometry.js";
import { MAX_CLIP_DRAWINGS, drawingPauseSeconds, tracksAt, trackAt, pickTrack, adjustTrack } from "./timeline.clip-drawing.model.js";
import { followBall, continueBall } from "../services/visionBall.js";
import { localFrames } from "../services/fsVisionEngine.js";
import { ballOverlay, visionReplayFrame } from "./timeline.vision-scene.js";
import { followMarkedPlayers, freshPeers } from "./timeline.clip-group-follow.js";
import { createClipPitch } from "./timeline.clip-pitch.js";
import { clipDrawingMarkup, selectionMarkup } from "./timeline.clip-drawing.view.js";
import { bow, snapEnd } from "./clipDrawingGeometry.js";
import { shapeEditor, positionDrawingToolbar } from "./clipDrawingEditor.js";
import { drawingHistory } from "./clipDrawingHistory.js";

const sameFrame = (drawing, atMs) => Math.abs(drawing.atMs - atMs) <= 17;

export function createClipDrawing({ dialog, getSourceId, getRange, getDrawings, changeDrawings, canDraw, onStart, pause, seekTo }) {
  const video = dialog.querySelector("[data-video-analysis-clip-preview]");
  const svg = dialog.querySelector("[data-clip-drawing-overlay]");
  const toggle = dialog.querySelector("[data-clip-drawing-toggle]");
  const controls = dialog.querySelector("[data-clip-drawing-tools]");
  const markers = dialog.querySelector("[data-clip-drawing-markers]");
  const undo = controls?.querySelector("[data-clip-drawing-undo]");
  const redo = controls?.querySelector("[data-clip-drawing-redo]");
  const followDuration = controls?.querySelector("[data-clip-follow-duration]");
  const options = controls?.querySelector("[data-track-options]");
  const adjust = controls?.querySelector("[data-track-adjust]");
  const ballButton = controls?.querySelector("[data-track-ball]");
  const clearBall = controls?.querySelector("[data-clear-ball]");
  const status = controls?.querySelector(".fs-follow-status");
  const clear = controls?.querySelector("[data-clip-drawing-clear]");
  const colors = controls?.querySelectorAll("[data-clip-drawing-color]");
  const time = controls?.querySelector("[data-clip-drawing-time]");
  const duration = controls?.querySelector("[data-clip-drawing-pause]");
  const toolButtons = controls?.querySelectorAll("[data-clip-drawing-tool]");
  const previous = controls?.querySelector('[data-clip-drawing-jump="previous"]');
  const next = controls?.querySelector('[data-clip-drawing-jump="next"]');
  const win = dialog.ownerDocument.defaultView;
  const nextFrame = video.requestVideoFrameCallback?.bind(video) || win.requestAnimationFrame.bind(win);
  const cancelFrame = video.cancelVideoFrameCallback?.bind(video) || win.cancelAnimationFrame.bind(win);
  const events = new win.AbortController();
  const pitch = createClipPitch({dialog,video,getSourceId,refresh:paint,signal:events.signal});
  let tool = "arrow";
  let color = "yellow";
  let weight = "regular";
  let job = null;
  let batch = null;
  let animation;
  let open = false;
  let adjusting = false;
  let ball, pickingBall=false;
  let drag = null;
  let rect = null;
  let lastMarkup = "";
  let lastMarkers = "";
  const listen = (node, name, listener) => node?.addEventListener(name, listener, { signal: events.signal });
  const atFrame = () => Math.round(video.currentTime * 1000);
  const currentBall=()=>ball && ball.sourceId===getSourceId() && ball.src===video.currentSrc &&
    durationHas(ball.atMs) ? ball : null;
  const durationHas = atMs => {
    const range = getRange();
    return range && atMs >= Math.floor(range.start) && atMs < range.end - 2;
  };
  const drawingsForSource = sourceId => sourceId
    ? getDrawings().filter(drawing => drawing.sourceId === sourceId && durationHas(drawing.atMs)) : [];
  const onCurrentFrame = item => item.sourceId === getSourceId() && durationHas(item.atMs) && sameFrame(item, atFrame());
  const history = drawingHistory(getDrawings, changeDrawings, onCurrentFrame, () => ({atMs:atFrame(), sourceId:getSourceId()}));
  const editor = shapeEditor({controls, getDrawings, history, current:onCurrentFrame, redraw:paint, listen, getRect:()=>rect});
  positionDrawingToolbar(controls,listen,events.signal);

  function paintMarkers(moments, range, tracks) {
    const markup = range ? moments.map(atMs => {
      const percent = Math.max(0, (atMs - range.start) * 100 / (range.end - range.start));
      return `<i style="left:${percent.toFixed(4)}%"></i>`;
    }).join("") + tracks.map(item => {
      const start = (item.atMs - range.start) * 100 / (range.end - range.start);
      const length = Math.min(100-start, item.points.at(-1)[0]*100 / (range.end-range.start));
      return `<i class="is-follow" style="left:${start}%;width:${length}%"></i>`;
    }).join("") : "";
    if (markup !== lastMarkers) { markers.innerHTML = markup; lastMarkers = markup; }
  }

  function paint() {
    const sourceId = video.readyState >= 1 ? getSourceId() : "";
    const hasFrame = Boolean(sourceId && rect && video.readyState >= 2 && !video.seeking);
    const atMs = atFrame();
    const range = getRange();
    const sourceDrawings = drawingsForSource(sourceId);
    const moments = [...new Set(sourceDrawings.map(item => item.atMs))].sort((a, b) => a - b);
    const tracks = sourceDrawings.filter(item => item.tool === "track");
    const still = hasFrame && video.paused ? sourceDrawings.filter(item => sameFrame(item, atMs)) : [];
    const visible = still.filter(item => item.tool !== "track");
    const available = hasFrame && Boolean(range) && canDraw();
    const navigating = open && available && video.paused;
    const editing = navigating && durationHas(atMs) && !job;
    if (toggle) {
      toggle.disabled = !available;
      toggle.title = !sourceId ? "Connect the original video to draw" : "Draw";
    }
    svg.classList.toggle("is-drawing", editing);
    svg.classList.toggle("is-selecting", editing && tool==="select");
    const selection=editor.paint(visible,editing,tool,weight);
    paintMarkers(moments, range, tracks);
    if (controls) {
      controls.hidden = !open;
      duration.disabled = !editing;
      followDuration.disabled = !editing;
      controls.querySelector("[data-drawing-static]").hidden = tool === "track";
      controls.querySelector("[data-drawing-motion]").hidden = tool !== "track";
      options.hidden = tool !== "track";
      pitch?.showOptions(editing,tracks,currentBall());
      if(ballButton){
        ballButton.disabled=!editing || !localFrames(video.currentSrc);
        ballButton.setAttribute("aria-pressed",String(pickingBall));
        ballButton.title=currentBall() ? "Track the ball again from here" : "Track the ball in this preview";
        clearBall.hidden=!currentBall();
        clearBall.disabled=!editing;
      }
      adjust.disabled = !editing || !tracksAt(tracks,atMs).active.length;
      adjust.setAttribute("aria-pressed",String(adjusting));
      svg.classList.toggle("is-adjusting", adjusting);
      if (visible.length) duration.value = String(drawingPauseSeconds(visible[0].pauseSeconds));
      clear.disabled = !editing || !still.length;
      undo.disabled = !editing || !history.canUndo();
      redo.disabled = !editing || !history.canRedo();
      for (const button of colors) {
        button.disabled = !editing;
        button.setAttribute("aria-pressed", String(button.dataset.clipDrawingColor === (editor.style()?.color || color)));
      }
      const elapsed = range ? Math.max(0, (atMs - range.start) / 1000) : 0;
      time.textContent = `${elapsed.toFixed(2)} s`;
      previous.disabled = !navigating || !moments.some(moment => moment < atMs);
      next.disabled = !navigating || !moments.some(moment => moment > atMs);
      for (const button of toolButtons) {
        button.disabled = !editing || (getDrawings().length >= MAX_CLIP_DRAWINGS && !["track","select"].includes(button.dataset.clipDrawingTool));
        button.setAttribute("aria-pressed", String(button.dataset.clipDrawingTool === tool));
      }
    }
    if (drag && editing && drag.geometry) visible.push({ tool:tool==="curve" ? "arrow" : tool,
      weight:tool==="track" ? "regular" : weight, color:drag.hit?.item.color || color, geometry: drag.geometry });
    if (job?.item && hasFrame) visible.push(job.item);
    const replaced = drag?.geometry ? drag.hit?.item : job?.original;
    renderOverlay(visible,hasFrame ? tracks : [],atMs,replaced,selection);
  }

  function renderOverlay(visible,tracks,atMs,replaced,selection) {
    const {active,hidden}=tracksAt(tracks,atMs,replaced);
    const target=!video.seeking && video.readyState>=2 && durationHas(atMs) ? currentBall() : null;
    const marker=target && trackAt(target,atMs);
    const extra = pitch?.render(active,rect,hidden,target,atMs) || "";
    const markup = rect && (visible.length || active.length || marker)
      ? clipDrawingMarkup([...visible,...active], rect)+extra+ballOverlay(marker,rect)+selectionMarkup(selection,rect) : "";
    if (markup !== lastMarkup) { svg.innerHTML = markup; lastMarkup = markup; }
  }

  function playTracks() {
    if (animation!=null) cancelFrame(animation);
    const tracks = drawingsForSource(getSourceId()).filter(item => item.tool === "track");
    if (!tracks.length && !currentBall()) return;
    function tick(_,frame) {
      if (video.paused || events.signal.aborted) return;
      const now = frame ? Math.round(frame.mediaTime*1000) : atFrame();
      renderOverlay([],video.seeking || !durationHas(now) ? [] : tracks, now);
      animation = nextFrame(tick);
    }
    tick();
  }

  function report(message) {
    if (!status) return;
    status.hidden = !message;
    status.querySelector("span").textContent = message;
    status.querySelector("button").hidden = !job;
  }

  function cancelFollow() {
    job?.abort();
    job = null;
    report("");
  }

  async function follow(item, original, isBall) {
    const range = getRange();
    const before = getDrawings();
    const limit = original ? original.atMs+7000-item.atMs : 7000;
    const durationMs = Math.min(limit, Number(followDuration.value)*1000, Math.floor(range.end-item.atMs)-1);
    if (durationMs < 250) return report("Too close to clip end.");
    const task = job = new win.AbortController();
    task.item = isBall ? null : item;
    task.original = original;
    const update = (ms,checking) => report(checking ? "Checking track..." :
      `Tracking ${(ms/1000).toFixed(1)} / ${(durationMs/1000).toFixed(1)} s`);
    update(0);
    paint();
    try {
      if(isBall){
        const src=video.currentSrc;
        const result=await followBall(video,item,durationMs,task.signal,update,batch?.vision);
        if(task!==job || !open || !video.paused || !onCurrentFrame(item) || !canDraw() ||
          src!==video.currentSrc || getRange()?.end!==range.end || getRange()?.start!==range.start)return;
        ball=continueBall(currentBall(),{...result.track,src});
        job=null;
        report(result.lost ? `Ball lost after ${(ball.points.at(-1)[0]/1000).toFixed(1)} s` : "");
        return;
      }
      const peers=original ? [] : freshPeers(batch,before,item,durationMs);
      if(!peers.length)batch?.vision?.dispose();
      const previous=original ? null : peers.length ? batch.vision : undefined;
      const {tracks,lost,vision}=await followMarkedPlayers(video,item,durationMs,task.signal,update,peers,previous);
      task.vision=vision;
      if (task !== job || !open || !video.paused || !onCurrentFrame(item) || !canDraw()
        || getRange()?.end !== range.end || getRange()?.start !== range.start) return;
      if (getDrawings() !== before && JSON.stringify(before) !== JSON.stringify(getDrawings())) return;
      const tracked=tracks.at(-1);
      const {points}=tracked;
      const result = original ? adjustTrack(original, tracked) : tracked;
      if (!result) throw new Error("Cannot adjust this track. Choose an earlier frame.");
      history.commit(original ? before.map(entry => entry===original ? result : entry)
        : [...before.slice(0,before.length-peers.length),...tracks]);
      const after=JSON.stringify(getDrawings());
      batch=original ? null : {after,count:tracks.length,durationMs,vision};
      adjusting = false;
      job = null;
      report(lost ? `Track lost after ${(points.at(-1)[0]/1000).toFixed(1)} s` : "");
    } catch (error) {
      if (task !== job) return;
      job = null;
      report(error.name === "SecurityError" ? "Reconnect the local file to track." : error.message);
    } finally {
      if(task.vision!==batch?.vision)task.vision?.dispose();
      if (job === task) cancelFollow();
      if (!events.signal.aborted) paint();
    }
  }

  function size() {
    const { width, height } = video.getBoundingClientRect();
    rect = containedVideoRect(width, height, video.videoWidth, video.videoHeight);
    if (rect) {
      svg.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);
      Object.assign(svg.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    }
    paint();
  }

  function dismiss() {
    if (!open) return false;
    cancelFollow();
    open = false;
    batch?.vision?.dispose();
    batch = null;
    adjusting = false;
    pickingBall = false;
    drag = null;
    toggle?.setAttribute("aria-expanded", "false");
    paint();
    return true;
  }

  function updateDrag(event) {
    if (drag?.id !== event.pointerId) return;
    let point = pointerPercent(event, svg);
    if (drag.shape) {
      if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>2 || drag.moved) {
        drag.moved=true;
        editor.drag(drag.shape,point,event.shiftKey);
      }
      return;
    }
    if (drag.hit) {
      const {geometry} = drag.hit;
      const clamp = n => Math.min(100,Math.max(0,n));
      drag.geometry = { ...geometry, cx:clamp(geometry.cx + point.x-drag.start.x), cy:clamp(geometry.cy + point.y-drag.start.y) };
      return;
    }
    if (tool === "track" || tool === "circle") {
      const dx = Math.abs(point.x-drag.start.x), dy = Math.abs(point.y-drag.start.y);
      drag.geometry = dx < .5 && dy < .5
        ? { cx: drag.start.x, cy: drag.start.y, rx: 1.9, ry: 5.4 }
        : { cx: (point.x+drag.start.x)/2, cy: (point.y+drag.start.y)/2, rx: Math.max(.4,dx/2), ry: Math.max(.6,dy/2) };
      return;
    }
    if (Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < .75 && tool !== "spotlight") {
      drag.geometry = null;
    } else {
      if (event.shiftKey && ["line","arrow","curve"].includes(tool)) point=snapEnd(drag.start,point,rect);
      drag.geometry = geometryFromDrag(tool === "spotlight" ? tool : "arrow", drag.start, point);
      if (tool==="curve") drag.geometry=bow(drag.geometry,rect);
      if (tool === "area" && (Math.abs(point.x-drag.start.x)<.3 || Math.abs(point.y-drag.start.y)<.3)) drag.geometry = null;
    }
  }

  listen(toggle, "click", () => {
    if (dismiss() || toggle.disabled) return;
    onStart();
    pause();
    open = true;
    toggle.setAttribute("aria-expanded", "true");
    paint();
    const selected = [...toolButtons].find(button => !button.disabled && button.dataset.clipDrawingTool === tool);
    (selected || controls.querySelector("[data-clip-drawing-done]")).focus({ preventScroll: true });
  });
  listen(duration, "change", () => {
    if (duration.disabled || !open || !canDraw()) return;
    const pauseSeconds = drawingPauseSeconds(Number(duration.value));
    const drawings = getDrawings();
    if (drawings.some(onCurrentFrame)) {
      history.commit(drawings.map(item => onCurrentFrame(item) && item.tool!=="track" ? { ...item, pauseSeconds } : item));
      paint();
    }
  });
  listen(controls, "click", event => {
    if (event.target.closest("[data-follow-cancel]")) { cancelFollow(); paint(); return; }
    if (event.target.closest("[data-clip-drawing-done]")) {
      dismiss();
      toggle.focus({ preventScroll: true });
      return;
    }
    const button = event.target.closest("[data-clip-drawing-tool]");
    if (button) { editor.reset(); drag = null; adjusting = pickingBall = false; tool = button.dataset.clipDrawingTool; report(""); paint(); }
    if(event.target.closest("[data-track-ball]") && !ballButton.disabled){
      drag=null;
      adjusting=false;
      pickingBall=!pickingBall;
      report(pickingBall ? "Select the ball" : "");
      paint();
    }
    if(event.target.closest("[data-clear-ball]") && !clearBall.disabled){
      ball=null;
      pickingBall=false;
      report("");
      paint();
    }
    if (event.target.closest("[data-track-adjust]") && !adjust.disabled) {
      drag = null; pickingBall=false; adjusting = !adjusting; report(""); paint();
    }
    const swatch = event.target.closest("[data-clip-drawing-color]");
    if (swatch) { drag = null; color = swatch.dataset.clipDrawingColor; editor.update({color}); paint(); }
    const stroke=event.target.closest("[data-drawing-weight]");
    if (stroke) { drag=null; weight=stroke.dataset.drawingWeight; editor.update({weight}); paint(); }
    if (event.target.closest("[data-clip-drawing-clear]") && !clear.disabled) {
      drag = null;
      const before = getDrawings();
      editor.reset();
      history.commit(before.filter(item => !onCurrentFrame(item)));
      paint();
    }
    if (event.target.closest("[data-clip-drawing-undo]") && !undo.disabled) {
      drag = null;
      editor.reset();
      history.undo();
      paint();
    }
    if (event.target.closest("[data-clip-drawing-redo]") && !redo.disabled) {
      editor.reset();
      history.redo();
      paint();
    }
    const jump = event.target.closest("[data-clip-drawing-jump]");
    if (jump && !jump.disabled) {
      const moments = drawingsForSource(getSourceId()).map(item => item.atMs).sort((a, b) => a - b);
      const atMs = atFrame();
      const target = jump === previous ? moments.findLast(moment => moment < atMs) : moments.find(moment => moment > atMs);
      if (target !== undefined) {
        seekTo(target);
        controls.querySelector("[data-clip-drawing-done]").focus({ preventScroll: true });
      }
    }
  });
  listen(svg, "pointerdown", event => {
    if (!svg.classList.contains("is-drawing") || drag || event.button !== 0) return;
    event.preventDefault();
    const start = pointerPercent(event,svg);
    if (tool!=="track") {
      controls.focus({preventScroll:true});
      const shape=editor.pick(start,tool);
      if (shape) {
        svg.setPointerCapture(event.pointerId);
        drag={id:event.pointerId, shape, x:event.clientX, y:event.clientY, sourceId:getSourceId(), atMs:atFrame()};
        paint();
        return;
      }
      if (tool==="select") return paint();
    }
    if (!adjusting && !pickingBall && getDrawings().length >= MAX_CLIP_DRAWINGS) return report("Drawing limit reached.");
    if(pickingBall){
      pickingBall=false;
      const geometry={cx:start.x,cy:start.y,rx:0,ry:0};
      return void follow({tool:"ball",geometry,sourceId:getSourceId(),atMs:atFrame()},null,true);
    }
    const hit = adjusting ? pickTrack(drawingsForSource(getSourceId()).filter(d=>d.tool==="track"),start,atFrame()) : null;
    if (adjusting && !hit) return report("Select a tracked player.");
    svg.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, start, hit, sourceId: getSourceId(), atMs: atFrame() };
  });
  listen(svg, "pointermove", event => { if (drag) { updateDrag(event); paint(); } });
  listen(svg, "pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    updateDrag(event);
    const { geometry, atMs, sourceId, hit, shape } = drag;
    drag = null;
    const valid = sourceId && sourceId === getSourceId() && atMs === atFrame() && canDraw() && video.paused && !video.seeking && open;
    if (shape) editor.finish(shape,valid);
    if (geometry && valid) {
      if (tool === "track") return void follow({ tool, color:hit ? hit.item.color : color, geometry, sourceId, atMs }, hit?.item);
      const drawings = getDrawings();
      const frame = drawings.find(onCurrentFrame)?.atMs ?? atMs;
      history.commit([...drawings, { tool:tool==="curve" ? "arrow" : tool, color, weight, geometry, sourceId, atMs: frame, pauseSeconds: Number(duration.value) }]);
      editor.selectLast();
    }
    paint();
  });
  listen(svg, "lostpointercapture", () => { drag = null; editor.cancel(); paint(); });
  for (const event of ["play", "emptied", "error"]) listen(video, event, () => { dismiss(); paint(); });
  listen(video, "play", playTracks);
  listen(video,"emptied",()=>{ball=null;});
  listen(video, "seeking", () => { cancelFollow(); drag = null; paint(); });
  for (const event of ["loadeddata", "resize"]) listen(video, event, size);
  for (const event of ["pause", "seeked", "ended"]) listen(video, event, paint);
  const observer = new win.ResizeObserver(size);
  observer.observe(video);
  size();

  return {
    dismiss, refresh: paint,
    replaySource(){
      const src=video.currentSrc,id=getSourceId(),range=getRange();
      if(!id || !range || !localFrames(src) || video.readyState<2 || video.seeking || job)return;
      const tracks=drawingsForSource(id).filter(p=>p.tool==="track"),target=currentBall();
      const items=target ? [...tracks,target] : tracks;
      if(!items.length)return;
      const start=Math.max(range.start,Math.min(...items.map(t=>t.atMs)));
      const end=Math.min(range.end,Math.max(...items.map(t=>t.atMs+t.points.at(-1)[0])));
      if(end<=start)return;
      const {pair,registration}=pitch?.replaySettings() || {};
      const isCurrent=()=>!events.signal.aborted && video.currentSrc===src && getSourceId()===id &&
        getRange()?.start===range.start && getRange()?.end===range.end;
      const at=atFrame();
      pause();
      dismiss();
      return {vision:true,src,isCurrent,registration,range:{startMs:start,endMs:end},sourceRange:{start,end},
        at:at>=start && at<end && items.some(item=>trackAt(item,at)) ? at : start,
        frame:visionReplayFrame(tracks,target,pair),
        onClose:seconds=>{if(isCurrent())seekTo(seconds*1000);}};
    },
    nextPausePoint(from, to) {
      if (!getDrawings().some(item => item.atMs > from && item.atMs <= to)) return;
      const cue = drawingsForSource(getSourceId()).filter(item => item.tool !== "track" && item.atMs > from && item.atMs <= to)
        .sort((a, b) => a.atMs - b.atMs)[0];
      if (cue) return { atMs: cue.atMs, pauseSeconds: drawingPauseSeconds(cue.pauseSeconds) };
    },
    dispose() { cancelFollow(); batch?.vision?.dispose(); if (animation!=null) cancelFrame(animation); events.abort(); observer.disconnect(); },
  };
}
