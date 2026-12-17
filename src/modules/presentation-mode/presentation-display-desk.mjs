import { fitPresentationText, sizePresentationStage } from "./presentation-stage-layout.mjs";
import { displayFragment } from "./presentation-display-fragment.mjs";
import { fitAudienceTactics } from "./presentation-display-tactics.mjs";

const statusLabels = {
  connecting: "Connecting to audience…",
  connected: "Audience connected",
  fullscreen: "Audience in fullscreen",
  closed: "Audience disconnected",
  blocked: "Window blocked",
};

export function renderDesk() {
  return `<aside class="presentation-display-desk" data-display-desk aria-label="Presenter display">
    <section class="display-desk-tools">
      <div class="display-desk-link">
        <span role="status" data-display-status></span>
        <button type="button" data-display-reconnect hidden>Reconnect</button>
      </div>
      <div class="display-desk-times">
        <div><small>Clock</small><time data-display-clock></time></div>
        <div><small>Elapsed</small><span role="timer" data-display-elapsed></span></div>
        <button type="button" data-display-toggle-timer title="Pause timer" aria-label="Pause timer">
          <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d="M5 4h3v12H5zm7 0h3v12h-3z"/><path d="M6 3v14l11-7z"/>
          </svg>
        </button>
        <button type="button" data-display-reset-timer title="Reset timer" aria-label="Reset timer">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.75" aria-hidden="true">
            <path d="M3 3v5h5M3 8a7 7 0 1 1 .5 6"/>
          </svg>
        </button>
      </div>
    </section>
    <figure class="display-desk-next" hidden>
      <figcaption><span>Next slide</span><strong data-display-title></strong></figcaption>
      <div class="display-desk-thumbnail" inert aria-hidden="true">
        <iframe sandbox="allow-same-origin" tabindex="-1" title="Next slide preview" data-display-preview></iframe>
      </div>
    </figure>
    <section class="presentation-coach-notes" data-coach-notes></section>
  </aside>`;
}

// The real slide renderer contains SVG IDs and controls. Isolate the thumbnail
// from both the current slide's selectors and the two-screen playback bridge.
function previewDocument(frame, preview) {
  const template = frame.ownerDocument.createElement("template");
  template.content.append(displayFragment(frame.ownerDocument, preview));
  template.content.querySelectorAll("video").forEach(video => {
    const poster = frame.ownerDocument.createElement("span");
    poster.className = video.className + " preview-video";
    poster.textContent = "▶";
    video.replaceWith(poster);
  });
  return `<!doctype html><html><head>
    <base href="/">
    <link rel="stylesheet" href="/styles.css">
    <link rel="stylesheet" href="/session-planner-overrides.css">
    <link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css">
    <link rel="stylesheet" href="/presentation-mode.css">
    <link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-room.css">
    <link rel="stylesheet" href="/src/modules/set-pieces-room/set-pieces-board.css">
    <link rel="stylesheet" href="/src/modules/presentation-mode/presentation-mode-set-pieces.css">
    <link rel="stylesheet" href="/src/modules/presentation-mode/presentation-mode-leaderboard.css">
    <link rel="stylesheet" href="/src/modules/presentation-mode/presentation-birthday-slide.css">
    <link rel="stylesheet" href="/platform-team-logo.css">
    <style>
      html,body { margin:0!important; padding:0!important; width:100%!important; height:100%!important; overflow:hidden!important; }
      .presentation-slide .preview-video { display:grid; place-items:center; background:#172636; color:white; font-size:6cqw; }
    </style>
    </head><body><div class="presentation-mode-shell is-presenting"><div class="presentation-stage">${template.innerHTML}</div></div></body></html>`;
}

const pad = number => String(number).padStart(2, "0");

export function createDisplayDesk({ win }) {
  let desk, interval, observer, lastPreview;
  let startedAt = null, elapsed = 0;
  const now = () => win.performance.now();

  function tick() {
    const date = new Date();
    const duration = elapsed + (startedAt === null ? 0 : now() - startedAt);
    const seconds = Math.floor(duration / 1000);
    const hours = Math.floor(seconds / 3600);
    const clock = desk.querySelector("[data-display-clock]");
    const timer = desk.querySelector("[data-display-elapsed]");
    clock.textContent = pad(date.getHours()) + ":" + pad(date.getMinutes());
    timer.textContent = (hours ? hours + ":" : "") + pad(Math.floor(seconds / 60) % 60) + ":" + pad(seconds % 60);
  }

  function updateTimer() {
    const toggle = desk.querySelector("[data-display-toggle-timer]");
    const paused = startedAt === null;
    toggle.classList.toggle("is-paused", paused);
    toggle.title = paused ? "Resume timer" : "Pause timer";
    toggle.setAttribute("aria-label", toggle.title);
    tick();
  }

  function toggleTimer() {
    if (startedAt === null) startedAt = now();
    else {
      elapsed += now() - startedAt;
      startedAt = null;
    }
    updateTimer();
  }

  function resetTimer() {
    elapsed = 0;
    if (startedAt !== null) startedAt = now();
    tick();
  }

  function status(value) {
    if (!desk || desk.dataset.connection === value) return;
    const reconnect = desk.querySelector("[data-display-reconnect]");
    desk.dataset.connection = value;
    desk.querySelector("[data-display-status]").textContent = statusLabels[value] || statusLabels.connecting;
    reconnect.hidden = value !== "closed" && value !== "blocked";
    reconnect.textContent = value === "blocked" ? "Retry" : "Reconnect";
  }

  function mount(root, { preview, nextLabel, status: connection, settings = {} }) {
    const element = root.querySelector("[data-display-desk]");
    if (!element) return reset();
    const frame = element.querySelector("[data-display-preview]");
    if (desk !== element) {
      desk = element;
      lastPreview = null;
      if (interval == null) {
        startedAt = now();
        interval = win.setInterval(tick, 1000);
      }
      desk.querySelector("[data-display-toggle-timer]").addEventListener("click", toggleTimer);
      desk.querySelector("[data-display-reset-timer]").addEventListener("click", resetTimer);
      observer?.disconnect();
      frame.addEventListener("load", () => {
        const stage = frame.contentDocument?.querySelector(".presentation-stage");
        if (!frame.isConnected || !stage) return;
        const shell = stage.parentElement;
        shell.classList.toggle("is-names-hidden", settings.names === false);
        shell.classList.toggle("is-paths-hidden", settings.paths === false);
        if (settings.pitch) shell.style.setProperty("--session-pitch", settings.pitch);
        sizePresentationStage(stage, true);
        fitPresentationText(stage);
        fitAudienceTactics(stage);
      });
      const fit = () => { frame.style.transform = "scale(" + frame.parentElement.clientWidth / 1280 + ")"; };
      if (win.ResizeObserver) {
        observer = new win.ResizeObserver(fit);
        observer.observe(frame.parentElement);
      } else win.requestAnimationFrame(fit);
      updateTimer();
    }
    status(connection);
    desk.querySelector(".display-desk-next").hidden = !preview;
    desk.querySelector("[data-display-title]").textContent = nextLabel || "";
    if (lastPreview !== preview) {
      frame.srcdoc = preview ? previewDocument(frame, preview) : "";
      lastPreview = preview;
    }
  }

  function reset() {
    if (interval != null) win.clearInterval(interval);
    observer?.disconnect();
    elapsed = 0;
    startedAt = desk = interval = observer = lastPreview = null;
  }

  return { mount, status, reset };
}
