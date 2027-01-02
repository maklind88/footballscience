import { slideTitle } from "./presentation-slide-names.mjs";
import { linkedWeek } from "./presentation-week.mjs";
import { createDisplayDesk } from "./presentation-display-desk.mjs";
import { bindDisplayVideo } from "./presentation-display-video.mjs";
import { bindDisplayTactics } from "./presentation-display-tactics.mjs";
import { normalizeMotion } from "./presentation-motion.mjs";

// Only the active audience slide crosses the channel. The desk, preview, notes,
// application state and the rest of the meeting all stay in the coach window.
function frameFor(model, settings, renderSlide) {
  const current = model.slides[model.slideIndex];
  const styles = Object.entries(current.textFieldStyles || {}).flatMap(([field, style]) => {
    const motion = normalizeMotion(style?.motion);
    return motion.length ? [[field, { motion }]] : [];
  });
  return {
    html: renderSlide({ ...model, presenter: false, dualDisplay: false }),
    styles: Object.fromEntries(styles),
    buildUp: current.infoSlide?.layout === "build-up" ? current.infoSlide.buildUp : null,
    pitch: settings.pitch, names: settings.names, paths: settings.paths,
  };
}

export function createPresenterDisplay({ win, renderSlide, onAdvance }) {
  const desk = createDisplayDesk({ win });
  let channel, interval, lastSeen, video, detachTactics, active, frame, position;
  let status = "closed", revision = 0;

  function updateStatus(value) {
    status = value;
    desk.status(value);
  }

  function send(kind, payload) {
    channel?.postMessage({ kind, revision, payload });
  }

  function detach() {
    video?.stop();
    video = null;
    detachTactics?.();
    detachTactics = null;
  }

  function publish(transition) {
    detach();
    if (!frame || !active || !["connected", "fullscreen"].includes(status)) return;
    revision++;
    send("slide", { ...frame, ...position, ...(transition && { transition }) });
    video = bindDisplayVideo(active, payload => send("video", payload));
    detachTactics = bindDisplayTactics(active, payload => send("tactics", payload));
  }

  function receive({ data, target }) {
    if (target !== channel || !data) return;
    if (data.kind === "closed") {
      detach();
      updateStatus("closed");
      return;
    }
    if (data.kind === "ready" || data.kind === "alive") {
      lastSeen = Date.now();
      const reconnect = status !== "connected" && status !== "fullscreen";
      updateStatus(data.fullscreen ? "fullscreen" : "connected");
      if (reconnect || data.kind === "ready") publish();
    } else if (data.kind === "advance" && [1, -1].includes(data.direction) && data.revision === revision) {
      onAdvance(data.direction);
    }
  }

  function disconnect() {
    detach();
    win.clearInterval(interval);
    interval = null;
    if (channel) {
      send("end");
      channel.close();
      channel = null;
    }
    win.removeEventListener("pagehide", disconnect);
  }

  function connect() {
    disconnect();
    updateStatus("connecting");
    try {
      const id = win.crypto.randomUUID();
      channel = new win.BroadcastChannel("meeting-display-" + id);
      channel.onmessage = receive;
      // noopener prevents copying sessionStorage (including notes) to the new tab.
      // The return value can be null even when the popup opened successfully.
      win.open("/src/modules/presentation-mode/presentation-audience.html#" + id,
        "_blank", "popup,noopener,noreferrer,width=1100,height=680");
      lastSeen = Date.now();
      win.addEventListener("pagehide", disconnect);
      interval = win.setInterval(() => {
        send("ping");
        if (status === "connecting" && Date.now() - lastSeen > 5500) updateStatus("blocked");
        if ((status === "connected" || status === "fullscreen") && Date.now() - lastSeen > 10000) {
          detach();
          updateStatus("closed");
        }
      }, 1500);
    } catch {
      disconnect();
      updateStatus("blocked");
    }
  }

  function mount(root, model, settings, nextIndex, step, cursor, startedAt, transition) {
    active = root.querySelector("[data-presentation-stage] > .presentation-slide");
    position = { step, cursor, startedAt };
    frame = frameFor(model, settings, renderSlide);
    mountDesk(root, model, settings, nextIndex);
    publish(transition);
  }

  function mountDesk(root, model, settings, nextIndex) {
    const next = model.slides[nextIndex];
    desk.mount(root, {
      status, settings, nextLabel: slideTitle(next),
      preview: next ? renderSlide({ ...model, presenter: false, dualDisplay: false, buildStep: 0, slideIndex: nextIndex }) : "",
    });
  }

  function refreshWeek(root, model, settings, nextIndex) {
    if (linkedWeek(model, model.slides[nextIndex])) mountDesk(root, model, settings, nextIndex);
    // A change in a preview must never restart the current video or build.
    if (linkedWeek(model, model.slides[model.slideIndex])) {
      frame = frameFor(model, settings, renderSlide);
      publish();
    }
  }

  function sync(step, cursor, startedAt) {
    if (position?.step === step && position.cursor === cursor) return;
    position = { step, cursor, startedAt };
    send("position", position);
  }

  function reset() {
    disconnect();
    desk.reset();
    status = "closed";
    active = frame = position = null;
  }

  return { connect, mount, refreshWeek, sync, reset };
}
