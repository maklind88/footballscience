const cameraMarkup = `
  <header><h2 id="dashboardChatCameraTitle">Take photo</h2></header>
  <video autoplay muted playsinline hidden data-dashboard-chat-camera-preview aria-label="Camera preview"></video>
  <p role="status" data-dashboard-chat-camera-status>Starting camera…</p>
  <footer>
    <button type="button" data-dashboard-chat-camera-cancel>Cancel</button>
    <button type="button" data-dashboard-chat-camera-choose-image hidden>Choose image</button>
    <button type="button" data-dashboard-chat-camera-attach disabled>Attach photo</button>
  </footer>
`;

function stopCameraStream(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function captureCameraPhoto(video, documentRef) {
  const canvas = documentRef.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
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
    if (!active) return;
    const { dialog, video, stream } = active;
    active = null;
    stopCameraStream(stream);
    video.srcObject = null;
    dialog.close();
    dialog.remove();
    if (focus) restoreFocus();
  }

  function showError(session, message) {
    stopCameraStream(session.stream);
    session.stream = null;
    session.video.srcObject = null;
    session.video.hidden = true;
    session.status.hidden = false;
    session.status.textContent = message;
    session.attachButton.hidden = true;
    session.chooseImageButton.hidden = false;
  }

  async function attachPhoto(session) {
    if (active !== session || !isCurrent(session.context) || session.video.readyState < 2) return;
    session.attachButton.disabled = true;
    let blob;
    try {
      blob = await captureCameraPhoto(session.video, documentRef);
    } catch {
      blob = null;
    }

    if (active !== session || !isCurrent(session.context)) return;
    if (!blob) {
      showError(session, "Photo could not be captured. You can upload an image instead.");
      return;
    }

    const timestamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
    const file = new File([blob], `Photo-${timestamp}.jpg`, { type: "image/jpeg" });
    close({ focus: false });
    attach(file, session.context);
  }

  async function open(context) {
    close({ focus: false });
    if (!isCurrent(context)) return;

    const dialog = documentRef.createElement("dialog");
    dialog.className = "dashboard-chat-camera-dialog";
    dialog.setAttribute("aria-labelledby", "dashboardChatCameraTitle");
    dialog.innerHTML = cameraMarkup;
    const session = {
      context,
      dialog,
      video: dialog.querySelector("video"),
      status: dialog.querySelector("[data-dashboard-chat-camera-status]"),
      attachButton: dialog.querySelector("[data-dashboard-chat-camera-attach]"),
      chooseImageButton: dialog.querySelector("[data-dashboard-chat-camera-choose-image]"),
      stream: null,
    };
    active = session;
    const cancelButton = dialog.querySelector("[data-dashboard-chat-camera-cancel]");
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    cancelButton.addEventListener("click", () => close());
    session.attachButton.addEventListener("click", () => void attachPhoto(session));
    session.chooseImageButton.addEventListener("click", () => {
      close();
      chooseImage();
    });
    session.video.addEventListener("loadeddata", () => {
      if (active !== session) return;
      session.status.hidden = true;
      session.attachButton.disabled = false;
    });

    documentRef.body.append(dialog);
    dialog.showModal();
    cancelButton.focus();

    try {
      const stream = await win.navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (active !== session || !isCurrent(context)) {
        stopCameraStream(stream);
        if (active === session) close({ focus: false });
        return;
      }
      session.stream = stream;
      session.video.hidden = false;
      session.video.srcObject = stream;
      await session.video.play();
    } catch {
      if (active !== session) return;
      showError(session, "Camera unavailable. Check your camera permission or upload an image.");
    }
  }

  win.addEventListener("pagehide", () => close({ focus: false }));

  return {
    open,
    close,
    sync() {
      if (active && !isCurrent(active.context)) close({ focus: false });
    },
  };
}
