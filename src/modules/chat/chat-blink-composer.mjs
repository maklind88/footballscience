const maxBytes = 3_000_000;
const maxSeconds = 12;
const videoTypes = ["video/mp4", "video/webm"];
const mime = (type) => String(type || "").split(";")[0].trim().toLowerCase();
const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

const icons = {
  photo: '<path d="M4 6h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
  video: '<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4"/>',
  choose: '<path d="M21 18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2Z"/>',
};

function choice(action, label, hint) {
  return `<button type="button" data-dashboard-chat-blink-${action} aria-label="${label}">
    <svg viewBox="0 0 24 24" aria-hidden="true">${icons[action]}</svg>
    <span>${label}<small>${hint}</small></span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
  </button>`;
}

const markup = `
  <h2 id="chatBlinkTitle">Blink</h2>
  <p id="chatBlinkHint">Each recipient can open it once. Expires in 24 hours.</p>
  <div data-dashboard-chat-blink-choices>
    ${choice("photo", "Take photo", "Use your camera")}
    ${choice("video", "Record video", "Up to 12 seconds with sound")}
    ${choice("choose", "Choose file", "Photo or short video · Up to 3 MB")}
    <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" data-dashboard-chat-blink-input hidden>
  </div>
  <video muted playsinline data-dashboard-chat-blink-camera aria-label="Camera preview" hidden></video>
  <div data-dashboard-chat-blink-preview hidden></div>
  <p role="status" data-dashboard-chat-blink-status></p>
  <footer>
    <button type="button" data-dashboard-chat-blink-cancel>Cancel</button>
    <button type="button" data-dashboard-chat-blink-reset hidden>Start over</button>
    <button type="button" data-dashboard-chat-blink-capture hidden></button>
    <button type="button" data-dashboard-chat-blink-stop hidden>Stop recording</button>
    <button type="button" data-dashboard-chat-blink-send hidden>Send Blink</button>
  </footer>`;

async function jpegFrom(source, width, height) {
  if (!width || !height) throw new Error("Could not read the photo.");
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d", { alpha: false }).drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
}

function releaseMedia(session) {
  clearInterval(session.ticker);
  clearTimeout(session.limit);
  if (session.recorder?.state === "recording") session.recorder.stop();
  session.recorder = null;
  stopTracks(session.stream);
  session.stream = null;
  session.cameraRequested = false;
  session.camera.srcObject = null;
  session.camera.hidden = true;
  session.preview.querySelector("video")?.pause();
  session.preview.replaceChildren();
  session.preview.hidden = true;
  if (session.url) URL.revokeObjectURL(session.url);
  session.url = "";
  session.file = null;
}

