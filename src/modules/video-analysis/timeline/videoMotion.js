import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";
import { activeMediaReference, activeVideoTimeFromMatchMs, matchTimeFromActiveVideoMs } from "../services/mediaProductionService.js";
import { getLocalVideoFile } from "../services/localVideoBridgeService.js";
import { formatVideoTime as clock } from "../services/videoPlaybackService.js";
import { createPlayerPairController, createPlayerPairCache, playerPairContext } from "./timeline.player-pair.controller.js";
import { renderPlayerPairOverlay, renderPlayerPairTool } from "./timeline.player-pair.view.js";

export function videoMotionWindow(state, requested, duration, length) {
  const first = activeVideoTimeFromMatchMs(state, 0);
  const last = Math.floor(duration);
  if (![requested, first, last, length].every(Number.isFinite) || last <= first || length <= 0) return null;
  const at = Math.min(last, Math.max(first, Math.round(requested)));
  // Constrain both clocks, even on cameras with a drift correction.
  const endMs = Math.min(matchTimeFromActiveVideoMs(state, last),
    matchTimeFromActiveVideoMs(state, at) + length, matchTimeFromActiveVideoMs(state, at + length));
  const startMs = Math.max(matchTimeFromActiveVideoMs(state, first), endMs - length,
    matchTimeFromActiveVideoMs(state, activeVideoTimeFromMatchMs(state, endMs) - length));
  return endMs > startMs ? {startMs, endMs, sourceDurationMs:last} : null;
}

function readClock(text) {
  const fields = text.trim().split(":");
  if (fields.length > 3 || fields.some((v,i) => !/^\d+$/.test(v) || (i && Number(v) >= 60))) return NaN;
  return fields.reduce((seconds,v) => seconds*60 + Number(v),0)*1000;
}

const button = (action, title, glyph) =>
  `<button type="button" data-action="${action}" title="${title}" aria-label="${title}">${icon(glyph)}</button>`;
const lengths = [3, 5, 10, 15, 30];

