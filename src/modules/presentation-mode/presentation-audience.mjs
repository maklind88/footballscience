import { displayFragment } from "./presentation-display-fragment.mjs";
import { sizePresentationStage, fitPresentationText } from "./presentation-stage-layout.mjs";
import { createMotionPlayback } from "./presentation-motion.mjs";
import { playTransition, snapshotSlide } from "./presentation-transition-visuals.mjs";
import { updateBuildUp } from "./presentation-build-up.mjs";
import { bindAudienceVideo } from "./presentation-display-video.mjs";
import { applyAudienceTactics, fitAudienceTactics } from "./presentation-display-tactics.mjs";

const shell = document.querySelector("[data-presentation-mode-shell]");
const stage = shell.querySelector("[data-presentation-stage]");
const hint = document.querySelector("[data-audience-hint]");
const controls = document.querySelector(".audience-controls");
const fullscreen = document.querySelector("[data-audience-fullscreen]");
const external = document.querySelector("[data-audience-external]");
const playback = createMotionPlayback(window, { follower: true });
const id = location.hash.slice(1);
let channel, revision, video, buildUp, step, watchdog, lastSeen, observer, stopTransition;
let transitionSource, transitionStart;
const isFullscreen = () => Boolean(document.fullscreenElement);

function send(kind, extra = {}) {
  channel?.postMessage({ kind, revision, fullscreen: isFullscreen(), ...extra });
}

function resize() {
  if (!stage.firstElementChild) return;
  sizePresentationStage(stage, true);
  fitPresentationText(stage);
  fitAudienceTactics(stage.firstElementChild);
}

function end(reason, close = false) {
  send("closed");
  channel?.close();
  channel = null;
  clearInterval(watchdog);
  observer?.disconnect();
  stopTransition?.();
  stopTransition = transitionSource = transitionStart = null;
  video?.stop();
  playback.stop();
  stage.replaceChildren();
  controls.hidden = false;
  hint.textContent = reason;
  fullscreen.hidden = external.hidden = true;
  if (isFullscreen()) document.exitFullscreen().catch(() => {});
  if (close) window.close();
}

function position(data, initial = false) {
  if (buildUp && (initial || data.step !== step)) {
    updateBuildUp(stage, { step: data.step, from: initial ? undefined : step, data: buildUp, presenting: true });
    step = data.step;
  }
  const previous = playback.status().cursor;
  if (previous !== data.cursor) playback.seek(data.cursor, data.startedAt);
}

function show(data) {
  const fragment = displayFragment(document, data.html);
  const slide = fragment.firstElementChild;
  if (!slide?.matches(".presentation-slide") || fragment.childElementCount !== 1) {
    end("Slide unavailable. Reconnect from Presenter Display.");
    return;
  }
  stopTransition?.();
  if (!data.transition) transitionSource = null;
  else if (transitionStart !== data.transition.startedAt) {
    transitionSource = snapshotSlide(stage, data.transition.type);
  }
  transitionStart = data.transition?.startedAt;
  video?.stop();
  playback.stop();
  shell.classList.toggle("is-paths-hidden", !data.paths);
  shell.classList.toggle("is-names-hidden", !data.names);
  shell.style.setProperty("--session-pitch", data.pitch);
  stage.replaceChildren(slide);
  buildUp = data.buildUp;
  video = bindAudienceVideo(slide);
  playback.mount(stage, {
    presenting: true, slideIndex: 0, slides: [{ id: revision, textFieldStyles: data.styles }],
  });
  position(data, true);
  if (fullscreen.hidden) {
    hint.textContent = "Move this window to the audience screen.";
    fullscreen.hidden = false;
    external.hidden = !document.fullscreenEnabled || !screen.isExtended || !window.getScreenDetails;
    if (!document.fullscreenEnabled) manualControls();
  }
  resize();
  stopTransition = playTransition(stage, transitionSource, data.transition, () => {
    stopTransition = transitionSource = null;
  });
  if (!stopTransition) transitionSource = null;
}

function receive({ data }) {
  if (!data) return;
  lastSeen = Date.now();
  if (data.kind === "end") return end("Presentation ended", true);
  if (data.kind === "ping") return send("alive");
  if (data.kind === "slide") {
    revision = data.revision;
    show(data.payload);
  } else if (data.revision === revision && stage.firstElementChild) {
    if (data.kind === "position") position(data.payload);
    if (data.kind === "video") video.apply(data.payload);
    if (data.kind === "tactics") applyAudienceTactics(stage.firstElementChild, data.payload);
  }
}

function manualControls() {
  hint.textContent = "Use your browser’s full screen command. Esc restores these controls.";
  fullscreen.textContent = "Hide controls";
  fullscreen.onclick = () => { controls.hidden = true; };
}

async function enterFullscreen(otherScreen) {
  try {
    const options = { navigationUI: "hide" };
    let details;
    if (otherScreen) {
      details = await window.getScreenDetails();
      const displays = details.screens.filter(item => !item.isInternal);
      // A popup can already be on the projector. Prefer the single external
      // screen and never guess between several possible projectors.
      const target = displays.length === 1 && details.screens.length > 1 ? displays[0]
        : details.screens.length === 2 ? details.screens.find(item => item !== details.currentScreen) : null;
      if (!target) throw new Error("Choose the screen manually");
      // Some windows accept requestFullscreen({ screen }) on the old monitor.
      // Explicitly position the script-opened popup before requesting fullscreen.
      if (target !== details.currentScreen) {
        try { window.moveTo(target.availLeft, target.availTop); } catch { /* Use fullscreen placement. */ }
      }
      options.screen = target;
    }
    if (!channel) return;
    await document.documentElement.requestFullscreen(options);
    if (details && details.currentScreen !== options.screen) {
      // Give the window manager time to finish moving the fullscreen window.
      await new Promise(resolve => setTimeout(resolve, 900));
      if (isFullscreen() && details.currentScreen !== options.screen) {
        await document.exitFullscreen();
        throw new Error("Screen placement unavailable");
      }
    }
  } catch {
    if (!channel) return;
    if (otherScreen) hint.textContent = "Move the window to your audience screen, then select Full screen.";
    else manualControls();
    external.hidden = true;
  }
}

function connect() {
  if (window.opener || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) || !window.BroadcastChannel) {
    return end("Open this window from Presenter Display.");
  }
  channel = new BroadcastChannel("meeting-display-" + id);
  channel.onmessage = receive;
  observer = new ResizeObserver(resize);
  observer.observe(stage);
  document.fonts?.ready.then(resize);
  fullscreen.onclick = () => enterFullscreen(false);
  external.onclick = () => enterFullscreen(true);
  document.addEventListener("fullscreenchange", () => {
    document.activeElement?.blur?.();
    send("alive");
    resize();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && controls.hidden) controls.hidden = false;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.("button")) return;
    const direction = ["ArrowRight", " ", "PageDown"].includes(event.key) ? 1
      : ["ArrowLeft", "PageUp"].includes(event.key) ? -1 : 0;
    if (direction && revision) { event.preventDefault(); send("advance", { direction }); }
  });
  document.addEventListener("click", event => {
    if (revision && !event.target.closest(".audience-controls")) send("advance", { direction: 1 });
  });
  window.addEventListener("pagehide", () => end("Presentation ended"), { once: true });
  lastSeen = Date.now();
  watchdog = setInterval(() => {
    if (Date.now() - lastSeen > 12000) end("Presenter disconnected. Reopen from Presenter Display.");
  }, 2000);
  send("ready");
}

connect();
