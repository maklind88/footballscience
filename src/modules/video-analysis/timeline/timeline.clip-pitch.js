import { createPlayerFocus } from "../components/PlayerFocus.js";
import { clipDrawingColors, drawingColor } from "./timeline.clip-drawing.model.js";
import { openMotionCalibration } from "./motionCalibrationDialog.js";
import { projectedScene } from "./timeline.vision-scene.js";
export { projectPlayers } from "./timeline.vision-scene.js";

function framingFor(players, ball, size) {
  const group = ball ? [...players,ball] : players;
  if (!group.length) return { center:[0,0], halfX:size.length/2+3, halfZ:size.width/2+3 };
  const bounds = key => {
    const values = group.map(point => point[key]);
    const min = Math.min(...values), max = Math.max(...values);
    return [(min+max)/2, Math.max(9,(max-min)/2+5)];
  };
  const [x,halfX] = bounds("x"), [z,halfZ] = bounds("y");
  return { center:[x,z], halfX, halfZ };
}

const letter = index => String.fromCharCode(65+index);
const tint = item => clipDrawingColors[drawingColor(item.color)];

export function pitchSeparation(players, pair) {
  const [a,b] = pair.map(id=>players.find(p=>p.id===id));
  if (!a || !b || a===b) return null;
  const metres = Math.hypot(a.x-b.x,a.y-b.y);
  if (!Number.isFinite(metres) || metres<.05) return null;
  return {a,b,metres};
}

function measurement({a,b,metres},rect) {
  const x = p=>p.groundPoint.x*rect.width, y = p=>p.groundPoint.y*rect.height;
  const cx = (x(a)+x(b))/2, cy = (y(a)+y(b))/2;
  const labelX = Math.max(42,Math.min(rect.width-42,cx));
  const labelY = cy+42<rect.height ? cy+27 : cy-27;
  return `<g stroke="#fff" stroke-width="2" pointer-events="none">
    <path d="M${x(a)} ${y(a)}L${x(b)} ${y(b)}M${cx} ${cy}L${labelX} ${labelY}"/>
    <circle cx="${x(a)}" cy="${y(a)}" r="3" fill="${tint(a)}"/>
    <circle cx="${x(b)}" cy="${y(b)}" r="3" fill="${tint(b)}"/>
    <g stroke="none" transform="translate(${labelX} ${labelY})">
      <rect x="-40" y="-13" width="80" height="26" rx="5" fill="#11262b"/>
      <text data-pitch-metres y="5" text-anchor="middle" fill="#fff" font-size="14" font-weight="700">≈ ${metres.toFixed(1)} m</text>
    </g></g>`;
}

function fieldMarkup(size, players, distance,ball) {
  const {length,width,training} = size;
  const scale = Math.min(204/length,130/width);
  const w = length*scale, h = width*scale, mid = h/2;
  const markings = training ? "" : `<path d="M0 ${-mid}V${mid}"/><circle r="${9.15*scale}"/>
    ${[-1,1].map(side=>`<g transform="translate(${side*w/2} 0) scale(${-side} 1)">
      <rect y="${-20.16*scale}" width="${16.5*scale}" height="${40.32*scale}"/>
      <rect y="${-9.16*scale}" width="${5.5*scale}" height="${18.32*scale}"/></g>`).join("")}`;
  const dots = players.map((point,i)=>{
    const x = point.x*scale, y = point.y*scale;
    const offset = (i%2===1 ? 1 : -1)*11;
    const labelY = Math.max(-mid+9,Math.min(mid-1,y+offset+3));
    return `<circle data-position="${letter(point.id)}" cx="${x}" cy="${y}" r="3.5" fill="${tint(point)}" stroke="#113c32"/>
      <text x="${x}" y="${labelY}" text-anchor="middle" fill="#fff" font-size="10" font-weight="700">${letter(point.id)}</text>`;
  }).join("");
  const line = distance ? `<path stroke="white" d="M${distance.a.x*scale} ${distance.a.y*scale}L${distance.b.x*scale} ${distance.b.y*scale}"/>` : "";
  const spot=ball ? `<circle data-ball-position cx="${ball.x*scale}" cy="${ball.y*scale}" r="2.8" fill="white" stroke="#11262b"/>` : "";
  return `<g fill="none" stroke="#add5c9" stroke-width=".95"><rect x="${-w/2}" y="${-mid}" width="${w}" height="${h}"/>${markings}</g>${line}${dots}${spot}`;
}

function badges(entries, rect) {
  const placed=[];
  return entries.map(entry=>{
    const {cx,cy,ry} = entry.geometry;
    const x = Math.max(10,Math.min(rect.width-10,cx*rect.width/100));
    let y = Math.max(11,(cy-ry)*rect.height/100-11);
    while (placed.some(p=>Math.hypot(p.x-x,p.y-y)<20) && y>=31) y-=20;
    placed.push({x,y});
    return `<g stroke="none" transform="translate(${x} ${y})"><circle r="9" fill="${tint(entry)}"/>
      <text y="4" text-anchor="middle" fill="#122225" font-size="12" font-weight="700">${letter(entry.id)}</text></g>`;
  }).join("");
}

