import { bindPhotoCaption, canvasJpeg, clearPhotoCaption, jpegFrom } from "./chat-blink-photo.mjs";

const icon = shape => `<svg viewBox="0 0 24 24" aria-hidden="true">${shape}</svg>`;
const cameraFrame = `
  <video autoplay muted playsinline hidden data-dashboard-chat-camera-preview aria-label="Camera preview"></video>
  <div data-dashboard-chat-camera-still>
    <img hidden data-dashboard-chat-camera-photo alt="Captured photo">
  </div>
  <header>
    <h2 id="dashboardChatCameraTitle">
      ${icon('<path d="M3 8a2 2 0 0 1 2-2h3l2-3h4l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="3.8"/>')}
      Take photo
    </h2>
    <span data-dashboard-chat-camera-recipient hidden></span>
    <button type="button" data-dashboard-chat-camera-cancel aria-label="Cancel" title="Cancel">
      ${icon('<path d="M6 6l12 12M18 6 6 18"/>')}
    </button>
  </header>
  <p role="status" data-dashboard-chat-camera-status></p>
  <footer>
    <button type="button" data-dashboard-chat-camera-choose-image aria-label="Choose image" title="Choose image">
      ${icon('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/><path d="m4 18 4-4 3 3 5-6 5 5"/>')}<span>Choose image</span>
    </button>
    <button type="button" data-dashboard-chat-camera-capture aria-label="Capture photo" hidden></button>
    <button type="button" data-dashboard-chat-camera-timer aria-label="3-second timer" aria-pressed="false" title="3-second timer" hidden>
      ${icon('<circle cx="12" cy="14" r="8"/><path d="M10 2h4M12 2v4M18 8l2-2M12 14l3-4"/>')}<span>3s</span>
    </button>
    <button type="button" data-dashboard-chat-camera-retry hidden>Try again</button>
    <button type="button" data-dashboard-chat-camera-retake hidden>
      ${icon('<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/>')}Retake
    </button>
    <button type="button" aria-label="Add text" title="Add text" aria-expanded="false" aria-controls="chatCameraCaption" data-dashboard-chat-camera-edit hidden>Aa</button>
    <button type="button" data-dashboard-chat-camera-attach hidden>
      ${icon('<path d="m5 12 4 4L19 6"/>')}Attach photo
    </button>
  </footer>`;

const cameraMarkup = `
  <div class="chat-camera-frame">${cameraFrame}</div>
  <input id="chatCameraCaption" type="text" autocomplete="off" maxlength="56" placeholder="Type here, then drag the text on the photo"
    aria-label="Text on photo" data-dashboard-chat-camera-caption hidden>`;

