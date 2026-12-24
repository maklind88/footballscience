import { bindBlinkShutter } from "./chat-blink-shutter.mjs";
import { jpegFrom, paintBlinkCaption, prepareBlinkFile } from "./chat-blink-photo.mjs";

const maxBytes = 3_000_000;
const maxSeconds = 12;
const videoTypes = ["video/mp4", "video/webm"];
const mime = (type) => String(type || "").split(";")[0].trim().toLowerCase();
const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

const icon = paths => `<svg aria-hidden="true" viewBox="0 0 24 24">${paths}</svg>`;
const markup = `
  <div class="blink-stage">
    <video muted playsinline data-dashboard-chat-blink-camera aria-label="Camera preview" hidden></video>
    <div data-dashboard-chat-blink-preview hidden></div>
    <header>
      <h2 id="chatBlinkTitle">${icon('<path d="M10 2a10 10 0 1 0 12 12M14 2l3 1m3 3 1.5 3M9.5 10 12 8v9"/>')} Blink</h2>
      <span data-dashboard-chat-blink-recipient hidden></span>
      <button type="button" data-dashboard-chat-blink-cancel aria-label="Cancel">${icon('<path d="M5 5l14 14M19 5 5 19"/>')}</button>
    </header>
    <p role="status" data-dashboard-chat-blink-status></p>
    <footer>
      <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" data-dashboard-chat-blink-input hidden>
      <button type="button" data-dashboard-chat-blink-choose aria-label="Choose file" title="Choose photo or video · Up to 3 MB">
        ${icon('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/><path d="m4 18 4-4 3 3 5-6 5 5"/>')}<span>Choose file</span>
      </button>
      <button type="button" data-dashboard-chat-blink-retry hidden>Try camera again</button>
      <button type="button" data-dashboard-chat-blink-capture aria-label="Capture photo or hold to record video" aria-describedby="chatBlinkHint" hidden>
        <svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="33" pathLength="100"/></svg>
      </button>
      <p id="chatBlinkHint">Click for photo · Hold for video</p>
      <button type="button" data-dashboard-chat-blink-reset aria-label="Retake" hidden>
        ${icon('<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/>')}<span>Retake</span>
      </button>
      <button type="button" aria-label="Add text" title="Add text" aria-expanded="false" data-dashboard-chat-blink-edit hidden>Aa</button>
      <button type="button" data-dashboard-chat-blink-send hidden>Send Blink ${icon('<path d="M3 12h17m-7-7 7 7-7 7"/>')}</button>
    </footer>
  </div>
  <input type="text" autocomplete="off" maxlength="56" placeholder="Add text to photo" aria-label="Text on photo" data-dashboard-chat-blink-caption hidden>`;

function stopDevices(session) {
  clearInterval(session.ticker);
  clearTimeout(session.limit);
  session.micRequest = null;
  session.shutter.clear();
  stopTracks(session.stream);
  session.stream = null;
  session.camera.srcObject = null;
}

function releaseMedia(session) {
  if (session.recorder?.state === "recording") session.recorder.stop();
  session.recorder = null;
  stopDevices(session);
  session.camera.hidden = true;
  session.preview.querySelector("video")?.pause();
  session.preview.replaceChildren();
  session.preview.hidden = true;
  if (session.url) URL.revokeObjectURL(session.url);
  session.url = "";
  session.file = session.captionFile = null;
  session.caption.value = "";
  session.caption.hidden = true;
  session.edit.setAttribute("aria-expanded", "false");
}

