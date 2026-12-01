const maximumDurationMs = 2 * 60 * 1000;
const extensionsByMimeType = new Map([
  ["audio/webm", "webm"],
  ["audio/mp4", "m4a"],
  ["audio/ogg", "ogg"],
]);

const recorderMarkup = `
  <header><h2 id="dashboardChatVoiceTitle">Voice message</h2></header>
  <div class="dashboard-chat-voice-content">
    <p role="status" data-dashboard-chat-voice-status>Requesting microphone access…</p>
    <div class="dashboard-chat-voice-timer" role="timer" aria-label="Recording time" data-dashboard-chat-voice-timer hidden>0:00</div>
    <audio controls aria-label="Recorded voice message" data-dashboard-chat-voice-audio hidden></audio>
  </div>
  <footer>
    <button type="button" data-dashboard-chat-voice-cancel>Cancel</button>
    <button type="button" data-dashboard-chat-voice-stop hidden>Stop recording</button>
    <button type="button" data-dashboard-chat-voice-add hidden>Add recording</button>
  </footer>
`;

function canonicalMimeType(value) {
  return String(value || "").split(";")[0].trim().toLowerCase();
}

function microphoneErrorMessage(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Microphone access was denied. Check your browser settings and try again.";
  }
  return "The microphone is unavailable. Check your microphone and try again.";
}

