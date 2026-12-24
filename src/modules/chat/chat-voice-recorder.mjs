import { createVoicePlayer, pauseChatVoice, voiceIcon, voicePlayerMarkup } from "./chat-voice-player.mjs";
import { measureVoice, voiceTime } from "./chat-voice-wave.mjs";

const maximumDurationMs = 2 * 60 * 1000;
const extensionsByMimeType = new Map([
  ["audio/webm", "webm"],
  ["audio/mp4", "m4a"],
  ["audio/ogg", "ogg"],
]);

const recorderMarkup = `
  <button type="button" class="chat-voice-control is-cancel" data-dashboard-chat-voice-cancel aria-label="Cancel" title="Discard recording">${voiceIcon("trash")}</button>
  <div class="chat-voice-live">
    <span role="status" data-dashboard-chat-voice-status>Starting…</span>
    <span class="chat-voice-clock" role="timer" aria-label="Recording time" hidden>0:00</span>
    <canvas aria-hidden="true"></canvas>
  </div>
  ${voicePlayerMarkup(true)}
  <button type="button" class="chat-voice-control is-stop" data-dashboard-chat-voice-stop hidden aria-label="Stop recording" title="Stop recording">${voiceIcon("stop")}</button>
  <button type="button" class="chat-voice-control is-retry" data-dashboard-chat-voice-retry hidden aria-label="Record again" title="Record again">${voiceIcon("retry")}</button>
  <button type="button" class="chat-voice-control is-add" data-dashboard-chat-voice-add hidden aria-label="Add recording" title="Add recording">${voiceIcon("check")}<span>Add recording</span></button>
  <span class="chat-voice-notice" role="alert" hidden></span>
`;

