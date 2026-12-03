import { renderMedicalExercisePlayer } from "./medical-rtp-exercise-media.mjs";

let apiPromise;
const activePlayers = new Map();

function loadPlayerApi(win) {
  if (win.YT?.Player) return Promise.resolve(win.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const script = win.document.createElement("script");
    const previous = win.onYouTubeIframeAPIReady;
    const finish = error => {
      win.clearTimeout(timeout);
      if (win.onYouTubeIframeAPIReady === ready) win.onYouTubeIframeAPIReady = previous;
      if (error) { script.remove(); apiPromise = null; reject(error); }
      else resolve(win.YT);
    };
    const ready = () => {
      try { previous?.(); } finally { finish(); }
    };
    const timeout = win.setTimeout(() => finish(new Error("Video service unavailable")), 15000);
    win.onYouTubeIframeAPIReady = ready;
    script.src = "https://www.youtube.com/iframe_api";
    script.referrerPolicy = "strict-origin-when-cross-origin";
    script.async = true;
    script.onerror = () => finish(new Error("Video service unavailable"));
    win.document.head.append(script);
  });
  return apiPromise;
}

export function stopMedicalExerciseVideos(root) {
  for (const [slot, dispose] of activePlayers) {
    if (root === slot || root.contains?.(slot)) dispose();
  }
}

// All controls use the official API. Never cover, crop or intercept the provider UI.
export async function mountMedicalExerciseVideo(slot, exercise, escapeHtml, workspace) {
  stopMedicalExerciseVideos(workspace);
  const win = slot.ownerDocument.defaultView;
  slot.innerHTML = renderMedicalExercisePlayer(exercise, escapeHtml, win.location.origin);
  const iframe = slot.querySelector("iframe");
  if (!iframe) return;
  const controls = slot.querySelector("[data-medical-video-controls]");
  const status = slot.querySelector("[data-medical-video-status]");
  const retry = slot.querySelector("[data-medical-video-retry]");
  let player;
  let ready = false;
  let disposed = false;
  let readyTimeout;
  let controlTimer;
  const isCurrent = () => !disposed && slot.isConnected && iframe.isConnected;
  const setButton = (action, label, icon) => {
    const button = controls.querySelector(`[data-medical-video-action="${action}"]`);
    if (button.getAttribute("aria-label") === label) return;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.querySelector("img").src = `/src/modules/medical/icons/${icon}.svg`;
  };
  const update = () => {
    if (!isCurrent() || !ready) return;
    const playing = [1, 3].includes(player.getPlayerState());
    if (playing) status.textContent = "";
    setButton("play", playing ? "Pause video" : "Play video", playing ? "pause" : "play");
    setButton("sound", player.isMuted() ? "Unmute video" : "Mute video", player.isMuted() ? "volume-x" : "volume-2");
    controls.querySelector('[data-medical-video-action="sound"]').setAttribute("aria-pressed", String(player.isMuted()));
  };
  const fail = () => {
    if (!isCurrent()) return;
    ready = false;
    win.clearTimeout(readyTimeout);
    win.clearInterval(controlTimer);
    setButton("play", "Play video", "play");
    controls.querySelectorAll("button").forEach(button => { button.disabled = true; });
    status.textContent = "Video unavailable. Try again.";
    retry.hidden = false;
  };
  const click = event => {
    const button = event.target.closest("[data-medical-video-action]");
    if (!button || !ready || !isCurrent()) return;
    event.preventDefault();
    const action = button.dataset.medicalVideoAction;
    if (action === "play") {
      if ([1, 3].includes(player.getPlayerState())) player.pauseVideo();
      else player.playVideo();
    } else if (action === "stop") {
      player.pauseVideo();
      player.seekTo(0, true);
    } else if (action === "sound") {
      if (player.isMuted()) player.unMute();
      else player.mute();
    }
    update();
  };
  const restart = () => mountMedicalExerciseVideo(slot, exercise, escapeHtml, workspace);
  const observer = new win.MutationObserver(() => { if (!isCurrent()) dispose(); });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    win.clearTimeout(readyTimeout);
    win.clearInterval(controlTimer);
    observer.disconnect();
    controls.removeEventListener("click", click);
    retry.removeEventListener("click", restart);
    activePlayers.delete(slot);
    player?.destroy();
    iframe.remove();
  };
  activePlayers.set(slot, dispose);
  controls.addEventListener("click", click);
  retry.addEventListener("click", restart);
  observer.observe(workspace, { childList: true, subtree: true });
  iframe.focus();
  try {
    const YT = await loadPlayerApi(win);
    if (!isCurrent()) { dispose(); return; }
    readyTimeout = win.setTimeout(fail, 15000);
    player = new YT.Player(iframe, {
      events: {
        onReady: () => {
          if (!isCurrent()) return;
          win.clearTimeout(readyTimeout);
          ready = true;
          status.textContent = "";
          retry.hidden = true;
          controls.querySelectorAll("button").forEach(button => { button.disabled = false; });
          // The IFrame API has no volume-change event; sync sound changes made inside it too.
          win.clearInterval(controlTimer);
          controlTimer = win.setInterval(update, 250);
          update();
        },
        onStateChange: update,
        onError: fail,
        onAutoplayBlocked: () => {
          if (isCurrent()) status.textContent = "Playback blocked by browser. Press play inside the video.";
        },
      },
    });
  } catch { fail(); }
}