export function createDashboardChatVoiceRecorder({
  win = window,
  documentRef = document,
  isContextCurrent = () => true,
  onFile = () => {},
  onUnavailable = () => {},
} = {}) {
  let active = null;

  function getSupportedMimeType() {
    if (win.isSecureContext === false || typeof win.navigator?.mediaDevices?.getUserMedia !== "function") return "";
    const Recorder = win.MediaRecorder;
    if (typeof Recorder !== "function" || typeof Recorder.isTypeSupported !== "function") return "";
    return Array.from(extensionsByMimeType.keys()).find((mimeType) => Recorder.isTypeSupported(mimeType)) || "";
  }

  function isSupported() {
    return Boolean(getSupportedMimeType());
  }

  function stopStream(stream) {
    stream?.getTracks().forEach((track) => track.stop());
  }

  function releaseStream(session) {
    const stream = session.stream;
    session.stream = null;
    stopStream(stream);
  }

  function clearRecordingTimers(session) {
    win.clearInterval(session.timerId);
    win.clearTimeout(session.limitId);
  }

  function close({ focus = true } = {}) {
    const session = active;
    if (!session) return;

    active = null;
    clearRecordingTimers(session);
    try {
      if (session.recorder && session.recorder.state !== "inactive") session.recorder.stop();
    } catch {
      // A recorder can stop independently as the device disconnects.
    }
    releaseStream(session);
    if (session.previewUrl) {
      session.audio.pause();
      session.audio.removeAttribute("src");
      win.URL.revokeObjectURL(session.previewUrl);
    }

    if (session.dialog.open) session.dialog.close();
    session.dialog.remove();
    if (focus && isContextCurrent(session.context) && session.restoreFocusTo?.isConnected) {
      session.restoreFocusTo.focus({ preventScroll: true });
    }
  }

  function fail(session, message) {
    if (active !== session) return;
    const contextIsCurrent = isContextCurrent(session.context);
    close({ focus: contextIsCurrent });
    if (contextIsCurrent) onUnavailable(message, session.context);
  }

  function updateTimer(session) {
    const seconds = Math.floor(Math.min(maximumDurationMs, Math.max(0, Date.now() - session.startedAt)) / 1000);
    session.timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function stopRecording(session) {
    if (active !== session || !session.recorder || session.recorder.state === "inactive") return;
    clearRecordingTimers(session);
    updateTimer(session);
    session.stopButton.disabled = true;
    session.status.textContent = "Preparing recording…";
    try {
      session.recorder.stop();
    } catch {
      fail(session, "The recording could not be saved. Try again.");
    } finally {
      releaseStream(session);
    }
  }

  function showRecording(session) {
    clearRecordingTimers(session);
    releaseStream(session);
    if (active !== session) return;
    if (!isContextCurrent(session.context)) {
      close({ focus: false });
      return;
    }

    const detectedType = session.chunks.find((part) => part.type)?.type || session.recorder.mimeType || session.mimeType;
    const mimeType = canonicalMimeType(detectedType);
    const extension = extensionsByMimeType.get(mimeType);
    if (!extension || !session.chunks.length) {
      fail(session, "No recording was available. Try again.");
      return;
    }

    try {
      session.recording = new win.File(session.chunks, `Voice message.${extension}`, { type: mimeType });
      session.previewUrl = win.URL.createObjectURL(session.recording);
      session.audio.src = session.previewUrl;
    } catch {
      fail(session, "The recording could not be played. Try again.");
      return;
    }

    const moveFocus = documentRef.activeElement === session.stopButton || !session.dialog.contains(documentRef.activeElement);
    session.status.textContent = "Listen to your recording.";
    session.timer.hidden = true;
    session.audio.hidden = false;
    session.stopButton.hidden = true;
    session.addButton.hidden = false;
    if (moveFocus) session.addButton.focus({ preventScroll: true });
  }

  async function open(context) {
    const restoreFocusTo = active?.restoreFocusTo || documentRef.activeElement;
    close({ focus: false });
    if (!isContextCurrent(context)) return false;

    const mimeType = getSupportedMimeType();
    if (!mimeType) {
      onUnavailable("Voice recording is unavailable in this browser.", context);
      return false;
    }

    const dialog = documentRef.createElement("dialog");
    dialog.className = "dashboard-chat-voice-dialog";
    dialog.setAttribute("aria-labelledby", "dashboardChatVoiceTitle");
    dialog.innerHTML = recorderMarkup;
    const session = {
      context,
      dialog,
      mimeType,
      restoreFocusTo,
      status: dialog.querySelector("[data-dashboard-chat-voice-status]"),
      timer: dialog.querySelector("[data-dashboard-chat-voice-timer]"),
      audio: dialog.querySelector("[data-dashboard-chat-voice-audio]"),
      stopButton: dialog.querySelector("[data-dashboard-chat-voice-stop]"),
      addButton: dialog.querySelector("[data-dashboard-chat-voice-add]"),
      stream: null,
      recorder: null,
      chunks: [],
      recording: null,
      previewUrl: "",
      timerId: 0,
      limitId: 0,
    };
    active = session;

    const cancelButton = dialog.querySelector("[data-dashboard-chat-voice-cancel]");
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (active === session) close();
    });
    dialog.addEventListener("close", () => {
      if (active === session) close();
    });
    cancelButton.addEventListener("click", () => close());
    session.stopButton.addEventListener("click", () => stopRecording(session));
    session.addButton.addEventListener("click", () => {
      if (active !== session || !isContextCurrent(context) || !session.recording) return;
      close({ focus: false });
      onFile(session.recording, context);
    });

    try {
      documentRef.body.append(dialog);
      dialog.showModal();
      cancelButton.focus({ preventScroll: true });
      const stream = await win.navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (active !== session || !isContextCurrent(context)) {
        stopStream(stream);
        if (active === session) close({ focus: false });
        return false;
      }

      session.stream = stream;
      const recorder = new win.MediaRecorder(stream, { mimeType });
      session.recorder = recorder;
      recorder.addEventListener("dataavailable", (event) => {
        if (active === session && event.data.size > 0) session.chunks.push(event.data);
      });
      recorder.addEventListener("stop", () => showRecording(session), { once: true });
      recorder.addEventListener("error", () => fail(session, "The recording was interrupted. Try again."), { once: true });
      recorder.start();
      if (active !== session) return false;
    } catch (error) {
      fail(session, microphoneErrorMessage(error));
      return false;
    }

    session.startedAt = Date.now();
    session.status.textContent = "Recording…";
    session.timer.hidden = false;
    session.stopButton.hidden = false;
    if (documentRef.activeElement === cancelButton) session.stopButton.focus({ preventScroll: true });
    session.timerId = win.setInterval(() => updateTimer(session), 250);
    session.limitId = win.setTimeout(() => stopRecording(session), maximumDurationMs);
    return true;
  }

  win.addEventListener("pagehide", () => close({ focus: false }));

  return {
    isSupported,
    open,
    close,
    sync() {
      if (active && !isContextCurrent(active.context)) close({ focus: false });
    },
  };
}