function stopCameraStream(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

function releaseCamera(session) {
  clearTimeout(session.countdown);
  stopCameraStream(session.stream);
  session.stream = null;
  session.video.srcObject = null;
}

function discardPhoto(session) {
  clearPhotoCaption(session);
  if (session.url) URL.revokeObjectURL(session.url);
  session.url = "";
  session.blob = null;
  session.photo.removeAttribute("src");
}

function setMode(session, mode, status = "") {
  const counting = mode === "countdown";
  session.dialog.dataset.mode = mode;
  session.status.textContent = status;
  session.status.hidden = !status;
  session.video.hidden = session.capture.hidden = mode !== "live" && !counting;
  session.capture.setAttribute("aria-label", counting ? "Cancel countdown" : "Capture photo");
  session.timer.hidden = mode !== "live";
  session.choose.hidden = !["starting", "live", "error"].includes(mode);
  session.retry.hidden = mode !== "error";
  session.photo.hidden = session.retake.hidden = session.edit.hidden = session.attachButton.hidden = mode !== "review";
}

export function createDashboardChatCamera({
  isCurrent,
  attach,
  chooseImage,
  restoreFocus,
  documentRef = document,
  win = window,
}) {
  let active = null;

  function close({ focus = true } = {}) {
    const session = active;
    if (!session) return;
    active = null;
    releaseCamera(session);
    discardPhoto(session);
    session.dialog.close();
    session.dialog.remove();
    if (focus && isCurrent(session.context)) restoreFocus();
  }

  function current(session, revision = session.revision) {
    if (active !== session || session.revision !== revision) return false;
    if (isCurrent(session.context)) return true;
    close({ focus: false });
    return false;
  }

  function showError(session, message) {
    session.revision++;
    releaseCamera(session);
    discardPhoto(session);
    setMode(session, "error", message);
    session.retry.focus({ preventScroll: true });
  }

  async function startCamera(session) {
    if (!current(session)) return;
    const revision = ++session.revision;
    discardPhoto(session);
    setMode(session, "starting", "Starting camera…");
    try {
      const stream = await win.navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (!current(session, revision)) return stopCameraStream(stream);
      session.stream = stream;
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", () => {
          if (current(session, revision) && stream === session.stream) showError(session, "Camera disconnected.");
        }, { once: true });
      }
      session.video.hidden = false;
      session.video.srcObject = stream;
      await session.video.play();
      if (!current(session, revision)) return;
      const { videoWidth, videoHeight } = session.video;
      if (!videoWidth || !videoHeight) throw new Error("Empty camera frame");
      session.dialog.style.setProperty("--photo-ratio", videoWidth / videoHeight);
      setMode(session, "live");
      session.capture.focus({ preventScroll: true });
    } catch {
      if (current(session, revision)) showError(session, "Camera unavailable. Check your camera permission or choose an image.");
    }
  }

  async function freezePhoto(session) {
    const revision = ++session.revision;
    const { video } = session;
    try {
      const pending = jpegFrom(video, video.videoWidth, video.videoHeight);
      releaseCamera(session);
      setMode(session, "preparing", "Preparing photo…");
      const blob = await pending;
      if (!current(session, revision)) return;
      session.blob = blob;
      session.url = URL.createObjectURL(blob);
      session.photo.src = session.url;
      await session.photo.decode();
      if (!current(session, revision)) return;
      setMode(session, "review");
      session.retake.focus({ preventScroll: true });
    } catch {
      if (current(session, revision)) showError(session, "Couldn’t capture the photo. Try again or choose an image.");
    }
  }

  function shutter(session) {
    if (!current(session)) return;
    const mode = session.dialog.dataset.mode;
    if (mode === "countdown") {
      clearTimeout(session.countdown);
      setMode(session, "live");
      return;
    }
    if (mode !== "live") return;
    if (session.timer.getAttribute("aria-pressed") !== "true") return void freezePhoto(session);
    const deadline = performance.now() + 3000;
    setMode(session, "countdown", "3");
    function tick() {
      if (!current(session) || session.dialog.dataset.mode !== "countdown") return;
      const remaining = deadline - performance.now();
      if (remaining <= 0) return void freezePhoto(session);
      const seconds = Math.ceil(remaining / 1000);
      session.status.textContent = String(seconds);
      session.countdown = setTimeout(tick, Math.max(1, remaining - (seconds - 1) * 1000));
    }
    session.countdown = setTimeout(tick, 1000);
  }

  async function attachPhoto(session) {
    if (!current(session) || !session.blob || session.dialog.dataset.mode !== "review" || session.attachButton.disabled) return;
    const revision = session.revision;
    const canvas = session.preview.querySelector("canvas");
    let blob = session.blob;
    if (canvas) {
      const controls = [session.attachButton, session.retake, session.edit, session.caption, session.captionTools];
      controls.forEach(control => { control.disabled = true; });
      try {
        blob = await canvasJpeg(canvas);
      } catch {
        if (current(session, revision)) {
          session.status.textContent = "Couldn’t prepare this photo. Try again.";
          session.status.hidden = false;
          controls.forEach(control => { control.disabled = false; });
        }
        return;
      }
      if (!current(session, revision)) return;
    }
    const timestamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
    const file = new File([blob], `Photo-${timestamp}.jpg`, { type: "image/jpeg" });
    close({ focus: false });
    attach(file, session.context);
  }

  function open(context) {
    close({ focus: false });
    if (!isCurrent(context)) return;
    const dialog = documentRef.createElement("dialog");
    dialog.className = "dashboard-chat-camera-dialog";
    dialog.setAttribute("aria-labelledby", "dashboardChatCameraTitle");
    dialog.innerHTML = cameraMarkup;
    const find = name => dialog.querySelector(`[data-dashboard-chat-camera-${name}]`);
    const session = {
      context, dialog, revision: 0, stream: null,
      video: find("preview"), photo: find("photo"), status: find("status"),
      preview: find("still"), edit: find("edit"), caption: find("caption"),
      attachButton: find("attach"), choose: find("choose-image"), capture: find("capture"),
      retry: find("retry"), retake: find("retake"), timer: find("timer"),
    };
    active = session;
    const name = documentRef.querySelector(".dashboard-chat-widget.is-open .dashboard-chat-header-desktop-label > span")?.textContent.trim();
    if (name) {
      find("recipient").textContent = "To " + name;
      find("recipient").hidden = false;
    }
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      if (active === session) close();
    });
    dialog.addEventListener("close", () => { if (active === session) close(); });
    find("cancel").addEventListener("click", () => close());
    session.capture.addEventListener("click", () => shutter(session));
    session.timer.addEventListener("click", () => {
      const enabled = session.timer.getAttribute("aria-pressed") !== "true";
      session.timer.setAttribute("aria-pressed", String(enabled));
      session.capture.focus({ preventScroll: true });
    });
    session.choose.addEventListener("click", () => {
      if (!current(session)) return;
      close();
      chooseImage();
    });
    session.retry.addEventListener("click", () => startCamera(session));
    session.retake.addEventListener("click", () => startCamera(session));
    bindPhotoCaption(session);
    session.attachButton.addEventListener("click", () => void attachPhoto(session));
    documentRef.body.append(dialog);
    dialog.showModal();
    return startCamera(session);
  }

  win.addEventListener("pagehide", () => close({ focus: false }));
  documentRef.addEventListener("visibilitychange", () => {
    if (documentRef.hidden && active && (active.stream || active.dialog.dataset.mode === "starting")) {
      showError(active, "Camera paused.");
    }
  });

  return {
    open,
    close,
    sync() {
      if (active && !isCurrent(active.context)) close({ focus: false });
    },
  };
}
