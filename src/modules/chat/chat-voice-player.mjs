import { drawVoiceWave, readVoiceClip, voiceTime } from "./chat-voice-wave.mjs";

const icons = {
  play: '<path fill="currentColor" stroke="none" d="M7 5.4a1.4 1.4 0 0 1 2.1-1.2l11 6.6a1.4 1.4 0 0 1 0 2.4l-11 6.6A1.4 1.4 0 0 1 7 18.6z"/>',
  pause: '<path stroke-width="4" d="M8 5.8v12.4m8-12.4v12.4"/>',
  expand: '<path d="M14 4h6v6m0-6-7 7M4 14v6h6m-6 0 7-7"/>',
  trash: '<path d="M3.5 6h17M9 6V3.5h6V6m-9.5 0 .9 13a2 2 0 0 0 2 1.8h7.2a2 2 0 0 0 2-1.8l.9-13M10 10v6.6M14 10v6.6"/>',
  retry: '<path d="M4 4v5h5M4.6 8.6a8.2 8.2 0 1 1-.4 6"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="3.3" stroke="none" fill="currentColor"/>',
  check: '<path stroke-width="2.3" d="m4.5 12 5 5 10-10"/>',
};

export function voiceIcon(icon) {
  return `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[icon]}</svg>`;
}

export function voicePlayerMarkup(preview = false, disabled = false) {
  return `<div class="chat-voice-player" ${preview ? "hidden" : ""}>
    <button class="chat-voice-control is-play" type="button" data-chat-voice-play ${disabled ? "disabled" : ""} aria-label="Play voice message" title="Play voice message">${voiceIcon("play")}</button>
    <span class="chat-voice-caption">Voice message</span>
    <div class="chat-voice-track" hidden>
      <canvas aria-hidden="true"></canvas>
      <input type="range" min="0" max="1000" step="1" value="0" aria-label="Seek in voice message" disabled>
    </div>
    <span class="chat-voice-clock" hidden></span>
    <audio preload="metadata" aria-label="Recorded voice message" data-dashboard-chat-voice-audio hidden></audio>
  </div>`;
}

export function voiceAttachmentMarkup(previewAttributes, signedUrl) {
  return `<div class="chat-voice-clip">
    ${voicePlayerMarkup(false, !signedUrl)}
    <button class="chat-voice-control is-expand" type="button" title="Open audio preview" aria-label="Open audio preview" ${previewAttributes}>${voiceIcon("expand")}</button>
  </div>`;
}

let currentPlayer = null;

export function pauseChatVoice() {
  if (activeClip && !activeClip.player) releaseClip();
  currentPlayer?.pause();
}

