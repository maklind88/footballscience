import { taggedClips } from "./taggedClips.js";
import { seek, waitFor } from "../motionFrames.js";

export function taggedSession(session, run) {
  let video, reader, abort, timer, signature, revision = 0, hasPlan = false;
  const update = () => session.onchange?.();
  const enabled = () => session.scope === "tagged" && !run.analysisOff;
  function closeReader() {
    abort?.abort();
    if (reader) {
      reader.removeAttribute("src");
      reader.load();
      reader = null;
    }
  }

  // A separate decoder for native-only formats. Never seek the coach's player.
  async function sample({ id, ms }) {
    if (id !== revision) return;
    if (!session.current()) return session.dispose();
    let frame;
    try {
      if (!reader) {
        abort = new AbortController();
        reader = video.ownerDocument.createElement("video");
        reader.muted = reader.playsInline = true;
        if (session.file.url) reader.crossOrigin = "anonymous";
        const ready = waitFor(reader, "loadeddata", abort.signal);
        reader.src = video.src;
        await ready;
      }
      if (id !== revision) return;
      await seek(reader, ms, abort.signal);
      frame = await createImageBitmap(reader);
    } catch { /* The worker reports a single recoverable error. */ }
    if (id !== revision) return frame?.close();
    session.request({ type: "tag-frame", id, frame }, frame ? [frame] : []);
  }

  function sync() {
    if (!video || !session.current()) return;
    const duration = Math.round(video.duration * 1000);
    if (!(duration > 0 && duration <= 14400000)) return;
    const { ranges, count } = taggedClips(run.store.getState(), duration);
    const active = enabled();
    const next = JSON.stringify([active, ranges]);
    session.clips = count;
    if (next === signature) return update();
    signature = next;
    clearTimeout(timer);
    closeReader();
    const id = ++revision;
    if (session.result?.stats.mode === "tagged" && !session.busy) session.result = null;
    session.tagging = active && ranges.length > 0;
    session.tagProgress = 0;
    session.tagged = 0;
    session.tagError = "";
    update();
    // No worker, source reads or samples for a video without any tags.
    if (!hasPlan && !session.tagging) return;
    const send = () => {
      if (!session.current()) return session.dispose();
      hasPlan = ranges.length > 0;
      session.request({ type: "tags", ranges, enabled: active, id,
        file: session.file, training: session.training });
    };
    if (session.tagging) timer = setTimeout(send, 250);
    else send();
  }

  function attach(next) {
    if (video !== next) {
      video?.removeEventListener?.("durationchange", sync);
      video = next;
      video?.addEventListener?.("durationchange", sync);
    }
    if (video) sync();
  }

  function status(data) {
    if (data.id !== revision) return;
    if (!session.current()) return session.dispose();
    session.tagProgress = data.ratio;
    session.tagged = data.count;
    session.tagging = data.running;
    session.tagError = data.error;
    if (!data.running) closeReader();
    update();
  }

  function dispose() {
    revision++;
    hasPlan = false;
    signature = null;
    clearTimeout(timer);
    closeReader();
    attach(null);
    session.tagging = false;
    session.tagged = 0;
  }

  return { attach, dispose, sample, status };
}
