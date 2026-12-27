import { drawBodyMotion } from "./timeline.player-pair.view.js";

// Separate decoder: reaching the end of the replay must not advance the playlist.
export function createReplayVideo(panel, source, controls) {
  const doc = panel.ownerDocument, win = doc.defaultView;
  const video = doc.createElement("video");
  const { start, end } = source.sourceRange;
  const { startMs, endMs } = source.range;
  const speed = (end - start) / (endMs - startMs);
  const url = source.file ? win.URL.createObjectURL(source.file) : source.src;
  const events = new win.AbortController();
  const listen = (event, fn) => video.addEventListener(event, fn, {signal:events.signal});
  let animation, running = false;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  if (controls.original) {
    video.setAttribute("aria-label", "Original camera");
    controls.original.append(video);
  }
  function pause() {
    running = false;
    video.pause();
    win.cancelAnimationFrame(animation);
    controls.playing(false);
  }
  function seek(ms) {
    pause();
    video.currentTime = Math.max(start, Math.min(end, start + (ms - startMs)*speed)) / 1000;
    controls.draw(ms, null);
  }
  function update() {
    if (!panel.open) return;
    if (!source.isCurrent()) return panel.close();
    if (video.seeking || video.readyState < 2) return;
    const time = video.currentTime * 1000;
    if (time >= end) {
      if (running && controls.looping?.()) return restart();
      pause();
      if (time > end + 2) return seek(endMs);
    }
    controls.draw(Math.max(startMs,Math.min(endMs,startMs+(time-start)/speed)), video);
  }
  function tick() {
    update();
    if (panel.open && !video.paused) animation = win.requestAnimationFrame(tick);
  }
  function fail() {
    pause();
    controls.error("Original video unavailable. Reconnect the file.");
  }
  function play() {
    running = true;
    video.play().catch(error => {
      if (error.name !== "AbortError" && panel.open) fail();
    });
  }
  function restart() {
    if (!source.isCurrent() || !panel.open) return pause();
    video.currentTime = start / 1000;
    controls.draw(startMs, null);
    if (video.paused) play();
  }
  listen("loadedmetadata", () => seek(source.at));
  listen("loadeddata", update);
  listen("seeked", update);
  listen("error", fail);
  listen("ended", () => {
    if (!video.ended) return;
    if (running && controls.looping?.()) restart();
    else pause();
  });
  listen("play", () => {
    controls.playing(true);
    win.cancelAnimationFrame(animation);
    tick();
  });
  video.src = url;
  return {
    seek, update, pause,
    setSpeed(value) { video.playbackRate = value; },
    toggle() {
      if (!video.paused) return pause();
      if (video.currentTime*1000 >= end-2) seek(startMs);
      play();
    },
    dispose() {
      events.abort();
      pause();
      if (video.readyState >= 1) source.onClose?.(Math.min(end, Math.max(start, video.currentTime*1000))/1000);
      video.removeAttribute("src");
      video.load();
      if(source.file)win.URL.revokeObjectURL(url);
    },
  };
}

export function drawReplayCrop(host, video, sample, zoom) {
  const canvas = host.querySelector("canvas");
  const caption = host.querySelector("small");
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = Math.min(2, host.ownerDocument.defaultView.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
    canvas.width = Math.round(w*ratio);
    canvas.height = Math.round(h*ratio);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,w,h);
  const point = sample?.point;
  caption.textContent = !video ? "Seeking..." : !point ? "Player out of view"
    : sample.caption ? sample.caption
    : sample.hiddenJoints ? "Original video" : sample.joints ? "Body Motion · 2D" : "No reliable joints here";
  if (!point || !video || !w || !h) return;
  const vw = video.videoWidth, vh = video.videoHeight;
  const scale = zoom ? Math.max(w/vw,h/vh,zoom*Math.min(.78*w/(point.width*vw),.8*h/(point.height*vh)))
    : Math.min(.6*w/(point.width*vw),.58*h/(point.height*vh));
  const offset = (center, size, videoSize) => {
    const start = size/2 - center*videoSize*scale;
    return zoom ? Math.min(0,Math.max(size-videoSize*scale,start)) : start;
  };
  const left = offset(point.x,w,vw), top = offset(point.y,h,vh);
  ctx.drawImage(video,left,top,vw*scale,vh*scale);
  if (sample.joints) drawBodyMotion(ctx, sample.joints, x => left+x*vw*scale, y => top+y*vh*scale);
}