export function createClipPitch({dialog, video, getSourceId, refresh, signal}) {
  const panel = dialog.querySelector("[data-track-pitch]");
  if (!panel) return null;
  const map = dialog.querySelector("[data-track-map]");
  const ruler = dialog.querySelector("[data-track-distance]");
  const pairs = panel.querySelector("[data-pitch-pair]");
  const field = panel.querySelector("[data-track-field]");
  const focus = createPlayerFocus(panel,refresh);
  const reset = panel.querySelector("[data-pitch-reset]");
  let registration, calibration, shown = false, dimensions;
  let sourceId, sourceUrl;
  let measuring = false, count = 0;
  let project=projectedScene(), pairKey;
  function close() {
    shown = false;
    if (dimensions?.automatic) registration=null;
    measuring = false;
    ruler.setAttribute("aria-pressed","false");
    focus.hide();
    map.setAttribute("aria-pressed","false");
  }
  function clear() {
    calibration?.close();
    registration = null;
    close();
  }
  function calibrate(withDistance) {
    if (video.seeking || video.readyState<2 || !getSourceId()) return;
    video.pause();
    const key = getSourceId(), url = video.currentSrc, time = video.currentTime;
    calibration = openMotionCalibration(video, (locate,size) => {
      if (signal.aborted || key!==getSourceId() || video.currentSrc!==url || video.currentTime!==time) return;
      sourceId = key;
      sourceUrl = url;
      dimensions = size;
      registration = locate;
      project=projectedScene();
      measuring = withDistance;
      shown = true;
      refresh();
    }, {centreCircle:true,automatic:!registration});
  }
  map.addEventListener("click", () => {
    if (shown) close();
    else if (!registration) return calibrate(false);
    else shown = true;
    refresh();
  },{signal});
  panel.querySelector("[data-pitch-close]").addEventListener("click",()=>{ close(); refresh(); },{signal});
  for (const selector of ["[data-body-motion-toggle]","[data-player-pair-toggle]"]) {
    dialog.querySelector(selector)?.addEventListener("click",close,{signal});
  }
  ruler.addEventListener("click",()=>{
    if (!registration) return calibrate(true);
    measuring = !measuring;
    shown = true;
    refresh();
  },{signal});
  pairs.addEventListener("change",refresh,{signal});
  reset.addEventListener("click",()=>calibrate(measuring),{signal});
  video.addEventListener("seeking",()=>{registration?.reset();project=projectedScene();},{signal});
  video.addEventListener("emptied",clear,{signal});
  signal.addEventListener("abort",clear,{once:true});
  signal.addEventListener("abort",focus.dispose,{once:true});
  return {
    replaySettings() {
      return {
        pair:pairs.value ? pairs.value.split(":").map(Number) : [0,1],
        registration:sourceId===getSourceId() && sourceUrl===video.currentSrc ? registration : null,
      };
    },
    showOptions(editing,tracks,ball) {
      const key=tracks.map(p=>[p.atMs,p.points.at(-1)[0]].join(":")).join(",");
      if (pairKey!==key) {
        project=projectedScene();
        pairKey=key;
        count = tracks.length;
        if (count<2) measuring = false;
        pairs.replaceChildren();
        for (let a=0;a<count;a++) for (let b=a+1;b<count;b++) {
          const option = video.ownerDocument.createElement("option");
          option.value = a+":"+b;
          option.textContent = letter(a)+" to "+letter(b);
          option.disabled = Math.max(tracks[a].atMs,tracks[b].atMs) >=
            Math.min(...[a,b].map(i=>tracks[i].atMs+tracks[i].points.at(-1)[0]));
          pairs.append(option);
        }
      }
      if(!count && !ball)close();
      ruler.disabled = !editing || !pairs.value;
      ruler.title = pairs.value ? "Estimate distance between two tracked players" : "Track two players at the same time first";
      map.disabled = !editing || (!count && !ball);
      map.title = count || ball ? "Show tracks on the pitch" : "Track a player or ball first";
    },
    render(entries, rect, hidden=[], ballTrack, ms) {
      if (registration && (sourceId!==getSourceId() || sourceUrl!==video.currentSrc)) clear();
      if (!shown) return "";
      panel.hidden = false;
      map.setAttribute("aria-pressed","true");
      ruler.setAttribute("aria-pressed",String(measuring));
      pairs.hidden = !measuring || count<3;
      reset.disabled = video.seeking || video.readyState<2;
      const plane = rect && (entries.length || ballTrack) ? registration(video) : null;
      const {players,ball,owner}=project(ms,entries,hidden,ballTrack,plane);
      const distance = measuring && pairs.value ? pitchSeparation(players,pairs.value.split(":").map(Number)) : null;
      const framing = framingFor(players,ball,dimensions);
      const [x,z] = framing.center;
      const scale = Math.min(204/dimensions.length,130/dimensions.width);
      const w = framing.halfX*scale/focus.zoom, h = framing.halfZ*scale/focus.zoom;
      field.setAttribute("viewBox", [x*scale-w,z*scale-h,2*w,2*h].join(" "));
      field.innerHTML = fieldMarkup(dimensions,players,distance,ball);
      const warning = hidden.length ? hidden.map(letter).join(", ")+" · Occluded" :
        !entries.length && !ball ? "No active tracks" : !plane ? "Landmarks lost" :
        players.length<entries.length ? "Outside calibrated area" : measuring && !distance ? "Pair unavailable" : "";
      const control=owner==null ? "" : "Likely control: "+letter(owner);
      const positions = Array(count).fill(null);
      for (const p of players) positions[p.id] = [p.x,p.y];
      focus.draw(video, { ...dimensions, framing, positions, distance,
        pair:distance ? [distance.a.id,distance.b.id] : [0,1], ball:ball && [ball.x,ball.y],
        message:warning || control || (dimensions.automatic ? plane?.landmark || "Centre circle" : "Estimated") }, ms);
      return rect ? badges(entries,rect)+(distance ? measurement(distance,rect) : "") : "";
    },
  };
}
