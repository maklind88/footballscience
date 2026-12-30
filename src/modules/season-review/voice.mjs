import { startCapture, hasClipSpace } from "./voice-capture.mjs";
import { createSpeechStream } from "./voice-stream.mjs";
import { voiceEngine } from "./voice-engine.mjs";
import { playback, recordingParts } from "./voice-clips.mjs";

// One recorder per editor. Only the verified language files are shared.
export function bindVoice(dialog, conversation) {
  const doc = dialog.ownerDocument;
  const view = doc.defaultView;
  const form = dialog.querySelector("form");
  const root = conversation?.panel || form;
  const field = conversation?.transcript || form.elements.observation;
  const limit = conversation ? 90 * 60 : 120;
  const control = root.querySelector("[data-dictate]");
  const status = root.querySelector("[data-speech-status]");
  const setup = root.querySelector("[data-speech-setup]");
  const retry = root.querySelector("[data-speech-retry]");
  const remove = root.querySelector("[data-speech-clear]");
  const player = playback(view, root);
  const live = root.querySelector("[data-speech-live]");
  const line = root.querySelector("[data-speech-text]");
  const toggle = root.querySelector("[data-speech-toggle]");
  toggle.addEventListener("click", () => {
    line.hidden = !line.hidden;
    toggle.setAttribute("aria-expanded", String(!line.hidden));
    toggle.textContent = line.hidden ? "Show" : "Hide";
    if (!line.hidden) line.scrollTop = line.scrollHeight;
  });
  // Ordinary browsers keep their existing per-editor model profiles.
  const engine = voiceEngine(view, { reflection: true, accurate: !conversation });
  const modelSize = conversation ? "189 MB" : "476 MB";
  const events = new view.AbortController();
  const supported = view.navigator.mediaDevices?.getUserMedia && view.MediaRecorder &&
    view.Worker && view.OfflineAudioContext && view.WebAssembly && view.crypto?.subtle;
  let warmup, session, timer, deadline;
  let stage = "idle";
  const current = task => session === task && !task.signal.aborted &&
    (conversation ? conversation.isCurrent() : dialog.open && dialog.isConnected);
  const busy = () => Boolean(session);

  // Warm-up only reads verified local weights. SDP waits for consent.
  function warm() {
    const controller = new view.AbortController();
    const ready = engine.prepare(false, controller.signal).catch(() => null);
    warmup = { controller, ready };
  }

  function clearDraft() {
    live.hidden = true;
    line.textContent = "";
  }

  function display(next, message = "") {
    stage = next;
    // Keep the read-only Live draft in place until the Mac result is
    // ready. It never becomes a form value, even if processing fails.
    const finishing = engine.native && !doc.hidden && session && current(session) &&
      ["stopping", "loading", "transcribing"].includes(stage);
    if (stage !== "recording" && !finishing) clearDraft();
    control.dataset.state = stage;
    control.querySelector("span").textContent = stage === "recording" ? "Stop" : busy() ? "Cancel voice" : "Record";
    control.disabled = stage === "stopping" || stage === "setup";
    setup.hidden = stage !== "setup";
    status.textContent = message;
    status.parentElement.hidden = !message;
    remove.disabled = retry.disabled = busy();
    if (conversation) conversation.onStage(stage, busy());
    else for (const button of form.querySelectorAll('[type=submit], [data-sr-action="attach"]')) button.disabled = busy();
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

  function clearEngine() {
    warmup?.controller?.abort();
    warmup = null;
    engine.clear();
  }

  function interrupt(message) {
    clearEngine();
    if ((stage === "transcribing" || stage === "loading") && player.recording) retry.hidden = false;
    reset(message);
  }

  function append(words) {
    if (!words) {
      conversation?.warn("No speech captured in the latest recording. Check your notes before saving.");
      player.recording.retryEmpty();
      retry.hidden = Boolean(conversation);
      return reset("No speech detected. Replay the recording or try again.");
    }
    const value = field.value + (field.value && !/\s$/.test(field.value) ? "\n" : "") + words;
    if (value.length > field.maxLength) return reset("Text limit reached. Shorten the text, then retry.");
    field.value = value;
    field.dispatchEvent(new view.Event("input", { bubbles: true }));
    retry.hidden = true;
    reset(engine.previousModel
      ? "Used previous offline voice support. Check the text before saving."
      : conversation ? "Ready for review" : "Check the text before saving. Only the text is saved.");
    if (!conversation) field.focus({ preventScroll: true });
  }

  async function prepare(task, download) {
    const cached = await warmup?.ready;
    if (!current(task)) return false;
    if (!download && cached != null) return cached;
    warmup = null;
    const ready = await engine.prepare(download, task.signal, mb => {
      if (current(task)) status.textContent = (stage === "recording" ? "Recording · " : "Preparing voice input · ") + mb + " of " + modelSize;
    });
    if (ready && current(task)) warmup = { ready: Promise.resolve(true) };
    return ready;
  }

  function transcribe(task, samples) {
    return engine.transcribe(samples, task.signal, {
      mixedFootball: true,
      onPart(part, total) {
        if (current(task) && stage === "transcribing" && player.recording.length === 1) {
          status.textContent = "Transcribing on this device… " + part + " / " + total;
        }
      },
    });
  }

  // The worker has one reply handler. Serialize previews, complete phrases,
  // clip rollovers and fallback decoding through that same handler.
  function run(task, action) {
    const work = (task.work ?? Promise.resolve()).then(async () => {
      task.signal.throwIfAborted();
      if (!warmup && !await prepare(task, false)) throw new Error("Voice unavailable.");
      task.signal.throwIfAborted();
      return action();
    });
    task.work = work.catch(() => { if (current(task)) clearEngine(); });
    return work;
  }

  function show(task, part, stable, draft = "") {
    if (!current(task) || stage !== "recording") return;
    task.lines[part] = [stable, draft].filter(Boolean).join(" ");
    const text = task.lines.filter(Boolean).join("\n");
    if (!text) return;
    live.hidden = false;
    // Only a short rolling excerpt is displayed. Never write provisional
    // words to the user's editable text, storage, or a named control.
    line.textContent = text.length > 600 ? "…" + text.slice(-600) : text;
    if (!line.hidden) line.scrollTop = line.scrollHeight;
    conversation?.onText?.(text);
  }

  async function recognize(task, samples, part) {
    const streamed = await task.stream?.finish(samples, part);
    task.signal.throwIfAborted();
    const text = streamed ?? await run(task, () => transcribe(task, samples));
    show(task, part, text);
    return text;
  }

  function delayedText(task) {
    if (!current(task) || stage !== "recording" || !task.ready) return;
    clearDraft();
    status.textContent = "Recording · Text after stop";
  }

  function listen(task) {
    task.lines = [];
    return createSpeechStream(view, {
      signal: task.signal, conversation: Boolean(conversation),
      ready: () => task.ready && current(task),
      native: () => engine.native,
      stopPreview: () => engine.stopPreview(),
      transcribe: samples => run(task, () => transcribe(task, samples)),
      waitForPreview: () => warmup?.ready,
      preview: (samples, update, valid) => run(task, () =>
        valid() ? engine.preview(samples, task.signal, update) : null),
      onText: (part, stable, draft) => show(task, part, stable, draft),
      onUnavailable: () => delayedText(task),
    });
  }

  async function convert(task, download = false) {
    display("loading", "Preparing transcription…");
    retry.hidden = false;
    try {
      await task.pending;
      await task.install;
      if (!current(task)) return;
      const ready = await prepare(task, download);
      if (!current(task)) return;
      if (!ready) {
        retry.hidden = true;
        return reset("Download Swedish and English voice support (about " + modelSize + ") to transcribe this recording. Audio stays on this device.", "setup");
      }
      display("transcribing", "Transcribing on this device…");
      const words = await player.recording.read(task.signal, (samples, part) =>
        recognize(task, samples, part), (part, total) => {
        if (total > 1) status.textContent = "Transcribing on this device… " + part + " / " + total;
      });
      // A silent decoded clip may have skipped recognize() while the
      // worklet still had a result in flight. Drain before reusing its worker.
      await task.work;
      if (current(task)) append(words);
    } catch {
      if (current(task)) interrupt("Could not transcribe. Check your recording and connection, then retry.");
    }
  }

  // A new device can opt into local voice support while the recorder
  // keeps running. Finish waits on the same load, never starts a second one.
  function offerSupport(task) {
    if (!current(task) || stage !== "recording") return;
    setup.hidden = false;
    status.textContent = "Recording · Live draft needs " + modelSize;
  }

  function duringRecording(task) {
    if (setup.hidden || task.install) return;
    setup.hidden = true;
    status.textContent = "Recording · Preparing live draft…";
    task.install = prepare(task, true).catch(() => false).then(ready => {
      if (!current(task)) return;
      task.ready = ready;
      task.install = null;
      if (stage !== "recording") return;
      if (!ready) offerSupport(task);
      else if (task.stream.available) status.textContent = "Recording";
      else delayedText(task);
    });
  }

  // Long meetings use independently playable clips instead of keeping the
  // full conversation in PCM. Process them in order while the coach speaks.
  function segment(task, blob) {
    if (!current(task)) return;
    task.parts.add(blob);
    task.pending = task.pending.then(async () => {
      await task.install;
      if (!await warmup?.ready || !current(task)) return;
      await task.parts.read(task.signal, (samples, part) => recognize(task, samples, part));
    }).catch(() => {
      // The unprocessed clip can be retried from its original audio on Stop.
      if (current(task)) clearEngine();
    });
  }

  async function finishCapture(task, warning) {
    clearTimers();
    task.stream.seal();
    engine.stopPreview();
    display("stopping", "Finishing recording…");
    try {
      task.parts.add(await task.capture.stop());
    } catch {
      warning = "Recording interrupted. Check for missing words.";
    }
    if (!current(task)) return;
    if (warning) conversation?.warn(warning);
    if (!task.parts.length) return interrupt("No recording captured. Check your microphone and try again.");
    player.set(task.parts, Boolean(conversation && retry.hidden));
    await convert(task);
  }

  function stop(warning) {
    if (stage === "recording") session.finishing = finishCapture(session, warning);
    return session?.finishing;
  }

  async function record(task) {
    player.pause();
    display("request", "Allow microphone access to start.");
    try {
      if (conversation && !warmup) warm();
      task.parts = recordingParts(view);
      task.pending = Promise.resolve();
      task.stream = listen(task);
      task.capture = await startCapture(view, {
        primed: engine.canUseNative && task.stream.prime(),
        retainedBytes: conversation && retry.hidden ? player.bytes : 0,
        signal: task.signal, onEnded: () => stop("Recording interrupted. Check for missing words."),
        onStream: task.stream.attach, onRotate: task.stream.rotate,
        onSegment: conversation ? blob => segment(task, blob) : undefined,
      });
      if (!current(task)) return;
      // Never allocate the larger recognizer for someone typing a note.
      if (!warmup) warm();
      warmup.ready.then(ready => {
        if (!current(task)) return;
        task.ready = ready;
        if (ready === false) offerSupport(task);
        else if (!task.stream.available) delayedText(task);
      });
      const start = view.performance.now();
      const tick = () => {
        const s = Math.min(limit, Math.floor((view.performance.now() - start) / 1000));
        control.querySelector("span").textContent = "Stop " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
      };
      display("recording", conversation ? "Recording" : "Recording on this device · Up to 2 minutes");
      tick();
      timer = view.setInterval(tick, 1000);
      deadline = view.setTimeout(() => stop(conversation ? "90-minute limit reached. Check the transcript." : ""), limit * 1000);
    } catch (error) {
      if (current(task)) reset(error.name === "NotAllowedError"
        ? "Allow microphone access in your browser, then try again."
        : "Could not start recording. Check your microphone and try again.");
    }
  }

  function begin(action) {
    if (busy() || doc.hidden || !dialog.open || !root.isConnected || events.signal.aborted || form.inert) return;
    if (!supported) return display("idle", "Recording is unavailable in this browser. Try another browser or type instead.");
    const task = new view.AbortController();
    session = task;
    if (action === "record") return record(task);
    task.finishing = convert(task, action === "download");
  }

  control.addEventListener("click", () => {
    if (stage === "recording") return stop();
    if (busy()) return interrupt("Voice input cancelled.");
    if (player.recording && !retry.hidden && !view.confirm("Replace this unsaved recording?")) return;
    if (conversation && retry.hidden && !hasClipSpace(player.bytes)) {
      return display("idle", "Remove audio to record more. Your text will stay.");
    }
    if (conversation) return conversation.consent();
    begin("record");
  });
  setup.addEventListener("click", () => stage === "recording" ? duringRecording(session) : begin("download"));
  retry.addEventListener("click", () => begin("retry"));
  remove.addEventListener("click", () => { player.set(null); retry.hidden = true; reset(""); });

  function pause(warning) {
    clearDraft();
    player.pause();
    if (stage === "recording") stop(warning);
    else if (stage === "request" || (!conversation && stage === "loading")) interrupt("Voice input stopped. Try again.");
  }
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) pause("Listening stopped. Check for missing words."); }, { signal: events.signal });
  function clearAudio() {
    interrupt("");
    player.set(null);
    retry.hidden = true;
  }
  view.addEventListener("pagehide", clearAudio, { signal: events.signal });
  function close() {
    events.abort();
    clearAudio();
  }
  async function finish() {
    if (stage === "request") interrupt("");
    await stop();
    player.pause();
    if (stage === "setup") setup.focus();
    else if (!retry.hidden) retry.focus();
    return !busy() && stage !== "setup" && retry.hidden;
  }
  return {
    close, busy, pause, finish, record: () => begin("record"),
    hasDraft: () => Boolean(player.recording) || stage === "recording" || stage === "stopping",
  };
}