function mode(session, name, message = "") {
  session.dialog.dataset.mode = name;
  session.status.textContent = message;
  const review = name === "review";
  session.choose.hidden = !["starting", "camera", "fallback"].includes(name);
  session.capture.hidden = !["camera", "microphone", "recording"].includes(name);
  session.retry.hidden = name !== "fallback";
  session.reset.hidden = session.send.hidden = !review;
  session.edit.hidden = !review || session.file?.type !== "image/jpeg";
  session.dialog.querySelector("#chatBlinkHint").textContent = {
    camera: "Click for photo · Hold for video",
    recording: "Release to stop",
    review: "View once · Expires in 24 hours",
  }[name] || "";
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

  function reset(session, error) {
    session.revision += 1;
    releaseMedia(session);
    mode(session, "fallback", error);
    session.retry.focus({ preventScroll: true });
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
    if (photo) {
      media.alt = "Blink photo";
      media.addEventListener("load", () => {
        if (current(session, revision)) paintBlinkCaption(session);
      }, { once: true });
    } else {
      media.controls = true;
      media.playsInline = true;
    }
    media.addEventListener("error", () => {
      if (current(session, revision) && !session.sending) reset(session, "This file can’t be previewed. Try another file.");
    });
    media.src = session.url;
    session.preview.replaceChildren(media);
    session.preview.hidden = false;
    mode(session, "review");
    session.reset.focus({ preventScroll: true });
  }

  async function choose(session, file) {
    if (!file || !current(session) || session.choose.hidden) return;
    if (!file.size || file.size > maxBytes) return reset(session, "Choose a file up to 3 MB.");
    const type = mime(file.type);
    const photo = ["image/jpeg", "image/png", "image/webp"].includes(type);
    if (!photo && !videoTypes.includes(type)) return reset(session, "Choose a JPEG, PNG, WebP, MP4 or WebM file.");
    const revision = ++session.revision;
    releaseMedia(session);
    mode(session, "preparing", "Preparing preview…");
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


  function watchDevice(session, stream) {
    const revision = session.revision;
    stream.getTracks().forEach(track => track.addEventListener("ended", () => {
      if (current(session, revision) && session.stream === stream) {
        reset(session, "Device disconnected. Try again or choose a file.");
      }
    }, { once: true }));
  }

  async function startCamera(session) {
    if (!current(session) || session.sending) return;
    const revision = ++session.revision;
    releaseMedia(session);
    mode(session, "starting", "Starting camera…");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
      });
      if (!current(session, revision)) return stopTracks(stream);
      session.stream = stream;
      watchDevice(session, stream);
      session.camera.hidden = false;
      session.camera.srcObject = stream;
      await session.camera.play();
      if (!current(session, revision)) return;
      mode(session, "camera");
      session.capture.focus({ preventScroll: true });
    } catch {
      if (current(session, revision)) reset(session, "Camera unavailable. Allow camera access or choose a file.");
    }
  }

  async function capture(session) {
    if (!current(session) || session.dialog.dataset.mode !== "camera") return;
    const revision = ++session.revision;
    mode(session, "preparing", "Preparing preview…");
    try {
      const { camera } = session;
      const photo = jpegFrom(camera, camera.videoWidth, camera.videoHeight);
      stopDevices(session);
      const jpeg = await photo;
      if (current(session, revision)) review(session, jpeg);
    } catch {
      if (current(session, revision)) reset(session, "Capture failed. Try again or choose a file.");
    }
  }

  function stopRecording(session) {
    if (!current(session)) return;
    if (session.dialog.dataset.mode === "microphone") {
      // A release while the permission sheet is open must never start recording later.
      session.micRequest = null;
      mode(session, "camera", "Hold again after allowing microphone access.");
      return;
    }
    if (session.recorder?.state !== "recording") return;
    session.recorder.stop();
    stopDevices(session);
    mode(session, "preparing", "Preparing preview…");
  }

  async function startRecording(session) {
    if (!current(session)) return;
    const revision = session.revision;
    const mimeType = window.MediaRecorder?.isTypeSupported && ["video/mp4;codecs=avc1.42001f,mp4a.40.2", "video/webm;codecs=vp8,opus", ...videoTypes]
      .find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) return mode(session, "camera", "Video recording unavailable. Take a photo or choose a file.");
    const request = session.micRequest = {};
    mode(session, "microphone", "Starting microphone…");
    let mic;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!current(session, revision) || session.micRequest !== request) return stopTracks(mic);
      const audio = mic.getAudioTracks()[0];
      if (!audio) throw new Error("No microphone");
      session.stream.addTrack(audio);
      audio.addEventListener("ended", () => {
        if (current(session, revision) && session.stream) stopRecording(session);
      }, { once: true });
      record(session, revision, mimeType);
    } catch {
      stopTracks(mic);
      if (!current(session, revision) || session.micRequest !== request) return;
      if (mic) reset(session, "Recording failed. Try again or choose a file.");
      else mode(session, "camera", "Allow microphone access to record video.");
    }
  }

  function record(session, revision, mimeType) {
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
    mode(session, "recording");
    const update = () => {
      const elapsed = Math.min(maxSeconds, (performance.now() - start) / 1000);
      session.capture.style.setProperty("--record-progress", 100 - elapsed * 100 / maxSeconds);
      const value = "0:" + String(Math.floor(elapsed)).padStart(2, "0") + " / 0:12";
      if (session.status.textContent !== value) session.status.textContent = value;
    };
    update();
    session.ticker = setInterval(update, 80);
  }

  async function submit(session) {
    if (!current(session) || !session.file || session.sending) return;
    session.sending = true;
    const controls = [session.cancel, session.reset, session.send, session.edit, session.caption];
    controls.forEach(control => { control.disabled = true; });
    session.preview.querySelector("video")?.pause();
    session.status.textContent = "Sending Blink…";
    try {
      const file = await prepareBlinkFile(session);
      if (!current(session)) return;
      if (file.size > maxBytes) {
        session.status.textContent = "This Blink exceeds 3 MB. Try a smaller photo.";
        return;
      }
      await send(session.context, file);
      if (current(session)) close({ focus: true });
    } catch {
      if (!current(session)) return;
      session.status.textContent = "Couldn’t send this Blink. Try again.";
    } finally {
      if (current(session)) {
        session.sending = false;
        controls.forEach(control => { control.disabled = false; });
        session.send.focus({ preventScroll: true });
      }
    }
  }

  function open(context) {
    if (!isCurrent(context) || active?.sending) return;
    close();
    const dialog = document.createElement("dialog");
    dialog.className = "dashboard-chat-blink-composer";
    dialog.setAttribute("aria-labelledby", "chatBlinkTitle");
    dialog.innerHTML = markup;
    const session = { context, dialog, revision: 0 };
    for (const key of ["choose", "input", "camera", "preview", "status", "cancel", "reset", "capture",
      "retry", "send", "recipient", "edit", "caption"]) {
      session[key] = dialog.querySelector(`[data-dashboard-chat-blink-${key}]`);
    }
    active = session;
    if (context.recipientName) {
      session.recipient.textContent = "To " + context.recipientName;
      session.recipient.hidden = false;
    }
    session.shutter = bindBlinkShutter(session.capture, {
      ready: () => current(session) && dialog.dataset.mode === "camera",
      photo: () => capture(session), start: () => startRecording(session), stop: () => stopRecording(session),
    });
    session.choose.addEventListener("click", () => session.input.click());
    session.input.addEventListener("change", () => {
      const file = session.input.files[0];
      session.input.value = "";
      void choose(session, file);
    });
    session.reset.addEventListener("click", () => startCamera(session));
    session.retry.addEventListener("click", () => startCamera(session));
    session.edit.addEventListener("click", () => {
      session.caption.hidden = !session.caption.hidden;
      session.edit.setAttribute("aria-expanded", String(!session.caption.hidden));
      if (!session.caption.hidden) session.caption.focus();
    });
    session.caption.addEventListener("input", () => {
      session.captionFile = null;
      paintBlinkCaption(session);
    });
    session.caption.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        session.edit.click();
        session.edit.focus();
      }
    });
    session.send.addEventListener("click", () => submit(session));
    session.cancel.addEventListener("click", () => close({ focus: true }));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!session.sending && current(session)) close({ focus: true });
    });
    dialog.addEventListener("close", () => { if (active === session) close(); });
    document.body.append(dialog);
    dialog.showModal();
    void startCamera(session);
  }

  window.addEventListener("pagehide", () => close());
  window.addEventListener("blur", () => active?.shutter.interrupt());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || !active) return;
    if (active.recorder) stopRecording(active);
    else if (active.stream || active.dialog.dataset.mode === "starting") reset(active, "Camera paused.");
  });
  return { open, close, sync() { if (active) current(active); } };
}
