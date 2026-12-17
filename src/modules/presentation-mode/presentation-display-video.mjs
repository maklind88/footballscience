// The current slide determines video order. Only the coach owns controls and sound.
// No URLs, file names, meeting data or DOM objects belong in playback updates.
const mediaEvents = ["loadedmetadata", "play", "playing", "pause", "waiting", "ended",
  "seeking", "seeked", "ratechange", "timeupdate", "emptied", "error"];

export function bindDisplayVideo(slide, send) {
  const videos = Array.from(slide.querySelectorAll("video"));
  const listeners = new AbortController();
  function refresh() {
    if (listeners.signal.aborted || !videos.length) return;
    send({
      at: Date.now(),
      videos: videos.map(video => ({
        time: video.currentTime,
        rate: video.playbackRate,
        playing: !video.paused && !video.seeking && !video.ended && !video.error && video.readyState >= 3,
      })),
    });
  }
  for (const video of videos) {
    for (const event of mediaEvents) video.addEventListener(event, refresh, { signal: listeners.signal });
  }
  refresh();
  return { refresh, stop() { listeners.abort(); } };
}

function follow(video, state, at) {
  if (!state || !Number.isFinite(state.time) || state.time < 0 || !Number.isFinite(state.rate)
      || state.rate <= 0 || typeof state.playing !== "boolean") return;
  if (!state.playing && !video.paused) video.pause();
  if (video.readyState < 1 || video.error) return; // loadedmetadata applies the latest state.

  // A reconnect may start well into a clip. Keep small clock differences from
  // triggering repeated seeks while playing, but land precisely on a pause.
  const elapsed = state.playing ? Math.max(0, Date.now() - at) / 1000 : 0;
  const time = Math.min(state.time + elapsed * state.rate, video.duration);
  if (Number.isFinite(time) && Math.abs(video.currentTime - time) > (state.playing && !video.paused ? .12 : .002)) {
    video.currentTime = time;
  }
  if (video.playbackRate !== state.rate) {
    try { video.playbackRate = state.rate; } catch { /* Unsupported rate. Keep correcting against the coach. */ }
  }
  // A new pause, navigation or browser autoplay policy can interrupt play().
  // Further coach events will retry while playback is still requested.
  if (state.playing && video.paused) video.play().catch(() => {});
}

export function bindAudienceVideo(slide) {
  const videos = Array.from(slide.querySelectorAll("video"));
  const listeners = new AbortController();
  let latest = null;
  for (const [index, video] of videos.entries()) {
    video.controls = false;
    video.autoplay = false;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.pause();
    video.addEventListener("loadedmetadata", () => {
      if (latest) follow(video, latest.videos[index], latest.at);
    }, { signal: listeners.signal });
  }

  return {
    apply(payload) {
      if (listeners.signal.aborted || !Number.isFinite(payload?.at)
          || !Array.isArray(payload.videos) || videos.length !== payload.videos.length) return;
      latest = payload;
      videos.forEach((video, i) => follow(video, payload.videos[i], payload.at));
    },
    stop() {
      listeners.abort();
      latest = null;
      for (const video of videos) video.pause();
    },
  };
}