function microphoneErrorMessage(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Microphone blocked. Set Microphone to Allow in this site's browser settings.";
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
  let requesting = false;
  const getHost = () => documentRef.querySelector(".dashboard-chat-widget.is-open .dashboard-chat-voice-host");

  function getSupportedMimeType() {
    if (win.isSecureContext === false || typeof win.navigator?.mediaDevices?.getUserMedia !== "function") return "";
    const Recorder = win.MediaRecorder;
    if (typeof Recorder !== "function" || typeof Recorder.isTypeSupported !== "function") return "";
    return Array.from(extensionsByMimeType.keys()).find((type) => Recorder.isTypeSupported(type)) || "";
  }

  function releaseMicrophone(session) {
    win.clearTimeout(session.hintId);
    win.clearInterval(session.timerId);
    win.clearTimeout(session.limitId);
    session.meter?.stop();
    session.meter = null;
    session.stream?.getTracks().forEach(track => track.stop());
    session.stream = null;
  }

  function close({ focus = true } = {}) {
    const session = active;
    if (!session) return;
    active = null;
    try {
      if (session.recorder?.state === "recording") session.recorder.stop();
    } catch {
      // A recorder can stop independently as the device disconnects.
    }
    releaseMicrophone(session);
    session.player?.dispose();
    session.dialog.remove();
    if (focus && isContextCurrent(session.context)) {
      const target = session.restoreFocusTo?.isConnected ? session.restoreFocusTo :
        getHost()?.nextElementSibling?.querySelector("[data-dashboard-chat-record-voice]:not([hidden]), [data-dashboard-chat-input]");
      target?.focus({ preventScroll: true });
    }
  }

  function showPreview(session, message = "") {
    session.dialog.dataset.phase = "preview";
    session.status.textContent = "Listen to your recording.";
    session.notice.textContent = message;
    session.notice.hidden = !message;
    session.timer.hidden = session.stopButton.hidden = true;
    session.preview.hidden = session.retryButton.hidden = session.addButton.hidden = false;
    if (session.dialog.contains(documentRef.activeElement) && !documentRef.hidden) {
      session.preview.querySelector("[data-chat-voice-play]").focus({ preventScroll: true });
    }
  }

  function fail(session, message) {
    if (active !== session) return;
    const current = isContextCurrent(session.context);
    if (current && session.player) {
      releaseMicrophone(session);
      session.recorder = null;
      showPreview(session, `${message} Your previous recording is available.`);
      return;
    }
    close({ focus: current });
    if (current) onUnavailable(message, session.context);
  }

  function elapsed(session) {
    return Math.min(maximumDurationMs, Math.max(0, win.performance.now() - session.startedAt)) / 1000;
  }

  function stopRecording(session) {
    if (active !== session || session.recorder?.state !== "recording") return;
    session.duration = elapsed(session);
    session.stopButton.disabled = true;
    session.status.textContent = "Preparing…";
    try {
      session.recorder.stop();
    } catch {
      fail(session, "The recording could not be saved. Try again.");
    } finally {
      releaseMicrophone(session);
    }
  }

  function showRecording(session) {
    if (active !== session) return;
    releaseMicrophone(session);
    if (!isContextCurrent(session.context)) return close({ focus: false });
    const detectedType = session.chunks.find(part => part.type)?.type || session.recorder.mimeType || session.mimeType;
    const type = detectedType.split(";")[0].trim().toLowerCase();
    const extension = extensionsByMimeType.get(type);
    if (!extension || !session.chunks.length) return fail(session, "No recording was available. Try again.");
    try {
      const file = new win.File(session.chunks, `Voice message.${extension}`, { type });
      // Attach a new player only after a complete take. A failed retry keeps the old one.
      const template = documentRef.createElement("template");
      template.innerHTML = voicePlayerMarkup(true);
      const preview = template.content.firstElementChild;
      const player = createVoicePlayer(preview, file, {
        duration: session.duration || elapsed(session), levels: session.levels,
      });
      session.player?.dispose();
      session.preview.replaceWith(preview);
      Object.assign(session, { player, preview, file, recorder: null });
      showPreview(session);
    } catch {
      fail(session, "The recording could not be played. Try again.");
    }
  }

  function open(context, restoreFocusTo = documentRef.activeElement) {
    const host = getHost();
    if (!host || active || requesting || !isContextCurrent(context)) return false;
    const mimeType = getSupportedMimeType();
    if (!mimeType) {
      onUnavailable("Voice recording is unavailable in this browser.", context);
      return false;
    }
    const dialog = documentRef.createElement("div");
    dialog.className = "dashboard-chat-voice-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", "Voice message");
    dialog.innerHTML = recorderMarkup;
    const session = {
      context, dialog, mimeType, restoreFocusTo,
      status: dialog.querySelector("[data-dashboard-chat-voice-status]"),
      timer: dialog.querySelector('[role="timer"]'),
      canvas: dialog.querySelector(".chat-voice-live canvas"),
      preview: dialog.querySelector(".chat-voice-player"),
      notice: dialog.querySelector(".chat-voice-notice"),
      cancelButton: dialog.querySelector("[data-dashboard-chat-voice-cancel]"),
      retryButton: dialog.querySelector("[data-dashboard-chat-voice-retry]"),
      stopButton: dialog.querySelector("[data-dashboard-chat-voice-stop]"),
      addButton: dialog.querySelector("[data-dashboard-chat-voice-add]"),
    };
    active = session;
    session.cancelButton.addEventListener("click", () => close());
    session.retryButton.addEventListener("click", () => {
      if (active !== session || requesting || session.retryButton.hidden || !isContextCurrent(context)) return;
      void startRecording(session);
    });
    session.stopButton.addEventListener("click", () => stopRecording(session));
    session.addButton.addEventListener("click", () => {
      if (active !== session || session.addButton.hidden || !isContextCurrent(context) || !session.file) return;
      close({ focus: false });
      onFile(session.file, context);
    });
    host.append(dialog);
    return startRecording(session);
  }

  async function startRecording(session) {
    const { context, mimeType, cancelButton } = session;
    pauseChatVoice();
    session.chunks = [];
    session.duration = 0;
    session.preview.hidden = session.retryButton.hidden = session.addButton.hidden = session.notice.hidden = true;
    session.dialog.dataset.phase = "starting";
    session.status.textContent = "Starting…";
    session.hintId = win.setTimeout(() => {
      session.status.textContent = "Choose Allow for this site to remember access.";
    }, 1250);
    cancelButton.focus({ preventScroll: true });
    try {
      // Only the browser can persist a site grant. Never retain an open mic between takes.
      requesting = true;
      const stream = await win.navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      requesting = false;
      win.clearTimeout(session.hintId);
      if (active !== session || session.dialog.dataset.phase !== "starting" || !isContextCurrent(context) || documentRef.hidden || !session.dialog.getClientRects().length) {
        stream.getTracks().forEach(track => track.stop());
        if (active === session && session.dialog.dataset.phase === "starting") close({ focus: false });
        return false;
      }
      session.stream = stream;
      const recorder = new win.MediaRecorder(stream, { mimeType });
      session.recorder = recorder;
      recorder.addEventListener("dataavailable", event => {
        if (active === session && session.recorder === recorder && event.data.size > 0) session.chunks.push(event.data);
      });
      recorder.addEventListener("stop", () => {
        if (session.recorder === recorder) showRecording(session);
      }, { once: true });
      recorder.addEventListener("error", () => {
        if (session.recorder === recorder) fail(session, "The recording was interrupted. Try again.");
      }, { once: true });
      recorder.start();
      if (active !== session || session.recorder !== recorder) return false;
    } catch (error) {
      requesting = false;
      if (session.dialog.dataset.phase === "starting") fail(session, microphoneErrorMessage(error));
      return false;
    }
    session.startedAt = win.performance.now();
    session.dialog.dataset.phase = "recording";
    session.status.textContent = "Recording";
    session.timer.textContent = "0:00";
    session.timer.hidden = session.stopButton.disabled = session.stopButton.hidden = false;
    session.meter = measureVoice(win, session.stream, session.canvas);
    session.levels = session.meter.levels;
    if (documentRef.activeElement === cancelButton) session.stopButton.focus({ preventScroll: true });
    session.timerId = win.setInterval(() => { session.timer.textContent = voiceTime(elapsed(session)); }, 250);
    session.limitId = win.setTimeout(() => stopRecording(session), maximumDurationMs);
    return true;
  }

  // A covering dialog or another audio clip must never leave a hidden live mic.
  function interrupt() {
    if (!active) return;
    if (active.dialog.dataset.phase === "starting") {
      win.clearTimeout(active.hintId);
      if (active.player) showPreview(active);
      else close({ focus: false });
    } else stopRecording(active);
  }

  function sync() {
    if (!active) return;
    const host = getHost();
    if (!host || !isContextCurrent(active.context)) return close({ focus: false });
    if (!active.dialog.isConnected) host.append(active.dialog);
    if (documentRef.hidden || !active.dialog.getClientRects().length ||
        host.closest(".dashboard-chat-widget")?.querySelector('[aria-modal="true"]')) {
      pauseChatVoice();
      interrupt();
    }
  }

  win.addEventListener("pagehide", () => close({ focus: false }));
  documentRef.addEventListener("visibilitychange", sync);
  win.addEventListener("resize", sync);

  return {
    isSupported: () => Boolean(getSupportedMimeType()),
    open, close, sync, interrupt,
  };
}
