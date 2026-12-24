import { startCapture, decodeSpeech } from "./voice-capture.mjs";
import { createSpeechStream } from "./voice-stream.mjs";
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
  const engine = voiceEngine(view, { reflection: true });
  const events = new view.AbortController();
  const supported = view.navigator.mediaDevices?.getUserMedia && view.MediaRecorder &&
    view.Worker && view.OfflineAudioContext && view.WebAssembly && view.crypto?.subtle;
  // A warm-up can only read verified local weights. It must not ask for the
  // mic, block editing, or trigger a network download when the dialog opens.
  let warmup;
  function warm() {
    const controller = new view.AbortController();
    const ready = engine.prepare(false, controller.signal).catch(() => null);
    warmup = { controller, ready };
  }
  if (supported && !doc.hidden) warm();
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
    warmup?.controller?.abort();
    warmup = null;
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
    reset(engine.previousModel
      ? "Used previous offline voice support. Check the text before saving."
      : "Check the text before saving. Only the text is saved.");
    field.focus({ preventScroll: true });
  }

  async function prepare(task, download) {
    const cached = await warmup?.ready;
    if (!current(task)) return false;
    if (!download && cached != null) return cached;
    warmup = null;
    const ready = await engine.prepare(download, task.signal, mb => {
      if (current(task)) status.textContent = "Preparing voice input · " + mb + " of 189 MB";
    });
    if (ready && current(task)) warmup = { ready: Promise.resolve(true) };
    return ready;
  }

  function transcribe(task, samples) {
    return engine.transcribe(samples, task.signal, {
      mixedFootball: true,
      onPart(part, total) {
        if (current(task) && stage === "transcribing") {
          status.textContent = "Transcribing on this device… " + part + " / " + total;
        }
      },
    });
  }

  async function convert(task, download = false) {
    display("loading", "Preparing transcription…");
    retry.hidden = false;
    try {
      const samples = await decodeSpeech(view, clip);
      if (!current(task)) return;
      const ready = await prepare(task, download);
      if (!current(task)) return;
      if (!ready) {
        retry.hidden = true;
        return reset("Download Swedish and English voice support (about 189 MB) to transcribe this recording. Audio stays on this device.", "setup");
      }
      display("transcribing", "Transcribing on this device…");
      const streamed = await task.stream?.finish(samples);
      if (!current(task)) return;
      // A failed speculative pass retires its worker before any full retry.
      if (!warmup && !await prepare(task, false)) throw new Error("Voice unavailable.");
      if (!current(task)) return;
      const words = streamed ?? await transcribe(task, samples);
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
      if (current(task)) interrupt("No recording captured. Check your microphone and try again.");
    }
  }

  async function record(task) {
    audio.pause();
    display("request", "Allow microphone access to start.");
    try {
      // Both paths share a single microphone. The recorder retains the whole
      // clip in memory in case streaming is unavailable or interrupted.
      if (!warmup) warm();
      task.stream = createSpeechStream(view, {
        signal: task.signal,
        transcribe: async samples => {
          if (!await warmup?.ready || !current(task)) return null;
          try {
            return await transcribe(task, samples);
          } catch {
            // A timed-out worker must never post into a later request.
            if (current(task)) {
              warmup = null;
              engine.clear();
            }
            return null;
          }
        },
      });
      task.capture = await startCapture(view, {
        signal: task.signal, onEnded: () => stop(task), onStream: task.stream?.attach,
      });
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