export function createDashboardChatBlinkComposer({ isCurrent, send, restoreFocus }) {
  let active;

  function close({ focus = false } = {}) {
    const session = active;
    if (!session) return;
    active = null;
    releaseMedia(session);
    session.dialog.close();
    session.dialog.remove();
    if (focus && isCurrent(session.context)) restoreFocus();
  }

  function current(session, revision = session.revision) {
    if (session !== active || session.revision !== revision) return false;
    if (isCurrent(session.context)) return true;
    close();
    return false;
  }

  function reset(session, error = "") {
    session.revision += 1;
    releaseMedia(session);
    session.choices.hidden = false;
    session.send.hidden = session.stop.hidden = session.capture.hidden = session.reset.hidden = true;
    session.status.textContent = error;
    session.photo.focus({ preventScroll: true });
  }

  function review(session, blob) {
    const type = mime(blob?.type);
    const photo = type === "image/jpeg";
    if (!blob?.size || (!photo && !videoTypes.includes(type))) {
      reset(session, "Couldn’t read the recording. Try again or choose a file.");
      return;
    }
    if (blob.size > maxBytes) {
      reset(session, "This Blink exceeds 3 MB. Try a shorter recording or a smaller file.");
      return;
    }
    const revision = ++session.revision;
    releaseMedia(session);
    const extension = photo ? "jpg" : type.split("/")[1];
    session.file = new File([blob], `Blink.${extension}`, { type });
    session.url = URL.createObjectURL(session.file);
    const media = document.createElement(photo ? "img" : "video");
    media.setAttribute("aria-label", "Blink preview");
    if (!photo) {
      media.controls = true;
      media.playsInline = true;
    }
    media.addEventListener("error", () => {
      if (current(session, revision) && !session.sending) reset(session, "This file can’t be previewed. Try another file.");
    });
    media.src = session.url;
    session.preview.replaceChildren(media);
    session.preview.hidden = false;
    session.status.textContent = "";
    session.capture.hidden = session.stop.hidden = true;
    session.reset.hidden = session.send.hidden = false;
    session.reset.focus({ preventScroll: true });
  }

  async function choose(session, file) {
    if (!file || !current(session) || session.choices.hidden) return;
    if (!file.size || file.size > maxBytes) return reset(session, "Choose a file up to 3 MB.");
    const type = mime(file.type);
    const photo = ["image/jpeg", "image/png", "image/webp"].includes(type);
    if (!photo && !videoTypes.includes(type)) return reset(session, "Choose a JPEG, PNG, WebP, MP4 or WebM file.");
    const revision = ++session.revision;
    session.choices.hidden = true;
    session.status.textContent = "Preparing preview…";
    session.url = URL.createObjectURL(file);
    try {
      if (photo) {
        const image = new Image();
        image.src = session.url;
        await image.decode();
        if (!current(session, revision)) return;
        const jpeg = await jpegFrom(image, image.naturalWidth, image.naturalHeight);
        if (current(session, revision)) review(session, jpeg);
        return;
      }
      const video = document.createElement("video");
      const duration = await new Promise((resolve, reject) => {
        session.limit = setTimeout(reject, 6000);
        video.onloadedmetadata = () => resolve(video.duration);
        video.onerror = reject;
        video.preload = "metadata";
        video.src = session.url;
      });
      if (!current(session, revision)) return;
      if (!video.videoWidth || !Number.isFinite(duration) || duration <= 0 || duration > maxSeconds) {
        return reset(session, "Choose a video up to 12 seconds long.");
      }
      review(session, file);
    } catch {
      if (current(session, revision)) reset(session, "Couldn’t read this file. Try another photo or video.");
    }
  }

  async function startCamera(session, withSound) {
    if (!current(session) || session.choices.hidden) return;
    const revision = ++session.revision;
    session.choices.hidden = true;
    session.withSound = withSound;
    session.cameraRequested = true;
    session.status.textContent = withSound ? "Starting camera and microphone…" : "Starting camera…";
    try {
      if (withSound && typeof window.MediaRecorder !== "function") {
        return reset(session, "Video recording is unavailable in this browser. Choose a file instead.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: withSound ? 960 : 1280 }, height: { ideal: withSound ? 540 : 720 } },
        audio: withSound,
      });
      if (!current(session, revision)) return stopTracks(stream);
      session.stream = stream;
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", () => {
          if (current(session, revision) && session.stream === stream) {
            reset(session, "Recording device disconnected. Try again or choose a file.");
          }
        }, { once: true });
      }
      session.camera.hidden = false;
      session.camera.srcObject = stream;
      await session.camera.play();
      if (!current(session, revision)) return;
      session.status.textContent = "";
      session.capture.textContent = withSound ? "Start recording" : "Capture photo";
      session.capture.hidden = session.reset.hidden = false;
      session.capture.focus({ preventScroll: true });
    } catch {
      const devices = withSound ? "camera and microphone" : "camera";
      if (current(session, revision)) reset(session, `Check your ${devices} permissions or choose a file.`);
    }
  }

  function stopRecording(session) {
    if (!current(session) || session.recorder?.state !== "recording") return;
    session.stop.hidden = true;
    clearInterval(session.ticker);
    clearTimeout(session.limit);
    session.status.textContent = "Preparing preview…";
    session.recorder.stop();
    stopTracks(session.stream);
    session.stream = null;
  }

  function record(session, revision) {
    const mimeType = ["video/mp4;codecs=avc1.42001f,mp4a.40.2", "video/webm;codecs=vp8,opus", ...videoTypes]
      .find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) return reset(session, "Video recording is unavailable. Choose a file instead.");
    const recorder = new MediaRecorder(session.stream, { mimeType, videoBitsPerSecond: 1_350_000, audioBitsPerSecond: 96_000 });
    session.recorder = recorder;
    const chunks = [];
    recorder.addEventListener("dataavailable", ({ data }) => {
      if (data.size && current(session, revision)) chunks.push(data);
    });
    recorder.addEventListener("error", () => {
      if (current(session, revision)) reset(session, "Recording was interrupted. Try again.");
    });
    recorder.addEventListener("stop", () => {
      if (!current(session, revision)) return;
      const type = mime(chunks[0]?.type || recorder.mimeType || mimeType);
      review(session, new Blob(chunks, { type }));
    });
    recorder.start();
    const start = performance.now();
    session.limit = setTimeout(() => stopRecording(session), maxSeconds * 1000);
    session.stop.hidden = false;
    session.stop.focus({ preventScroll: true });
    const update = () => {
      const elapsed = Math.min(maxSeconds, Math.floor((performance.now() - start) / 1000));
      session.status.textContent = `Recording  0:${String(elapsed).padStart(2, "0")} / 0:12`;
    };
    update();
    session.ticker = setInterval(update, 1000);
  }

  async function capture(session) {
    if (!current(session) || session.capture.hidden) return;
    const revision = session.revision;
    session.capture.hidden = session.reset.hidden = true;
    try {
      if (session.withSound) return record(session, revision);
      const { camera } = session;
      const jpeg = await jpegFrom(camera, camera.videoWidth, camera.videoHeight);
      if (current(session, revision)) review(session, jpeg);
    } catch {
      if (current(session, revision)) reset(session, "Capture failed. Try again or choose a file.");
    }
  }

  async function submit(session) {
    if (!current(session) || !session.file || session.sending) return;
    session.sending = true;
    session.cancel.disabled = session.reset.disabled = session.send.disabled = true;
    session.preview.querySelector("video")?.pause();
    session.status.textContent = "Sending Blink…";
    try {
      await send(session.context, session.file);
      if (current(session)) close({ focus: true });
    } catch {
      if (!current(session)) return;
      session.sending = false;
      session.cancel.disabled = session.reset.disabled = session.send.disabled = false;
      session.status.textContent = "Couldn’t send this Blink. Try again.";
      session.send.focus({ preventScroll: true });
    }
  }

  function open(context) {
    if (!isCurrent(context) || active?.sending) return;
    close();
    const dialog = document.createElement("dialog");
    dialog.className = "dashboard-chat-blink-composer";
    dialog.setAttribute("aria-labelledby", "chatBlinkTitle");
    dialog.setAttribute("aria-describedby", "chatBlinkHint");
    dialog.innerHTML = markup;
    const session = { context, dialog, revision: 0 };
    for (const key of ["choices", "photo", "video", "choose", "input", "camera", "preview",
      "status", "cancel", "reset", "capture", "stop", "send"]) {
      session[key] = dialog.querySelector(`[data-dashboard-chat-blink-${key}]`);
    }
    active = session;
    session.photo.addEventListener("click", () => startCamera(session, false));
    session.video.addEventListener("click", () => startCamera(session, true));
    session.choose.addEventListener("click", () => session.input.click());
    session.input.addEventListener("change", () => {
      const file = session.input.files[0];
      session.input.value = "";
      void choose(session, file);
    });
    session.reset.addEventListener("click", () => reset(session));
    session.capture.addEventListener("click", () => capture(session));
    session.stop.addEventListener("click", () => stopRecording(session));
    session.send.addEventListener("click", () => submit(session));
    session.cancel.addEventListener("click", () => close({ focus: true }));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!session.sending && current(session)) close({ focus: true });
    });
    dialog.addEventListener("close", () => { if (active === session) close(); });
    document.body.append(dialog);
    dialog.showModal();
  }

  window.addEventListener("pagehide", () => close());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || !active?.cameraRequested) return;
    if (active.recorder) stopRecording(active);
    else reset(active, "Camera paused. Choose an option to continue.");
  });
  return { open, close, sync() { if (active) current(active); } };
}
