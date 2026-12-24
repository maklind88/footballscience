import { decodeSpeech } from "./voice-capture.mjs";

// Keep compressed audio in this editor only. Decode one part at a time, even
// if the coach records faster than this device can transcribe. A failed part
// stays first in line on retry, so later speech never jumps ahead of it.
export function recordingParts(view) {
  const blobs = [], words = [];
  let cursor = 0;
  async function read(signal, recognize, progress) {
    while (cursor < blobs.length) {
      signal.throwIfAborted();
      progress?.(cursor + 1, blobs.length);
      let samples;
      try {
        samples = await decodeSpeech(view, blobs[cursor]);
      } catch (error) {
        if (error.code !== "NO_SPEECH") throw error;
      }
      signal.throwIfAborted();
      const text = samples && await recognize(samples, cursor);
      signal.throwIfAborted();
      if (text?.trim()) words.push(text.trim());
      cursor++;
    }
    return words.join("\n");
  }
  return {
    add(blob) { if (blob) blobs.push(blob); },
    get length() { return blobs.length; },
    get blobs() { return blobs; },
    retryEmpty() { if (!words.length) cursor = 0; },
    read,
  };
}

// Expose one object URL at a time and revoke it on replacement or close.
export function playback(view, root) {
  const audio = root.querySelector("audio");
  const select = root.querySelector("[data-speech-part]");
  let recording, clips = [];
  function release() {
    if (!audio.hasAttribute("src")) return;
    audio.pause();
    view.URL.revokeObjectURL(audio.src);
    audio.removeAttribute("src");
    audio.load();
  }
  function playPart(index) {
    release();
    audio.src = view.URL.createObjectURL(clips[index]);
  }
  select.addEventListener("change", () => playPart(select.selectedIndex));
  function set(next, keepPrevious = false) {
    release();
    // Re-entering an SDP conversation after a pause appends to playback
    // without re-transcribing earlier speech or sharing it with another editor.
    if (!next || !keepPrevious) clips = [];
    const first = clips.length;
    if (next) clips.push(...next.blobs);
    recording = next;
    select.replaceChildren();
    select.hidden = !next || clips.length < 2;
    audio.parentElement.hidden = !next;
    if (!next) return;
    if (!select.hidden) {
      for (let i = 1; i <= clips.length; i++) select.add(new view.Option("Part " + i + " of " + clips.length));
    }
    if (!select.hidden) select.selectedIndex = first;
    playPart(first);
  }
  return {
    set, pause: () => audio.pause(),
    get recording() { return recording; },
    get bytes() { return clips.reduce((sum, clip) => sum + clip.size, 0); },
  };
}
