import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";

const views = { Tactical:[0,.78], "Behind goal":[-Math.PI/2,.46], Overhead:[0,Math.PI/2-.001] };
const button = (key,label,glyph) => `<button type="button" data-action="${key}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;

function demonstration(ms) {
  const t = ms/1000;
  const positions = [[-7,4],[3,-6],[-24,-16],[12,13],[-31,11],[31,-17],[-2,-20],[21,0],[13,21],[-6,15],[-46,0],[46,0]];
  return { length:105, width:68, positions:positions.map(([x,z], i) =>
    [x+(i<10?8:1)*Math.sin(t*.52+i*.24),z+4*Math.sin(i+t*.73)]) };
}

export function openPitchReplay(doc, source) {
  const win = doc.defaultView;
  const panel = doc.createElement("dialog");
  const demo = !source.hasTracks;
  const portrait = win.innerWidth < win.innerHeight;
  const initial = portrait ? "Overhead" : "Tactical";
  const {startMs,endMs} = demo ? {startMs:0,endMs:12000} : source.range;
  panel.className = "fs-pitch-replay";
  panel.setAttribute("aria-label","3D replay");
  panel.innerHTML = `<header><div><strong>3D replay</strong><small>${demo ? "Demo · Illustrative positions, not this clip" : "Two-player tracking"}</small></div>
    <div role="group" aria-label="Camera perspective">${Object.keys(views).map(name =>
      `<button type="button" data-view="${name}" aria-pressed="${name === initial}">${name}</button>`).join("")}</div>
    ${button("close","Close 3D replay","x")}</header>
    <main><output hidden></output><p role="status">Loading 3D...</p></main>
    <footer><div>${button("play","Play","play")}<input type="range" aria-label="Replay time" min="${startMs}" max="${endMs}" step="10" value="${demo ? 0 : source.at}"><time></time></div>
    <div>${button("out","Zoom out","minus")}${button("in","Zoom in","plus")}${button("reset","Reset view","refreshCw")}
      <input type="range" aria-label="Rotate pitch" min="-180" max="180" value="0">
      <label><input type="checkbox" checked>Runs</label>
      <label><input type="checkbox">Distance</label>
    </div></footer>`;
  doc.body.append(panel);
  panel.showModal();
  const host = panel.querySelector("main");
  const [time, rotate, runs, distance] = panel.querySelectorAll("input");
  const status = host.querySelector("p"), label = host.querySelector("output");
  const play = panel.querySelector('[data-action="play"]');
  let angle = portrait ? Math.PI/2 : 0, elevation = views[initial][1], zoom = 1, animation, epoch, scene, profile, createScene, dimensions;
  rotate.value = angle*180/Math.PI;
  const frame = ms => demo ? demonstration(ms) : source.frame(ms,profile);
  function draw() {
    if (!createScene || !panel.open) return;
    const ms = time.valueAsNumber;
    const data = frame(ms);
    const size = data ? [data.length,data.width] : dimensions || [105,68];
    if (!scene || size.some((v,i) => v !== dimensions[i])) {
      scene?.dispose();
      dimensions = size;
      scene = createScene(host,...size);
    }
    panel.querySelector("time").textContent = formatVideoTime(ms-startMs);
    status.hidden = !!data;
    if (!data) status.textContent = "No reliable calibrated positions here";
    const history = [];
    if (runs.checked && data) {
      for (let t=ms; t>=Math.max(startMs, ms-2000); t-=100) {
        const sample = frame(t);
        if (!sample || data.estimated !== sample.estimated || sample.width !== data.width || sample.length !== data.length) break;
        history.push(sample.positions);
      }
    }
    const mid = scene.draw(data?.positions || [], history, {angle,elevation,zoom,distance:distance.checked});
    label.hidden = !data || !distance.checked || !mid;
    if (!label.hidden) {
      const [[x,z],[u,v]] = data.positions;
      label.textContent = (demo ? "Demo " : data.estimated ? "Est. " : "") + Math.hypot(x-u,z-v).toFixed(1) + " m";
      label.style.left = Math.min(host.clientWidth-60,Math.max(60,mid.x))+"px";
      label.style.top = Math.min(host.clientHeight-22,Math.max(25,mid.y-15))+"px";
    }
    if (!demo) panel.querySelector("small").textContent = data?.estimated ? "Estimated positions" : "Two-player tracking";
  }
  function playback(value) {
    win.cancelAnimationFrame(animation);
    animation = null;
    play.innerHTML = icon(value ? "pause" : "play");
    play.title = value ? "Pause" : "Play";
    play.setAttribute("aria-label",play.title);
    if (!value) return;
    if (time.valueAsNumber >= endMs-10) time.value = startMs;
    epoch = win.performance.now()-time.valueAsNumber;
    function tick(now) {
      time.value = now-epoch;
      draw();
      if (now-epoch >= endMs) playback(false);
      else animation = win.requestAnimationFrame(tick);
    }
    animation = win.requestAnimationFrame(tick);
  }
  panel.onclick = event => {
    const btn = event.target.closest("button");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "close") return panel.close();
    if (action === "play") return playback(!animation);
    if (action === "in" || action === "out") zoom = Math.max(.65,Math.min(4,zoom*(action === "in" ? 1.25 : .8)));
    const view = action === "reset" ? initial : btn.dataset.view;
    if (view) {
      [angle,elevation] = views[view];
      if (portrait && view === "Overhead") angle = Math.PI/2;
      rotate.value = angle*180/Math.PI;
      zoom = 1;
      for (const option of panel.querySelectorAll("[data-view]")) option.setAttribute("aria-pressed",String(option.dataset.view === view));
    }
    draw();
  };
  panel.oninput = event => {
    if (event.target === time) playback(false);
    if (event.target === rotate) angle = rotate.valueAsNumber*Math.PI/180;
    draw();
  };
  const observer = new win.ResizeObserver(draw);
  observer.observe(host);
  panel.onclose = () => { playback(false); observer.disconnect(); scene?.dispose(); panel.remove(); };
  Promise.all([import("./pitchScene.js"), Promise.resolve(source.profile).catch(() => null)]).then(([module, calibration]) => {
    if (!panel.open) return;
    profile = calibration;
    createScene = module.createPitchScene;
    draw();
  }).catch(() => {
    createScene = null;
    status.hidden = false;
    status.textContent = "3D unavailable. Check WebGL or reload the page.";
    for (const el of panel.querySelectorAll("footer input,footer button,[data-view]")) el.disabled = true;
  });
  return panel;
}
