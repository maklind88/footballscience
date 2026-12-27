import { createPlayerFocus } from "./PlayerFocus.js";
import { openMotionCalibration } from "../timeline/motionCalibrationDialog.js";
import { containedVideoRect, pairPointerPoint } from "../timeline/timeline.player-pair.geometry.js";

// Match samples contain image-space detections, not player names or poses.
// Only a measured ground position is eligible for the 3D pitch.
function samplePoint(box, height, plane) {
  const [x, y, width, h, , , px, py] = box;
  // Samples bound the shirt, not the whole body. Include the legs in the crop.
  const point = { x:x/640, y:(y+.25*h)/height, width:Math.max(8,width*1.6)/640, height:Math.max(19,h*2.4)/height };
  const data = { point, caption:"Player candidate" };
  const projected = plane?.project([{groundPoint:{ x:x/640, y:(y+h)/height }}]);
  if (projected) Object.assign(data, projected);
  else if (Number.isFinite(px) && Number.isFinite(py)) {
    Object.assign(data, { positions:[[px/10, py/10]], length:105, width:68, estimated:true });
  }
  return data;
}

export function matchFocus(dialog, video, canvas) {
  const ctx = canvas.getContext("2d");
  const select = dialog.querySelector("[data-focus-player]");
  const focus = createPlayerFocus(dialog.querySelector(".fs-player-focus"), draw);
  const calibrate = dialog.querySelector("[data-sample-calibrate]");
  let current, selected = -1, pinned, registration, calibration;
  calibrate.onclick = () => {
    if (!current || video.seeking || video.readyState < 2) return;
    calibration = openMotionCalibration(video, locate => {
      registration = locate;
      draw();
    });
  };
  function draw() {
    if (!current || video.seeking || video.readyState < 2 || Math.abs(current[0]-video.currentTime*1000)>40) return;
    const [ms, players, ball] = current;
    canvas.height = Math.round(640 * video.videoHeight / video.videoWidth);
    for (const [index,[x,y,w,h]] of players.entries()) {
      ctx.strokeStyle = index === selected ? "#ffdd61" : "#50f6e5";
      ctx.lineWidth = index === selected ? 2.5 : 1.3;
      ctx.strokeRect(x-w/2-2,y-h/2-2,w+4,h+4);
    }
    if (ball) {
      ctx.strokeStyle = "#ffe34c";
      ctx.beginPath();
      ctx.arc(ball[0],ball[1],7,0,Math.PI*2);
      ctx.stroke();
    }
    const target = players[selected];
    const plane = target && focus.wantsPitch ? registration?.(video) : null;
    const data = target ? samplePoint(target,canvas.height,plane) : null;
    calibrate.hidden = !focus.wantsPitch || !target || !!data.positions;
    focus.draw(video, data, ms);
  }
  function choose(index) {
    selected = index;
    pinned = index < 0 ? null : { ms:current[0], id:current[1][index][5] };
    select.value = String(index);
    draw();
  }
  select.onchange = () => choose(Number(select.value));
  canvas.onclick = event => {
    if (!current || video.seeking) return;
    const rect = canvas.getBoundingClientRect();
    const point = pairPointerPoint(event.clientX-rect.left,event.clientY-rect.top,
      containedVideoRect(rect.width,rect.height,canvas.width,canvas.height));
    if (!point) return;
    const x = point.x*640, y = point.y*canvas.height;
    const nearest = current[1].reduce((best,[u,v,w,h],i) => {
      const d = Math.hypot(x-u,y-v);
      return d < best.d && Math.abs(x-u)<w/2+9 && Math.abs(y-v)<h/2+9 ? { i,d } : best;
    }, { d:Infinity });
    if (nearest.i != null) choose(nearest.i);
  };
  video.onseeked = draw;
  video.onloadeddata = draw;
  return {
    show(row) {
      const last = current?.[1][selected];
      const [ms,players] = row;
      // A manually chosen candidate must not silently switch to another track.
      const id = pinned ? pinned.id : last?.[5];
      const linked = id != null && Math.abs(ms-(pinned?.ms ?? current[0])) <= 500;
      current = row;
      selected = linked ? players.findIndex(box => box[5] === id) : -1;
      if (pinned && selected >= 0) pinned.ms = ms;
      if (!pinned && !linked && players.length) {
        const score = box => Math.abs(box[0]-320) + (box[6] == null ? 640 : 0);
        selected = players.reduce((best,box,i) => score(box)<score(players[best]) ? i : best, 0);
      }
      select.replaceChildren();
      if (selected < 0) select.add(new Option(players.length ? "Out of view" : "No player", "-1"));
      players.forEach((_,i) => select.add(new Option("Player " + (i+1),String(i))));
      select.value = String(selected);
      select.disabled = !players.length;
      ctx.clearRect(0,0,canvas.width,canvas.height);
      calibrate.hidden = true;
      focus.draw(null,null,ms);
      video.currentTime = ms/1000;
    },
    reset() { current = null; pinned = null; selected = -1; registration = null; },
    dispose() { video.onloadeddata = video.onseeked = null; calibration?.close(); focus.dispose(); },
  };
}
