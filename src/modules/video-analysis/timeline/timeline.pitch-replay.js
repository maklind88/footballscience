import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { createReplayVideo, drawReplayCrop } from "./replaySourceVideo.js";
import { pairDistanceLabel } from "../services/playerPairCalibrationService.js";
import { openMotionCalibration } from "./motionCalibrationDialog.js";
import { registerMotionPlane } from "../services/motionCalibration.js";
import { localFrames } from "../services/fsVisionEngine.js";

const views = { Tactical:[0,.78], "Behind goal":[-Math.PI/2,.46], Reverse:[Math.PI,.78], Overhead:[0,Math.PI/2-.001] };
const button = (key,label,glyph) => `<button type="button" data-action="${key}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;

export function openPitchReplay(doc, source) {
  if (!(source?.file || (source?.vision && localFrames(source.src))) || !source.isCurrent()) return null;
  const win = doc.defaultView;
  const panel = doc.createElement("dialog");
  const portrait = win.innerWidth < win.innerHeight;
  const initial = portrait ? "Overhead" : "Tactical";
  const {startMs,endMs} = source.range;
  panel.className = "fs-pitch-replay";
  panel.setAttribute("aria-label","3D replay");
  const caption=source.vision ? "FS Vision" : source.single ? "Body Motion" : "Two-player tracking";
  panel.innerHTML = `<header><div><strong>3D replay</strong><small>${caption}</small></div>
    <div role="group" aria-label="Camera perspective">${Object.keys(views).map(name =>
      `<button type="button" data-view="${name}" aria-pressed="${name === initial}">${name}</button>`).join("")}</div>
    <button type="button" data-action="calibrate" disabled>Calibrate pitch</button>
    ${button("close","Close 3D replay","x")}</header>
    <div class="fs-replay-stage">
      <main><output hidden></output><p role="status">Loading 3D...</p></main>
      <aside ${source.single ? "" : "hidden"}>
        ${source.single ? '<div data-player-view><canvas aria-label="Selected player on original video"></canvas><small>Body Motion · 2D</small></div>' : ""}
        <div data-camera-view hidden></div>
      </aside>
    </div>
    <footer><div>${button("play","Play","play")}<input type="range" aria-label="Replay time" min="${startMs}" max="${endMs}" step="1" value="${source.at}"><time></time>
      <select aria-label="Playback speed" disabled>${[.25,.5,1,1.5,2].map(n => `<option value="${n}" ${n===1?"selected":""}>${n}x</option>`).join("")}</select>
      <button type="button" data-action="original" aria-pressed="false" disabled>Original</button>
    </div>
    <div>${button("out","Zoom out","minus")}${button("in","Zoom in","plus")}${button("reset","Reset view","refreshCw")}
      <input type="range" aria-label="Rotate pitch" min="-180" max="180" value="0">
      <label><input type="checkbox" checked>Runs</label>
      ${source.single ? "" : '<label><input type="checkbox">Distance</label>'}
      <label><input type="checkbox" data-loop>Loop</label>
    </div></footer>`;
  doc.body.append(panel);
  panel.showModal();
  const host = panel.querySelector("main");
  const crop = panel.querySelector("[data-player-view]");
  const original = panel.querySelector("[data-camera-view]");
  const cameraButton = panel.querySelector("[data-action=original]");
  const speed = panel.querySelector("select");
  const [time, rotate, runs, distance] = panel.querySelectorAll("input:not([data-loop])");
  const loop = panel.querySelector("[data-loop]");
  const status = host.querySelector("p"), label = host.querySelector("output");
  const play = panel.querySelector('[data-action="play"]');
  let angle = portrait ? Math.PI/2 : 0, elevation = views[initial][1], zoom = 1, scene, profile, createScene, dimensions;
  rotate.value = angle*180/Math.PI;
  const calibrate = panel.querySelector('[data-action="calibrate"]');
  let registration, currentVideo, calibrationDialog, attemptedAt;
  let checkingProfile = true;
  const observed = [];
  const frame = (ms,plane) => source.frame(ms,profile,plane);
  play.disabled = time.disabled = true;
  function draw(ms, video) {
    if (!createScene || !panel.open) return;
    time.value = ms;
    panel.querySelector("time").textContent = formatVideoTime(ms-startMs);
    currentVideo = video;
    calibrate.disabled = !video || checkingProfile;
    if(source.vision && video && !registration && (attemptedAt==null || Math.abs(ms-attemptedAt)>950)){
      attemptedAt=ms;
      try{
        registration=source.registration?.forReplay(video) ||
          registerMotionPlane(video,null,{length:105,width:68,training:false,circle:true});
      }catch(error){if(error.name!=="SecurityError")throw error;}
    }
    const plane = video && registration?.(video);
    const data = video && frame(ms,plane);
    if (crop && !crop.hidden) drawReplayCrop(crop,video,data);
    const ready = !!data?.positions;
    status.hidden = ready;
    label.hidden = true;
    if (!ready) {
      observed.length = 0;
      panel.querySelector("small").textContent = caption;
      status.textContent = !video ? "Seeking..." : data?.point ? "Pitch calibration unavailable here" : "No reliable calibrated positions here";
      if (video && checkingProfile) status.textContent = "Checking pitch calibration...";
      if (video && registration) status.textContent = !plane ? "Landmarks lost · Recalibrate" : "No reliable position inside the calibrated area";
      if(video && source.vision && !registration)status.textContent="Pitch calibration required";
      scene?.draw([],[],{angle,elevation,zoom,distance:false});
      return;
    }
    const size = [data.length,data.width,!!data.training];
    if (!scene || size.some((v,i) => v !== dimensions[i])) {
      scene?.dispose();
      dimensions = size;
      scene = createScene(host,...size);
    }
    const history = [];
    if (data.assisted) {
      // Never project a historical player with the current camera transform.
      if (observed.length && (observed[0].ms>ms || ms-observed[0].ms>180)) observed.length=0;
      if (!observed.length || ms-observed[0].ms>=80) observed.unshift({ms,positions:data.positions});
      while (observed.at(-1)?.ms < ms-2000) observed.pop();
      if (runs.checked) history.push(...observed.map(item=>item.positions));
    } else if (runs.checked) {
      for (let t=ms; t>=Math.max(startMs, ms-2000); t-=100) {
        const sample = frame(t);
        if (!sample?.positions || data.estimated !== sample.estimated || sample.width !== data.width || sample.length !== data.length) break;
        history.push(sample.positions);
      }
    }
    const pair=data.pair || [0,1];
    const mid = scene.draw(data.positions, history, {
      angle,elevation,zoom,distance:distance?.checked,pair,ball:data.ball,identities:source.vision,
    });
    label.hidden = !distance?.checked || !mid;
    if (!label.hidden) {
      const [[x,z],[u,v]] = pair.map(id=>data.positions[id]);
      const metres=Math.hypot(x-u,z-v);
      label.textContent = source.vision ? `≈ ${metres.toFixed(1)} m` : pairDistanceLabel(metres,data.estimated);
      label.style.left = Math.min(host.clientWidth-60,Math.max(60,mid.x))+"px";
      label.style.top = Math.min(host.clientHeight-22,Math.max(25,mid.y))+"px";
    }
    panel.querySelector("small").textContent = data.owner!=null ? "Likely control: "+String.fromCharCode(65+data.owner)
      : data.estimated ? "Estimated pitch position" : "Calibrated pitch position";
  }
  function playing(value) {
    play.innerHTML = icon(value ? "pause" : "play");
    play.title = value ? "Pause" : "Play";
    play.setAttribute("aria-label",play.title);
  }
  function error(message) {
    createScene = null;
    status.hidden = false;
    status.textContent = message;
    for (const el of panel.querySelectorAll("footer input,footer button,footer select,[data-view]")) el.disabled = true;
  }
  let player;
  speed.onchange = () => player?.setSpeed(Number(speed.value));
  panel.onclick = event => {
    const btn = event.target.closest("button");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "close") return panel.close();
    if (action === "original") {
      original.hidden = !original.hidden;
      cameraButton.setAttribute("aria-pressed", String(!original.hidden));
      if (crop) crop.hidden = !original.hidden;
      else original.parentElement.hidden = original.hidden;
      player?.update();
      return;
    }
    if (action === "calibrate" && currentVideo && !currentVideo.seeking && source.isCurrent()) {
      player.pause();
      calibrationDialog = openMotionCalibration(currentVideo, locate => {
        observed.length=0;
        registration=locate;
        player.update();
      }, {automatic:!registration});
      return;
    }
    if (action === "play") return player?.toggle();
    if (action === "in" || action === "out") zoom = Math.max(.65,Math.min(4,zoom*(action === "in" ? 1.25 : .8)));
    const view = action === "reset" ? initial : btn.dataset.view;
    if (view) {
      [angle,elevation] = views[view];
      if (portrait && view === "Overhead") angle = Math.PI/2;
      rotate.value = angle*180/Math.PI;
      zoom = 1;
      for (const option of panel.querySelectorAll("[data-view]")) option.setAttribute("aria-pressed",String(option.dataset.view === view));
    }
    player?.update();
  };
  panel.oninput = event => {
    if (event.target === time) return player?.seek(time.valueAsNumber);
    if (event.target === rotate) angle = rotate.valueAsNumber*Math.PI/180;
    player?.update();
  };
  const observer = new win.ResizeObserver(() => player?.update());
  observer.observe(host);
  panel.onclose = () => { calibrationDialog?.close(); player?.dispose(); observer.disconnect(); scene?.dispose(); panel.remove(); };
  // A full-file fingerprint can take longer than loading the selected video.
  Promise.resolve(source.profile).catch(() => null).then(calibration => {
    if (!panel.open || !source.isCurrent()) return;
    checkingProfile = false;
    profile = calibration;
    player?.update();
  });
  import("./pitchScene.js").then(module => {
    if (!panel.open) return;
    createScene = module.createPitchScene;
    player = createReplayVideo(panel, source, {
      original,
      looping: () => loop.checked,
      draw(ms,video) {
        if (!createScene) return;
        if (video) cameraButton.disabled = speed.disabled = play.disabled = time.disabled = false;
        try { draw(ms,video); }
        catch { error("3D unavailable. Check WebGL or reload the page."); }
      }, playing, error,
    });
  }).catch(() => error("3D unavailable. Check WebGL or reload the page."));
  return panel;
}