export function createVoicePlayer(root, file, { levels = [], duration = 0 } = {}) {
  const audio = root.querySelector("audio");
  const play = root.querySelector("[data-chat-voice-play]");
  const track = root.querySelector(".chat-voice-track");
  const clock = root.querySelector(".chat-voice-clock");
  const caption = root.querySelector(".chat-voice-caption");
  const canvas = track.querySelector("canvas");
  const range = track.querySelector("input");
  const events = new AbortController();
  const url = URL.createObjectURL(file);
  const listen = (element, type, callback) => element.addEventListener(type, callback, { signal: events.signal });
  let frame = 0;
  function paint() {
    const length = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
    const elapsed = audio.currentTime || 0;
    const fraction = length ? Math.min(1, elapsed / length) : 0;
    const position = voiceTime(elapsed);
    const total = voiceTime(length);
    range.disabled = !length;
    range.value = String(Math.round(fraction * 1000));
    range.setAttribute("aria-valuetext", length ? `${position} of ${total}` : position);
    const time = length ? `${position} / ${total}` : position;
    if (clock.textContent !== time) clock.textContent = time;
    drawVoiceWave(canvas, levels, fraction);
  }
  function tick() {
    paint();
    if (!audio.paused && !audio.ended) frame = requestAnimationFrame(tick);
  }
  function update() {
    const playing = !audio.paused && !audio.ended;
    play.title = playing ? "Pause voice message" : "Play voice message";
    play.setAttribute("aria-label", play.title);
    play.innerHTML = voiceIcon(playing ? "pause" : "play");
    cancelAnimationFrame(frame);
    tick();
  }
  function failed() {
    if (events.signal.aborted) return;
    caption.textContent = "Playback unavailable";
    caption.hidden = false;
    track.hidden = clock.hidden = true;
    update();
  }
  function toggle() {
    if (!audio.paused) return audio.pause();
    pauseChatVoice();
    currentPlayer = audio;
    if (audio.ended) audio.currentTime = 0;
    if (audio.error) audio.load();
    track.hidden = clock.hidden = false;
    caption.hidden = true;
    void audio.play().catch(error => {
      if (error.name !== "AbortError" && error.name !== "NotAllowedError") failed();
    });
  }
  if (!root.closest(".chat-voice-clip")) listen(play, "click", toggle);
  listen(range, "input", () => {
    const length = Number.isFinite(audio.duration) ? audio.duration : duration;
    if (length) audio.currentTime = Number(range.value) / 1000 * length;
    paint();
  });
  for (const event of ["play", "pause", "ended"]) listen(audio, event, update);
  for (const event of ["loadedmetadata", "durationchange", "seeked"]) listen(audio, event, paint);
  listen(audio, "error", failed);
  const resize = new ResizeObserver(paint);
  resize.observe(canvas);
  track.hidden = clock.hidden = false;
  caption.hidden = true;
  audio.src = url;
  paint();
  if (!levels.length || !duration) {
    void readVoiceClip(file).then(clip => {
      if (!clip || events.signal.aborted) return;
      levels = clip.levels;
      duration = clip.duration;
      paint();
    }).catch(() => {}); // Native media can support more formats than Web Audio.
  }
  return {
    toggle,
    dispose() {
      events.abort();
      resize.disconnect();
      cancelAnimationFrame(frame);
      if (currentPlayer === audio) currentPlayer = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
    },
  };
}

// One authorized blob at a time, loaded on demand. Keep the standard attachment
// preview available for saving the file and navigating other shared items.
let activeClip = null;

function releaseClip() {
  if (!activeClip) return;
  const { root, request, player } = activeClip;
  activeClip = null;
  request.abort();
  player?.dispose();
  if (root.isConnected) root.outerHTML = voicePlayerMarkup();
}

export function syncVoicePlayback() {
  if (!activeClip) return;
  if (!activeClip.root.isConnected || !activeClip.root.getClientRects().length) releaseClip();
  else if (activeClip.root.closest(".dashboard-chat-widget")?.querySelector('[aria-modal="true"]')) pauseChatVoice();
}

export async function openVoiceClip(button) {
  const root = button.closest(".chat-voice-player");
  if (activeClip?.root === root) return activeClip.player?.toggle();
  releaseClip();
  const target = root.nextElementSibling;
  const url = target?.dataset.dashboardChatAttachmentUrl;
  const caption = root.querySelector(".chat-voice-caption");
  if (!url || target.disabled) {
    caption.textContent = "Not ready yet";
    return;
  }
  const request = new AbortController();
  const session = { root, request };
  activeClip = session;
  caption.textContent = "Loading…";
  try {
    const response = await fetch(url, { credentials: "same-origin", signal: request.signal });
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    if (request.signal.aborted) return;
    if (!root.isConnected || document.hidden) return releaseClip();
    const type = target.dataset.dashboardChatAttachmentMime;
    session.player = createVoicePlayer(root, type ? blob.slice(0, blob.size, type) : blob);
    session.player.toggle();
  } catch {
    if (request.signal.aborted) return;
    activeClip = null;
    caption.textContent = "Try again";
  }
}
