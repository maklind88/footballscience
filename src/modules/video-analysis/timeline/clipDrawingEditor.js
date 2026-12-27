import { drawingColor, drawingWeight, MAX_CLIP_DRAWINGS } from "./timeline.clip-drawing.model.js";
import { editShape, moveShape, pickShape } from "./clipDrawingGeometry.js";

export function positionDrawingToolbar(controls, listen, signal) {
  if (!controls) return;
  const grip = controls.querySelector("[data-clip-drawing-grip]");
  const screen = controls.parentElement;
  let drag, offset;
  function place() {
    if (!offset || controls.hidden) return;
    const left = Math.max(4,Math.min(offset.x,screen.clientWidth-controls.offsetWidth-4));
    const top = Math.max(4,Math.min(offset.y,screen.clientHeight-controls.offsetHeight-4));
    Object.assign(controls.style,{left:left+"px",top:top+"px",translate:"none"});
    controls.classList.toggle("is-docked-low",top+controls.offsetHeight>screen.clientHeight-50);
  }
  listen(grip,"pointerdown",e=>{
    if (e.button!==0 || drag) return;
    grip.setPointerCapture(e.pointerId);
    const box = controls.getBoundingClientRect(), parent = screen.getBoundingClientRect();
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, left:box.left-parent.left, top:box.top-parent.top };
  });
  listen(grip,"pointermove",e=>{
    if (drag?.id!==e.pointerId) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if (Math.hypot(dx,dy)<4 && !drag.moved) return;
    drag.moved=true;
    offset={x:drag.left+dx, y:drag.top+dy};
    place();
  });
  function dock() {
    const low = controls.getBoundingClientRect().top-screen.getBoundingClientRect().top>screen.clientHeight/2;
    offset={x:(screen.clientWidth-controls.offsetWidth)/2,y:low ? 8 : screen.clientHeight-controls.offsetHeight-8};
    place();
  }
  listen(grip,"pointerup",e=>{ if (drag?.id===e.pointerId && !drag.moved) dock(); });
  listen(grip,"lostpointercapture",()=>{drag=null;});
  listen(grip,"click",e=>{ if (e.detail===0) dock(); });
  const observer=new controls.ownerDocument.defaultView.ResizeObserver(place);
  observer.observe(screen);
  observer.observe(controls);
  signal.addEventListener("abort",()=>observer.disconnect(),{once:true});
}

export function shapeEditor({controls, getDrawings, history, current, redraw, listen, getRect}) {
  const actions=controls?.querySelector("[data-shape-actions]");
  const copy=actions?.querySelector("[data-clip-drawing-copy]");
  const remove=actions?.querySelector("[data-clip-drawing-delete]");
  const weights=controls?.querySelector("[data-drawing-weights]");
  let selected=-1, preview=null, enabled=false;
  function getSelected() {
    const item=getDrawings()[selected];
    return enabled && item && item.tool!=="track" && current(item) ? item : null;
  }
  function reset() { selected=-1; preview=null; }
  function update(changes) {
    if (!getSelected()) return;
    history.commit(getDrawings().map((item,i)=>i===selected ? {...item,...changes} : item));
  }
  function duplicate() {
    const item=getSelected();
    if (!item || copy.disabled) return;
    const rect=getRect();
    const geometry=moveShape(item,1600/rect.width,1600/rect.height);
    history.commit([...getDrawings(),{...item,geometry}]);
    selected=getDrawings().length-1;
    redraw();
  }
  function erase() {
    if (!getSelected()) return;
    history.commit(getDrawings().filter((_,i)=>i!==selected));
    reset();
    redraw();
  }
  listen(copy,"click",duplicate);
  listen(remove,"click",erase);
  listen(controls,"keydown",e=>{
    if (!enabled || e.altKey || e.target.closest("input,textarea,select,[contenteditable]")) return;
    if (e.metaKey || e.ctrlKey) {
      if (e.key.toLowerCase()!=="z") return;
      e.preventDefault();
      e.stopPropagation();
      reset();
      if (e.shiftKey) history.redo(); else history.undo();
      return redraw();
    }
    const item=getSelected();
    if (!item) return;
    const step=e.shiftKey ? 10 : 1;
    const rect=getRect();
    const shift={ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowRight:[1,0],ArrowDown:[0,1]}[e.key];
    if (!shift && e.key!=="Delete" && e.key!=="Backspace") return;
    e.preventDefault();
    e.stopPropagation();
    if (!shift) return erase();
    update({geometry:moveShape(item,shift[0]*step*100/rect.width,shift[1]*step*100/rect.height)});
    redraw();
  });
  return {
    reset, update,
    selectLast(){ selected=getDrawings().length-1; },
    selected:getSelected,
    pick(point,tool){
      const item=getSelected();
      const candidates=tool==="select" ? getDrawings().filter(current) : item ? [item] : [];
      const hit=pickShape(candidates,item,point,getRect());
      reset();
      if (!hit) return null;
      selected=getDrawings().indexOf(hit.item);
      return {...hit,start:point};
    },
    drag(hit,point,snap){
      if (hit.item!==getSelected()) return;
      const next=editShape(hit,point,getRect(),snap);
      if (next) preview={...hit.item,geometry:next};
    },
    finish(hit,valid){
      if (valid && preview && hit.item===getSelected()) update({geometry:preview.geometry});
      preview=null;
    },
    cancel(){ preview=null; },
    paint(visible,editing,tool,weight){
      enabled=editing && tool!=="track";
      const item=getSelected();
      if (!item) reset();
      if (!actions) return null;
      actions.hidden=weights.hidden=tool==="track";
      copy.disabled=!item || getDrawings().length>=MAX_CLIP_DRAWINGS;
      remove.disabled=!item;
      for (const button of weights.children) {
        button.disabled=!enabled;
        button.setAttribute("aria-pressed",String(button.dataset.drawingWeight===(item ? drawingWeight(item.weight) : weight)));
      }
      if (preview && item) {
        const index=visible.indexOf(item);
        if (index>=0) visible[index]=preview;
      }
      return preview || item;
    },
    style(){
      const item=getSelected();
      return item ? {color:drawingColor(item.color), weight:drawingWeight(item.weight)} : null;
    },
  };
}
