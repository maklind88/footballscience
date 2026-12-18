import { createClipReviewSources } from "../timeline/timeline.clip-source.js";
import { clipStartMs, clipEndMs } from "../services/clipLibraryService.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";

export function bindClipComparison(root, state, getState, getContext) {
  const panel = root.querySelector(".video-analysis-clip-comparison");
  if (!panel) return;
  const doc = panel.ownerDocument;
  const win = doc.defaultView;
  const sources = createClipReviewSources(win, getState, getContext);
  const byId = new Map(state.clips.map(c => [String(c.id), c]));
  const tracks = [...panel.querySelectorAll("[data-compare-clip]")].map(row => {
    const clip = byId.get(row.dataset.compareClip);
    return {
      row, clip, video: row.querySelector("video"), field: row.querySelector("input[type=number]"),
      start: clipStartMs(clip), end: clipEndMs(clip), ready: false,
    };
  });
  const controls = panel.querySelector(".fs-compare-controls");
  const play = controls.querySelector("[data-compare-play]");
  const replay = controls.querySelector("[data-compare-replay]");
  const clock = controls.querySelector("[data-compare-clock]");
  const speed = controls.querySelector("select");
  const output = controls.querySelector("output");
  const alert = panel.querySelector("[role=alert]");
  let disposed = false;
  const current = () => !disposed && panel.isConnected;
  let frame = 0, elapsed = 0, playing = false, generation = 0;
  const length = t => t.end - t.start;
  const longest = () => tracks.reduce((a,b) => length(a) >= length(b) ? a : b);
  const usable = () => tracks.every(t => t.ready && t.field.value !== "" && t.field.validity.valid);

  function paint() {
    clock.max = length(longest());
    clock.value = elapsed;
    output.textContent = formatVideoTime(elapsed) + " / " + formatVideoTime(Number(clock.max));
    play.disabled = replay.disabled = clock.disabled = !usable();
  }

  function pause() {
    generation++;
    win.cancelAnimationFrame(frame);
    for (const t of tracks) t.video.pause();
    playing = false;
    play.innerHTML = icon("play");
    play.title = "Play together";
    play.setAttribute("aria-label", play.title);
  }

  function position(t) {
    const ms = Math.min(t.start + elapsed, t.end - 1);
    if (t.ready && Math.abs(t.video.currentTime * 1000 - ms) > .5) t.video.currentTime = ms / 1000;
  }

  function seek(ms) {
    pause();
    elapsed = Math.min(ms, length(longest()));
    tracks.forEach(position);
    paint();
  }

  // The longest clip is the clock, including when decoding stalls. Never
  // stretch the shorter clips to fit or seek beyond their marked range.
  function tick() {
    if (!playing || !current()) return pause();
    const master = longest();
    elapsed = Math.max(0, Math.round(master.video.currentTime * 1000) - master.start);
    if (master.video.ended || elapsed >= length(master)) return seek(length(master));
    for (const t of tracks) {
      if (t === master) continue;
      if (elapsed >= length(t)) {
        if (!t.video.paused) { t.video.pause(); position(t); }
      } else if (!t.video.seeking && Math.abs(t.video.currentTime * 1000 - t.start - elapsed) > 75) position(t);
    }
    paint();
    frame = win.requestAnimationFrame(tick);
  }

  async function start() {
    if (!usable()) return;
    if (elapsed >= length(longest())) seek(0);
    const token = ++generation;
    playing = true;
    alert.textContent = "";
    play.innerHTML = icon("pause");
    play.title = "Pause together";
    play.setAttribute("aria-label", play.title);
    try {
      await Promise.all(tracks.filter(t => elapsed < length(t)).map(t => t.video.play()));
      if (generation === token) tick();
    } catch {
      if (generation !== token) return;
      seek(elapsed);
      alert.textContent = "Playback interrupted. Check the connected recordings and try again.";
    }
  }

  function bindSource(t) {
    const { video, field, clip, row } = t;
    const status = row.querySelector("[role=status]");
    const pick = row.querySelector("[data-compare-connect]");
    const input = row.querySelector("[type=file]");
    const from = clipStartMs(clip);
    field.max = (t.end - from - 1) / 1000;
    field.oninput = () => {
      t.start = from + (field.value && field.validity.valid ? Math.round(field.valueAsNumber * 1000) : 0);
      seek(0);
    };
    const unavailable = (reason, retry = false) => {
      if (!current()) return;
      t.ready = false;
      pause();
      video.hidden = true;
      status.parentElement.hidden = false;
      status.textContent = reason;
      pick.hidden = !retry;
      paint();
    };
    video.onloadedmetadata = () => {
      if (!current()) return;
      if (!Number.isFinite(video.duration) || video.duration * 1000 + 1 < t.end) {
        unavailable("Clip is outside the recording.");
        return;
      }
      t.ready = true;
      video.muted = true;
      video.playbackRate = Number(speed.value);
      position(t);
      paint();
    };
    video.onloadeddata = () => {
      if (!t.ready) return;
      video.hidden = false;
      status.parentElement.hidden = true;
    };
    video.onerror = () => unavailable("Video could not be decoded.");
    video.ontimeupdate = () => {
      if (t.ready && video.currentTime * 1000 >= t.end) {
        video.pause();
        if (longest() === t && playing) seek(length(t));
        else if (t.end < video.duration * 1000) video.currentTime = (t.end - 1) / 1000;
      }
    };
    t.attach = () => {
      if (!current() || video.hasAttribute("src")) return;
      const src = sources.playbackState(getState(), clip, true).videoRef?.objectUrl;
      if (!src) return unavailable("Original video not connected", sources.canConnect(clip));
      video.src = src;
    };
    async function connect(operation) {
      pick.disabled = true;
      try {
        await operation();
        if (current()) tracks.forEach(other => other.attach());
      } catch (error) {
        unavailable(error.message || "Could not connect file.", true);
      } finally { pick.disabled = false; }
    }
    pick.onclick = () => connect(() => sources.pick(clip, current, input));
    input.onchange = () => input.files[0] && connect(() => sources.connect(input.files[0], clip, current));
  }

  tracks.forEach(bindSource);
  const pending = new Map();
  for (const t of tracks) {
    const id = t.clip.videoId;
    if (!pending.has(id)) pending.set(id, sources.restore(t.clip, current).catch(() => {}));
    pending.get(id).then(t.attach);
  }
  play.onclick = () => playing ? pause() : start();
  replay.onclick = () => { seek(0); start(); };
  speed.onchange = () => { for (const t of tracks) t.video.playbackRate = Number(speed.value); };
  clock.oninput = () => seek(clock.valueAsNumber);
  controls.querySelector("[data-compare-reset]").onclick = () => {
    for (const t of tracks) { t.field.value = "0"; t.start = clipStartMs(t.clip); }
    seek(0);
  };
  const onVisibility = () => { if (doc.hidden) pause(); };
  doc.addEventListener("visibilitychange", onVisibility);
  paint();
  return () => {
    disposed = true;
    doc.removeEventListener("visibilitychange", onVisibility);
    pause();
    for (const { video } of tracks) {
      video.onerror = video.onloadedmetadata = video.onloadeddata = video.ontimeupdate = null;
      video.removeAttribute("src");
      video.load();
    }
    sources.dispose();
  };
}
