import { startCapture, decodeSpeech } from "./voice-capture.mjs";
import { voiceEngine } from "./voice-engine.mjs";

const limit = 120;
const unsupported = "Recording is unavailable in this browser. Try another browser or type your reflection.";

export function bindVoice(dialog) {
  const doc = dialog.ownerDocument;
  const view = doc.defaultView;
  const form = dialog.querySelector("form");
  const field = form.elements.observation;
  const control = form.querySelector("[data-dictate]");
  const status = form.querySelector("[data-speech-status]");
  const setup = form.querySelector("[data-speech-setup]");
  const audio = form.querySelector("audio");
  const retry = form.querySelector("[data-speech-retry]");
  const remove = form.querySelector("[data-speech-clear]");
  const engine = voiceEngine(view);
  const events = new view.AbortController();
  const supported = view.navigator.mediaDevices?.getUserMedia && view.MediaRecorder &&
    view.Worker && view.OfflineAudioContext && view.WebAssembly && view.crypto?.subtle;
  let session;
  let clip;
  let timer;
  let deadline;
  let stage = "idle";
  const current = task => session === task && dialog.open && dialog.isConnected && !task.signal.aborted;
  const busy = () => Boolean(session);

  function display(next, message = "") {
    stage = next;
    const recording = stage === "recording";
    control.dataset.state = stage;
    control.querySelector("span").textContent = recording ? "Stop" : busy() ? "Cancel voice" : "Record";
    control.disabled = stage === "stopping" || stage === "setup";
    setup.hidden = stage !== "setup";
    status.textContent = message;
    status.parentElement.hidden = !message;
    remove.disabled = retry.disabled = busy();
    for (const button of form.querySelectorAll('[type=submit], [data-sr-action="attach"]')) button.disabled = busy();
  }

  function releaseClip() {
    if (!clip) return;
    audio.pause();
    view.URL.revokeObjectURL(audio.src);
    audio.removeAttribute("src");
    audio.load();
    audio.parentElement.hidden = retry.hidden = true;
    clip = null;
  }

  function clearTimers() {
    view.clearInterval(timer);
    view.clearTimeout(deadline);
  }

  function reset(message, next = "idle") {
    clearTimers();
    session?.abort();
    session = null;
    display(next, message);
  }

  function interrupt(message) {
    engine.clear();
    if ((stage === "transcribing" || stage === "loading") && clip) retry.hidden = false;
    reset(message);
  }

  function append(words) {
    if (!words) return reset("No speech detected. Replay the recording or try again.");
    const value = field.value + (field.value && !/\s$/.test(field.value) ? "\n" : "") + words;
    if (value.length > field.maxLength) return reset("Text limit reached. Shorten your reflection, then retry.");
    field.value = value;
    field.dispatchEvent(new view.Event("input", { bubbles: true }));
    retry.hidden = true;
    reset("Check the text before saving. Only the text is saved.");
    field.focus({ preventScroll: true });
  }

  async function convert(task, download = false) {
    display("loading", "Preparing transcription…");
    retry.hidden = false;
    try {
      const samples = await decodeSpeech(view, clip);
      if (!current(task)) return;
      const ready = await engine.prepare(download, task.signal, mb => {
        if (current(task)) status.textContent = "Preparing voice input · " + mb + " of 101 MB";
      });
      if (!current(task)) return;
      if (!ready) {
        retry.hidden = true;
        return reset("Download voice support (101 MB) to transcribe this recording. Audio stays on this device.", "setup");
      }
      display("transcribing", "Transcribing on this device…");
      const words = await engine.transcribe(samples, task.signal, {
        mixedFootball: true,
        onPart(part, total) {
          if (current(task)) status.textContent = "Transcribing on this device… " + part + " / " + total;
        },
      });
      if (current(task)) append(words);
    } catch {
      if (current(task)) interrupt("Could not transcribe. Check your recording and connection, then retry.");
    }
  }

  async function stop(task) {
    if (!current(task) || stage !== "recording") return;
    clearTimers();
    display("stopping", "Finishing recording…");
    try {
      const recording = await task.capture.stop();
      if (!current(task)) return;
      releaseClip();
      clip = recording;
      audio.src = view.URL.createObjectURL(clip);
      audio.parentElement.hidden = false;
      await convert(task);
    } catch {
      if (current(task)) reset("No recording captured. Check your microphone and try again.");
    }
  }

  async function record(task) {
    audio.pause();
    display("request", "Allow microphone access to start.");
    try {
      task.capture = await startCapture(view, { signal: task.signal, onEnded: () => stop(task) });
      if (!current(task)) return;
      const start = view.performance.now();
      const tick = () => {
        const s = Math.min(limit, Math.floor((view.performance.now() - start) / 1000));
        control.querySelector("span").textContent = "Stop " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
      };
      display("recording", "Recording on this device · Up to 2 minutes");
      tick();
      timer = view.setInterval(tick, 1000);
      deadline = view.setTimeout(() => stop(task), limit * 1000);
    } catch (error) {
      if (current(task)) reset(error.name === "NotAllowedError"
        ? "Allow microphone access in your browser, then try again."
        : "Could not start recording. Check your microphone and try again.");
    }
  }

  function begin(action) {
    if (busy() || doc.hidden || !dialog.open || form.inert) return;
    if (!supported) return display("idle", unsupported);
    const task = new view.AbortController();
    session = task;
    // Capture the first words immediately, even when the model is not cached.
    if (action === "record") return record(task);
    return convert(task, action === "download");
  }

  control.addEventListener("click", () => {
    if (stage === "recording") return stop(session);
    if (busy()) return interrupt("Voice input cancelled.");
    if (clip && !retry.hidden && !view.confirm("Replace this unsaved recording?")) return;
    begin("record");
  });
  setup.addEventListener("click", () => begin("download"));
  retry.addEventListener("click", () => begin("retry"));
  remove.addEventListener("click", () => { releaseClip(); reset(""); });

  function hide() {
    audio.pause();
    if (stage === "recording") stop(session);
    else if (stage === "loading" || stage === "request") interrupt("Voice input stopped. Try again.");
  }
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) hide(); }, { signal: events.signal });
  function clearAudio() {
    interrupt("");
    releaseClip();
  }
  view.addEventListener("pagehide", clearAudio, { signal: events.signal });
  function close() {
    events.abort();
    clearAudio();
  }
  return { close, busy, hasDraft: () => Boolean(clip) || stage === "recording" || stage === "stopping" };
}