export function openVideoMotion(root, store, getContext) {
  const doc = root.ownerDocument, win = doc.defaultView;
  const main = root.querySelector("[data-video-analysis-video]");
  const state = store.getState(), reference = activeMediaReference(state);
  const file = reference && getLocalVideoFile(reference);
  const clipId = "motion-" + state.video?.id;
  const dialog = doc.createElement("dialog");
  dialog.className = "fs-video-motion";
  dialog.setAttribute("aria-label","Body Motion & 3D");
  dialog.innerHTML = `<header><div><strong>Body Motion &amp; 3D</strong><small></small></div>
      <select aria-label="Analyzed intervals" hidden><option value="">Recent</option></select>
      ${renderPlayerPairTool()}${button("close","Close","x")}</header>
    <main><div class="fs-motion-screen"><video muted playsinline preload="auto" data-video-analysis-clip-preview></video>${renderPlayerPairOverlay()}</div>
      <aside data-fs-motion-detail hidden>
        <canvas aria-label="Selected player"></canvas><small></small>
        <button type="button" data-action="visibility" aria-pressed="true">Hide joints</button>
        <button type="button" data-action="restart">${icon("refreshCw")}Replay selection</button>
      </aside>
      <p role="alert" hidden></p></main>
    <footer>
      <div>${button("play","Play","play")}<time></time>
        <input type="range" step="1" aria-label="Analysis time"><time></time>
        <span role="group" aria-label="Quick intervals">${lengths.map(n => `<button type="button" data-seconds="${n}">${n} s</button>`).join("")}</span>
        <select aria-label="Analysis length">${lengths.map(n => `<option value="${n}">${n} s</option>`).join("")}</select>
      </div>
      <div><strong>Video</strong><input aria-label="Go to video time" type="text" maxlength="10" placeholder="0:00:00">
        ${button("prev","Previous interval","chevronLeft")}<input type="range" aria-label="Full video" step="1">
        ${button("next","Next interval","chevronRight")}<time></time></div>
    </footer>`;
  const find = selector => dialog.querySelector(selector);
  const action = key => find(`[data-action="${key}"]`);
  const video = find("video"), play = action("play"), length = find("footer select");
  const [scrub, jump, full] = dialog.querySelectorAll("footer input");
  const [time, until, total] = dialog.querySelectorAll("footer time");
  const recent = find("header select");
  const tools = [...dialog.querySelectorAll("footer :is(button,input,select),header select,header [aria-pressed],header [data-fs-replay]")];
  const setBusy = value => tools.forEach(el => { el.disabled = value; });
  const error = message => { find("p").hidden = false; find("p").textContent = message; setBusy(true); };
  find("header small").textContent = file?.name || reference?.displayName || "";
  const presets = dialog.querySelectorAll("[data-seconds]");
  for (const preset of presets) preset.onclick = () => {
    if (length.value === preset.dataset.seconds) return;
    length.value = preset.dataset.seconds;
    move(from);
  };
  action("close").onclick = () => dialog.close();
  setBusy(true);
  doc.body.append(dialog);
  dialog.showModal();
  const initial = (main?.currentTime || 0)*1000;
  main?.pause();
  dialog.onclose = () => dialog.remove();
  if (!file || reference.playbackWindow || reference.playbackProxy) {
    error("Reconnect the original video in FS Player.");
    return dialog;
  }

  let range, context, from, to, animation, activate;
  const current = () => range && playerPairContext(store.getState(),clipId,range,getContext());
  const unsubscribe = store.subscribe(() => {
    const value = current();
    if (context && (context.key !== value?.key || file !== value?.file)) dialog.close();
  });
  const intervals = new Map();
  function remember(mode) {
    const id = mode + context.key;
    intervals.delete(id);
    intervals.set(id, { mode,from,length:length.value });
    if (intervals.size>10) intervals.delete(intervals.keys().next().value);
    while (recent.options.length>1) recent.remove(1);
    for (const [key,item] of [...intervals].reverse()) {
      const label = item.mode==="body" ? "Body" : "Pair";
      recent.add(new win.Option(`${clock(item.from)} · ${label} · ${item.length}s`, key));
    }
    recent.hidden=false;
  }
  recent.onchange = () => {
    const item = intervals.get(recent.value);
    recent.value = "";
    if (!item) return;
    length.value=item.length;
    move(item.from,item.mode);
  };
  const controller = createPlayerPairController({
    dialog, clipId, getState: () => store.getState(), getRange: () => range, getContext,
    cache:createPlayerPairCache(), bodyCache:createPlayerPairCache(), onBusy:setBusy, onResult:remember,
  });
  function ready() {
    if (!activate || video.seeking || video.readyState < 2 || !dialog.open) return;
    setBusy(false);
    find(activate).click();
    activate = null;
  }
  function move(ms,mode) {
    video.pause();
    const pair = mode ? mode==="pair" : find("[data-player-pair-toggle]").getAttribute("aria-pressed") === "true";
    controller.hide();
    range = videoMotionWindow(state,ms,video.duration*1000,Number(length.value)*1000);
    context = current();
    if (!context || context.file !== file) return error("Check the original video and camera sync.");
    from = context.sourceRange.start;
    to = context.sourceRange.end;
    for (const preset of presets) preset.setAttribute("aria-pressed", String(preset.dataset.seconds === length.value));
    scrub.min = from; scrub.max = to;
    full.value = scrub.value = from;
    time.textContent = jump.value = clock(from);
    until.textContent = clock(to);
    activate = pair ? "[data-player-pair-toggle]" : "[data-body-motion-toggle]";
    setBusy(true);
    video.currentTime = from/1000;
    ready();
  }
  function paint() {
    if (!context || video.seeking) return;
    const ms = Math.min(to, Math.max(from,video.currentTime*1000));
    time.textContent = clock(ms);
    scrub.value = ms;
    if (ms >= to) {
      video.pause();
      if (video.currentTime*1000 > to + 1) video.currentTime = to/1000;
    }
  }
  function tick() {
    paint();
    if (!video.paused && dialog.open) animation = win.requestAnimationFrame(tick);
  }
  function playing(active) {
    play.innerHTML = icon(active ? "pause" : "play");
    play.title = active ? "Pause" : "Play";
    play.setAttribute("aria-label",play.title);
    win.cancelAnimationFrame(animation);
    if (active) tick();
  }
  function playSelection(restart) {
    if (restart || video.currentTime*1000 >= to-2) video.currentTime = from/1000;
    video.play().catch(e => { if (e.name !== "AbortError") error("Video playback unavailable."); });
  }
  action("restart").onclick = () => playSelection(true);
  play.onclick = () => {
    if (!video.paused) return video.pause();
    if (controller.selecting) controller.hide();
    playSelection(false);
  };
  video.onplay = () => playing(true);
  video.onpause = () => playing(false);
  video.onloadedmetadata = () => {
    full.min = activeVideoTimeFromMatchMs(state,0);
    full.max = Math.floor(video.duration*1000);
    total.textContent = clock(Number(full.max));
    move(initial);
  };
  video.onloadeddata = ready;
  video.onseeked = () => { ready(); paint(); };
  video.onerror = () => error("Original video unavailable. Reconnect the file.");
  scrub.oninput = () => { video.pause(); video.currentTime = scrub.valueAsNumber/1000; };
  length.onchange = () => move(from);
  full.oninput = () => { jump.value = clock(full.valueAsNumber); };
  full.onchange = () => move(full.valueAsNumber);
  jump.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); jump.blur(); } };
  jump.onchange = () => {
    const ms = readClock(jump.value);
    if (Number.isFinite(ms)) move(ms);
    else jump.value = clock(from);
  };
  action("prev").onclick = () => move(from-(to-from));
  action("next").onclick = () => move(to);
  const url = win.URL.createObjectURL(file);
  dialog.onclose = () => {
    unsubscribe?.();
    controller.dispose();
    win.cancelAnimationFrame(animation);
    video.pause();
    video.removeAttribute("src"); video.load();
    win.URL.revokeObjectURL(url);
    dialog.remove();
  };
  video.src = url;
  return dialog;
}
